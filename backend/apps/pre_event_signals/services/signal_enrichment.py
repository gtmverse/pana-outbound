"""Enrich a social signal without creating a lead."""

from __future__ import annotations

import logging
import re
from typing import Any

from django.utils import timezone

from apps.integrations.services.apollo_mapping import (
    build_person_enrichment_fields,
    firmographics_from_org,
    merge_firmographics,
    resolve_company_domain,
)
from apps.integrations.services.apollo_service import ApolloService
from apps.integrations.services.apollo_urls import normalize_apollo_linkedin_url
from apps.leads.services.enrichment import (
    apollo_reveal_params_for_workspace,
    build_apollo_match_params,
)
from apps.pre_event_signals.models import SocialSignal

logger = logging.getLogger(__name__)

# LinkedIn-style headlines: "VP Sales @ Acme", "PM at Acme Inc", "Engineer | Acme"
_COMPANY_FROM_HEADLINE = re.compile(
    r"(?:\s[@|]\s*|\s+(?:at|@)\s+)(.+)$",
    re.IGNORECASE,
)

_TITLE_TAIL_WORDS = frozenset(
    {
        "officer",
        "manager",
        "director",
        "engineer",
        "founder",
        "president",
        "staff",
        "lead",
        "head",
        "consultant",
        "specialist",
        "analyst",
        "intern",
        "freelance",
        "self-employed",
    }
)


def _result_tag(data: dict[str, Any]) -> str:
    if data.get("email"):
        if data.get("phone") or data.get("company"):
            return "full_profile"
        return "email_only"
    return "no_contact_data"


def _company_from_headline(headline: str) -> str:
    text = (headline or "").strip()
    if not text:
        return ""
    match = _COMPANY_FROM_HEADLINE.search(text)
    if match:
        company = match.group(1).strip(" -|·•")
        if company and len(company) <= 120:
            return company

    # "Chief of Staff MIMIK" — trailing ALL-CAPS / domain-like brand.
    parts = text.split()
    if len(parts) < 2:
        return ""
    last = parts[-1].strip(" .,;:")
    if not last or len(last) > 60:
        return ""
    if last.lower() in _TITLE_TAIL_WORDS:
        return ""
    if last.isupper() and len(last) >= 2:
        return last
    if "." in last and " " not in last and not last.startswith("http"):
        return last
    return ""


def _apollo_params_from_signal(
    signal: SocialSignal,
    *,
    reveal: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Build People Match params from signal identity + workspace reveal flags.
    """
    reveal = reveal or {}
    linkedin_url = ""
    if signal.social_profile_url and signal.platform == SocialSignal.Platform.LINKEDIN:
        linkedin_url = normalize_apollo_linkedin_url(signal.social_profile_url)

    return build_apollo_match_params(
        display_name=signal.social_name or signal.social_handle or "",
        company=_company_from_headline(signal.social_headline or ""),
        linkedin_url=linkedin_url or None,
        reveal_personal_emails=reveal.get("reveal_personal_emails"),
        reveal_phone_number=None,
        webhook_url=None,
    )


def _needs_org_enrich(fields: dict[str, Any]) -> bool:
    """Supplement person match with org enrich when firmographics are thin."""
    if fields.get("annual_revenue") and fields.get("employee_count"):
        return False
    return bool(
        fields.get("company_domain")
        or fields.get("website")
        or fields.get("company")
    )


def _supplement_with_org_enrich(fields: dict[str, Any]) -> dict[str, Any]:
    domain = resolve_company_domain(
        primary_domain=fields.get("company_domain"),
        website_url=fields.get("website"),
        email=fields.get("email"),
    )
    if not domain and not fields.get("company"):
        return fields

    org_data, org_status = ApolloService.enrich_organization(
        domain=domain,
        name=fields.get("company") or None,
        website=fields.get("website") or None,
    )
    if not org_data:
        if org_status and org_status != 200:
            fields["org_enrich_status"] = org_status
        return fields

    supplemental = firmographics_from_org(org_data)
    merged = merge_firmographics(fields, supplemental)
    merged["org_enrich_status"] = 200
    return merged


def _build_enrichment_payload(
    person_data: dict | None,
    *,
    apollo_status: int | None,
    error: str | None = None,
    match_hints: dict[str, Any] | None = None,
) -> dict[str, Any]:
    hints = {
        k: v
        for k, v in (match_hints or {}).items()
        if k
        in (
            "linkedin_url",
            "first_name",
            "last_name",
            "organization_name",
            "reveal_personal_emails",
        )
    }
    if error:
        return {
            "status": "failed",
            "reason": error,
            "result_tag": "no_contact_data",
            "match_hints": hints,
            "at": timezone.now().isoformat(),
        }

    if not person_data:
        return {
            "status": "failed",
            "reason": "no_data",
            "apollo_status": apollo_status,
            "result_tag": "no_contact_data",
            "match_hints": hints,
            "at": timezone.now().isoformat(),
        }

    fields = build_person_enrichment_fields(person_data)
    if _needs_org_enrich(fields):
        fields = _supplement_with_org_enrich(fields)

    payload = {
        "status": "completed",
        "apollo_status": apollo_status,
        **fields,
        "match_hints": hints,
        "at": timezone.now().isoformat(),
    }
    payload["result_tag"] = _result_tag(payload)
    return payload


def _build_company_enrichment_payload(
    org_data: dict | None,
    *,
    apollo_status: int | None,
    company_name: str,
    error: str | None = None,
) -> dict[str, Any]:
    if error:
        return {
            "status": "failed",
            "reason": error,
            "result_tag": "org_profile",
            "enrichment_kind": "company",
            "at": timezone.now().isoformat(),
        }

    if not org_data:
        return {
            "status": "completed",
            "reason": "no_org_data",
            "apollo_status": apollo_status,
            "result_tag": "org_profile",
            "enrichment_kind": "company",
            "company": company_name,
            "at": timezone.now().isoformat(),
        }

    fields = firmographics_from_org(org_data)
    payload = {
        "status": "completed",
        "apollo_status": apollo_status,
        "enrichment_kind": "company",
        "company": fields.get("company") or company_name,
        **fields,
        "at": timezone.now().isoformat(),
    }
    payload["result_tag"] = "org_profile"
    return payload


def _enrich_company_signal(signal: SocialSignal) -> dict[str, Any]:
    company_name = signal.social_name or signal.social_handle or ""
    signal.enrichment_data = {
        "status": "in_progress",
        "enrichment_kind": "company",
        "at": timezone.now().isoformat(),
    }
    signal.save(update_fields=["enrichment_data"])

    org_data, apollo_status = ApolloService.enrich_organization(
        domain=None,
        name=company_name or None,
        website=signal.social_profile_url or None,
    )
    if apollo_status == 401:
        result = _build_company_enrichment_payload(
            None,
            apollo_status=apollo_status,
            company_name=company_name,
            error="apollo_not_configured",
        )
    else:
        result = _build_company_enrichment_payload(
            org_data,
            apollo_status=apollo_status,
            company_name=company_name,
        )

    signal.enrichment_data = result
    signal.review_status = SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW
    signal.save(update_fields=["enrichment_data", "review_status"])
    return result


def enrich_signal(signal: SocialSignal) -> dict[str, Any]:
    """
    Run Apollo enrichment and store results on the signal.
    Does not create or update a lead.
    """
    from apps.billing.services.credits.context import credits_scope

    with credits_scope(
        workspace_id=getattr(signal, "workspace_id", None),
        feature="signal_enrich",
        reference_type="signal",
        reference_id=str(signal.id),
    ):
        result = _enrich_signal(signal)

    if result.get("status") == "completed":
        # Company data is in now, so swap the pre-enrichment estimate for the full score.
        from apps.pre_event_signals.services.signal_processor import rescore_signal

        try:
            rescore_signal(signal)
        except Exception:
            logger.exception("ICP rescore after enrichment failed for signal %s", signal.id)
    return result


def _enrich_signal(signal: SocialSignal) -> dict[str, Any]:
    if signal.review_status not in (
        SocialSignal.ReviewStatus.PENDING,
        SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW,
    ):
        return {"status": "skipped", "reason": "invalid_review_status"}

    if signal.author_kind == SocialSignal.AuthorKind.COMPANY:
        return _enrich_company_signal(signal)

    workspace = getattr(signal, "workspace", None)
    if workspace is None and signal.workspace_id:
        from apps.workspaces.models import Workspace

        workspace = Workspace.objects.filter(id=signal.workspace_id).first()

    reveal = apollo_reveal_params_for_workspace(workspace, include_phone=False)
    params = _apollo_params_from_signal(signal, reveal=reveal)
    identity_keys = {
        k
        for k in params
        if k
        not in (
            "reveal_personal_emails",
            "reveal_phone_number",
            "webhook_url",
        )
    }
    if not identity_keys:
        result = _build_enrichment_payload(
            None,
            apollo_status=None,
            error="no_match_keys",
            match_hints=params,
        )
        signal.enrichment_data = result
        signal.review_status = SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW
        signal.save(update_fields=["enrichment_data", "review_status"])
        return result

    signal.enrichment_data = {
        "status": "in_progress",
        "at": timezone.now().isoformat(),
    }
    signal.save(update_fields=["enrichment_data"])

    logger.info(
        "Apollo signal enrich signal=%s hints=%s",
        signal.id,
        {
            k: params.get(k)
            for k in (
                "linkedin_url",
                "first_name",
                "last_name",
                "organization_name",
                "reveal_personal_emails",
            )
        },
    )
    person_data, apollo_status = ApolloService.match_person_params(**params)
    if apollo_status == 401:
        result = _build_enrichment_payload(
            None,
            apollo_status=apollo_status,
            error="apollo_not_configured",
            match_hints=params,
        )
    else:
        result = _build_enrichment_payload(
            person_data,
            apollo_status=apollo_status,
            match_hints=params,
        )

    signal.enrichment_data = result
    signal.review_status = SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW
    signal.save(update_fields=["enrichment_data", "review_status"])
    return result
