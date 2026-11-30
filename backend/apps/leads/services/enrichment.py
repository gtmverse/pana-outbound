"""Lead enrichment waterfall — Apollo.io and future providers."""

from __future__ import annotations

import logging
from typing import Any
from urllib.parse import urlparse

from django.utils import timezone

from apps.integrations.services.apollo_mapping import (
    build_person_enrichment_fields,
    extract_domain_from_url,
    firmographics_from_org,
    merge_firmographics,
    parse_employee_count,
    pick_apollo_phone,
    resolve_company_domain,
)
from apps.integrations.services.apollo_service import ApolloService
from apps.integrations.services.webhook_url import resolve_webhook_base_url
from apps.leads.models import Lead

logger = logging.getLogger(__name__)

APOLLO_PHONE_WEBHOOK_PATH = "/api/v1/integrations/apollo/phone-webhook/{lead_id}/"


def _split_display_name(display_name: str) -> tuple[str, str]:
    parts = (display_name or "").strip().split(" ", 1)
    first = parts[0] if parts else ""
    last = parts[1] if len(parts) > 1 else ""
    return first, last


def build_apollo_phone_webhook_url(lead_id) -> str | None:
    """Public URL Apollo POSTs phone reveal results to. None if API_BASE_URL unset."""
    base = resolve_webhook_base_url()
    if not base:
        return None
    path = APOLLO_PHONE_WEBHOOK_PATH.format(lead_id=lead_id)
    return f"{base}{path}"


def is_apollo_reachable_webhook_url(url: str | None) -> bool:
    """Apollo only delivers phone numbers to a public HTTPS endpoint."""
    parsed = urlparse((url or "").strip())
    if parsed.scheme != "https":
        return False
    host = (parsed.hostname or "").lower()
    if not host or host in {"localhost", "127.0.0.1", "::1"}:
        return False
    if host.endswith(".local") or host.endswith(".internal"):
        return False
    return True


def apollo_reveal_params_for_workspace(
    workspace,
    *,
    lead_id=None,
    include_phone: bool = True,
    focus: str | None = None,
) -> dict[str, Any]:
    """
    Workspace Apollo reveal flags for People Match.

    Email reveal is sync. Phone reveal requires webhook_url (Apollo async);
    when include_phone is False or webhook URL cannot be built, phone is omitted.

    focus="email" skips phone reveal. focus="phone" skips email reveal.
    focus="linkedin" skips both: the profile URL comes back on a plain match.
    """
    params: dict[str, Any] = {}
    want_email = focus not in ("phone", "linkedin")
    want_phone = focus not in ("email", "linkedin") and include_phone

    if workspace is None:
        if want_email:
            params["reveal_personal_emails"] = True
        return params

    if want_email and getattr(workspace, "apollo_reveal_personal_emails", True):
        params["reveal_personal_emails"] = True

    if want_phone and getattr(workspace, "apollo_reveal_phone_number", False):
        if lead_id is None:
            logger.warning(
                "apollo_reveal_phone_number enabled but no lead_id; skipping phone reveal"
            )
        else:
            webhook_url = build_apollo_phone_webhook_url(lead_id)
            if not webhook_url:
                logger.warning(
                    "apollo_reveal_phone_number enabled but API_BASE_URL unset; "
                    "skipping phone reveal for lead %s",
                    lead_id,
                )
                params["phone_webhook_unreachable"] = True
            elif not is_apollo_reachable_webhook_url(webhook_url):
                logger.warning(
                    "apollo_reveal_phone_number enabled but webhook is not public "
                    "HTTPS (%s); skipping phone reveal for lead %s",
                    webhook_url,
                    lead_id,
                )
                params["phone_webhook_unreachable"] = True
            else:
                params["reveal_phone_number"] = True
                params["webhook_url"] = webhook_url

    return params


def build_apollo_match_params(
    *,
    email: str | None = None,
    first_name: str | None = None,
    last_name: str | None = None,
    display_name: str | None = None,
    company: str | None = None,
    job_title: str | None = None,
    website: str | None = None,
    linkedin_url: str | None = None,
    reveal_personal_emails: bool | None = None,
    reveal_phone_number: bool | None = None,
    webhook_url: str | None = None,
) -> dict[str, Any]:
    """Build Apollo People Match params from available identity hints + reveal flags."""
    params: dict[str, Any] = {}

    if email and str(email).strip():
        params["email"] = str(email).strip()
    if linkedin_url and str(linkedin_url).strip():
        from apps.integrations.services.apollo_urls import normalize_apollo_linkedin_url

        cleaned = normalize_apollo_linkedin_url(str(linkedin_url))
        # Only send a personal /in/{handle} URL. Raw company/sales URLs make
        # Apollo reject the whole match, even when email and name are valid.
        if cleaned:
            params["linkedin_url"] = cleaned

    fn = str(first_name or "").strip()
    ln = str(last_name or "").strip()
    if not fn and not ln and display_name:
        fn, ln = _split_display_name(str(display_name))
    if fn:
        params["first_name"] = fn
    if ln:
        params["last_name"] = ln

    org = str(company or "").strip()
    if org:
        params["organization_name"] = org

    title = str(job_title or "").strip()
    if title:
        params["title"] = title

    domain = extract_domain_from_url(website) if website else None
    if domain:
        params["domain"] = domain

    if reveal_personal_emails is True:
        params["reveal_personal_emails"] = True
    if reveal_phone_number is True:
        params["reveal_phone_number"] = True
        if webhook_url and str(webhook_url).strip():
            params["webhook_url"] = str(webhook_url).strip()

    return params


def map_apollo_person_to_enriched_data(person_data: dict) -> dict[str, Any]:
    fields = build_person_enrichment_fields(person_data)
    return {
        "first_name": person_data.get("first_name", ""),
        "last_name": person_data.get("last_name", ""),
        "display_name": person_data.get("name", ""),
        "company": fields.get("company", ""),
        "job_title": fields.get("job_title", ""),
        "website": fields.get("website", ""),
        "linkedin_url": fields.get("linkedin_url", ""),
        "twitter_url": fields.get("twitter_url", ""),
        "facebook_url": person_data.get("facebook_url", ""),
        "phone": fields.get("phone", ""),
        "email": fields.get("email", ""),
        "country": fields.get("country", ""),
        "city": fields.get("city", ""),
        "industry": fields.get("industry", ""),
        "employee_count": fields.get("employee_count") or "",
        "company_size": fields.get("company_size") or "",
        "annual_revenue": fields.get("annual_revenue") or "",
        "funding_stage": fields.get("funding_stage", ""),
        "total_funding_printed": fields.get("total_funding_printed", ""),
        "photo_url": fields.get("photo_url", ""),
    }


def apply_profile_photo_to_lead(lead: Lead, photo_url: str) -> bool:
    """Persist a profile image on the lead, mirroring to S3 when possible."""
    url = (photo_url or "").strip()
    if not url:
        return False

    from apps.leads.services.lead_profile_image_service import (
        is_durable_profile_image_url,
        mirror_profile_image_to_s3,
    )

    existing = (lead.profile_image_url or "").strip()
    if is_durable_profile_image_url(existing):
        return False

    stored = mirror_profile_image_to_s3(
        workspace_id=lead.workspace_id,
        lead_id=lead.id,
        source_url=url,
    )
    # LinkedIn CDN URLs cannot be used as <img src> in the app; keep them
    # only as a last resort when S3 mirroring fails.
    lead.profile_image_url = stored or url
    lead.save(update_fields=["profile_image_url", "updated_at"])
    return True


def _apply_apollo_person_to_lead(
    lead: Lead,
    person_data: dict,
    *,
    focus: str | None = None,
) -> None:
    from apps.leads.services.person_identity import attach_email_to_person

    fields = build_person_enrichment_fields(person_data)

    if focus == "email":
        if fields.get("email") and not lead.email:
            lead.email = fields["email"]
            lead.save(update_fields=["email", "updated_at"])
            attach_email_to_person(lead.person, lead.email)
        return

    if focus == "phone":
        if fields.get("phone") and not lead.phone:
            lead.phone = fields["phone"][:50]
            lead.save(update_fields=["phone", "updated_at"])
            person = lead.person
            if person and not (person.primary_phone or "").strip():
                person.primary_phone = lead.phone
                person.save(update_fields=["primary_phone", "updated_at"])
        return

    if focus == "linkedin":
        if fields.get("linkedin_url") and not (lead.linkedin_url or "").strip():
            lead.linkedin_url = fields["linkedin_url"][:500]
            lead.save(update_fields=["linkedin_url", "updated_at"])
            # Same Person record pre-event signals match on, so both stay in sync.
            if lead.person:
                from apps.leads.services.person_identity import sync_person_linkedin_url

                sync_person_linkedin_url(lead.person, lead.linkedin_url)
        return

    # Name (display name, else first + last) + Company is the lead's identity
    # (duplicate key): fill these when empty, never rename them, or enrichment
    # could collide with another lead.
    if person_data.get("first_name") and not (lead.first_name or "").strip():
        lead.first_name = person_data["first_name"]
    if person_data.get("last_name") and not (lead.last_name or "").strip():
        lead.last_name = person_data["last_name"]
    if person_data.get("name") and not (lead.display_name or "").strip():
        lead.display_name = person_data["name"]
    if fields.get("job_title"):
        lead.job_title = fields["job_title"]
    if fields.get("email") and not lead.email:
        lead.email = fields["email"]
    if fields.get("phone") and not lead.phone:
        lead.phone = fields["phone"]
    if fields.get("linkedin_url"):
        lead.linkedin_url = fields["linkedin_url"]
    if fields.get("twitter_url"):
        lead.twitter_url = fields["twitter_url"]
    if person_data.get("facebook_url"):
        lead.facebook_url = person_data["facebook_url"]
    if fields.get("company") and not (lead.company or "").strip():
        lead.company = fields["company"]
    if fields.get("website"):
        lead.website = fields["website"]
    if fields.get("industry"):
        lead.industry = fields["industry"]
    employee_count = parse_employee_count(fields.get("employee_count"))
    if employee_count is not None:
        lead.employee_count = employee_count
    if fields.get("company_size"):
        lead.company_size = fields["company_size"]
    if fields.get("annual_revenue"):
        lead.annual_revenue = fields["annual_revenue"]
    if fields.get("country"):
        lead.country = fields["country"]
    if fields.get("city"):
        lead.city = fields["city"]

    apply_profile_photo_to_lead(lead, fields.get("photo_url", ""))

    lead.save()

    person = lead.person
    if person:
        # Person email is unique: never assign one another person holds.
        attach_email_to_person(person, lead.email)
        if lead.display_name:
            person.full_name = lead.display_name
        if lead.company:
            person.current_company = lead.company
        if lead.job_title:
            person.current_title = lead.job_title
        if lead.linkedin_url and not person.linkedin_url:
            person.linkedin_url = lead.linkedin_url
        person.save()


def enrich_lead_profile_photo_only(lead: Lead) -> dict[str, Any]:
    """
    Apollo People Match for profile photo only — does not overwrite OCR-captured fields.
    """
    from apps.billing.services.credits.context import credits_scope

    with credits_scope(
        workspace_id=getattr(lead, "workspace_id", None),
        feature="lead_enrich",
        reference_type="lead",
        reference_id=str(lead.id),
    ):
        return _enrich_lead_profile_photo_only(lead)


def _enrich_lead_profile_photo_only(lead: Lead) -> dict[str, Any]:
    params = build_apollo_match_params(
        email=lead.email,
        first_name=lead.first_name,
        last_name=lead.last_name,
        display_name=lead.display_name,
        linkedin_url=lead.linkedin_url,
        company=lead.company,
        job_title=lead.job_title,
        website=lead.website,
    )
    if not params:
        return {"status": "skipped", "reason": "no_match_keys"}

    try:
        from apps.billing.services.credits.product import (
            ACTION_LEAD_ENRICH,
            assert_product_credits_available,
        )

        assert_product_credits_available(
            getattr(lead, "workspace", None), ACTION_LEAD_ENRICH
        )
    except Exception as exc:
        from apps.billing.entitlements.gates import PlanGateError

        if isinstance(exc, PlanGateError):
            return {"status": "failed", "reason": "insufficient_credits"}
        logger.exception("Credit pre-check failed for photo enrich")

    person_data, apollo_status = ApolloService.match_person_params(**params)
    if apollo_status == 401:
        return {"status": "failed", "reason": "apollo_not_configured"}
    if not person_data:
        return {
            "status": "failed",
            "reason": "no_data",
            "apollo_status": apollo_status,
        }

    fields = build_person_enrichment_fields(person_data)
    photo_url = fields.get("photo_url", "")
    if not photo_url:
        return {"status": "completed", "reason": "no_photo", "apollo_status": apollo_status}

    applied = apply_profile_photo_to_lead(lead, photo_url)
    if applied:
        try:
            from apps.billing.services.credits.product import charge_enrich_credits

            charge_enrich_credits(
                workspace=getattr(lead, "workspace", None),
                lead=lead,
                phone_reveal=False,
            )
        except Exception:
            logger.exception(
                "Failed to charge enrich credits for photo-only lead %s",
                getattr(lead, "id", None),
            )
        return {"status": "completed", "apollo_status": apollo_status}

    return {"status": "skipped", "reason": "photo_not_applied", "apollo_status": apollo_status}


def enrich_lead(
    lead: Lead,
    *,
    workspace=None,
    hints: dict[str, Any] | None = None,
    focus: str | None = None,
) -> dict[str, Any]:
    """
    Run enrichment waterfall for a lead using available identity hints.
    Updates lead (and linked Person) in place when Apollo returns a match.

    focus="email" reveals/persists email only. focus="phone" reveals/persists
    phone only. None applies the full person payload (fill-empty for contacts).
    """
    from apps.billing.services.credits.context import credits_scope

    ws = workspace or getattr(lead, "workspace", None)
    with credits_scope(
        workspace_id=getattr(ws, "id", None) or getattr(lead, "workspace_id", None),
        feature="lead_enrich",
        reference_type="lead",
        reference_id=str(lead.id),
    ):
        return _enrich_lead(lead, workspace=workspace, hints=hints, focus=focus)


def _enrich_lead(
    lead: Lead,
    *,
    workspace=None,
    hints: dict[str, Any] | None = None,
    focus: str | None = None,
) -> dict[str, Any]:
    hints = hints or {}
    ws = workspace or getattr(lead, "workspace", None)
    reveal = apollo_reveal_params_for_workspace(
        ws, lead_id=lead.id, include_phone=True, focus=focus
    )
    params = build_apollo_match_params(
        email=lead.email,
        first_name=lead.first_name,
        last_name=lead.last_name,
        display_name=lead.display_name,
        linkedin_url=hints.get("linkedin_url") or lead.linkedin_url,
        company=lead.company,
        job_title=lead.job_title,
        website=lead.website,
        reveal_personal_emails=reveal.get("reveal_personal_emails"),
        reveal_phone_number=reveal.get("reveal_phone_number"),
        webhook_url=reveal.get("webhook_url"),
    )

    # Reveal-only keys without identity hints are not a valid match request.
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
        return {"status": "skipped", "reason": "no_match_keys"}

    try:
        from apps.billing.services.credits.product import (
            assert_product_credits_available,
            enrich_action,
        )

        assert_product_credits_available(
            ws,
            enrich_action(phone_reveal=bool(reveal.get("reveal_phone_number"))),
        )
    except Exception as exc:
        from apps.billing.entitlements.gates import PlanGateError

        if isinstance(exc, PlanGateError):
            return {"status": "failed", "reason": "insufficient_credits"}
        logger.exception("Credit pre-check failed for lead enrich")

    person_data, apollo_status = ApolloService.match_person_params(**params)
    if apollo_status == 401:
        return {"status": "failed", "reason": "apollo_not_configured"}
    if not person_data:
        # Email Enrich can still return a person with a blank email. Phone
        # Enrich often returns person=null (phones arrive on the webhook),
        # which must not surface as a generic Apollo 404.
        if focus in ("email", "phone", "linkedin"):
            payload = _completed_lead_enrichment_payload(
                lead, reveal, apollo_status, person_found=False
            )
            _charge_lead_enrich_if_billable(lead, ws, reveal)
            return payload
        return {
            "status": "failed",
            "reason": "no_data",
            "apollo_status": apollo_status,
        }

    _apply_apollo_person_to_lead(lead, person_data, focus=focus)

    # Provisional OCR leads: if enrichment supplied an email, merge duplicates.
    if focus not in ("phone", "linkedin"):
        try:
            from apps.leads.services.lead_provisional import (
                lead_needs_email,
                resolve_provisional_lead_after_email,
            )

            if lead_needs_email(lead) and lead.email:
                lead = resolve_provisional_lead_after_email(lead)
        except Exception:
            logger.exception(
                "Failed provisional email resolve after enrich for lead %s",
                getattr(lead, "id", None),
            )

    if focus not in ("email", "phone", "linkedin"):
        org = person_data.get("organization") or {}
        domain = (org.get("primary_domain") or "").strip() or None
        if not domain:
            domain = resolve_company_domain(
                website_url=org.get("website_url"),
                email=lead.email,
            )
        if domain:
            org_data, _org_status = ApolloService.enrich_organization(domain=domain)
            if org_data:
                supplemental = firmographics_from_org(org_data)
                existing = build_person_enrichment_fields(person_data)
                merged = merge_firmographics(existing, supplemental)
                if merged.get("company_size"):
                    lead.company_size = merged["company_size"]
                if merged.get("annual_revenue"):
                    lead.annual_revenue = merged["annual_revenue"]
                emp = parse_employee_count(merged.get("employee_count"))
                if emp is not None:
                    lead.employee_count = emp
                if merged.get("industry") and not lead.industry:
                    lead.industry = merged["industry"]
                if merged.get("website") and not lead.website:
                    lead.website = merged["website"]
                lead.save()

    from apps.leads.services.lead_scoring import recompute_and_persist_lead_scores

    recompute_and_persist_lead_scores(lead, workspace=workspace or lead.workspace)

    _charge_lead_enrich_if_billable(lead, ws, reveal)
    return _completed_lead_enrichment_payload(
        lead, reveal, apollo_status, person_found=True
    )


def _charge_lead_enrich_if_billable(lead, workspace, reveal: dict) -> None:
    try:
        from apps.billing.entitlements.gates import PlanGateError
        from apps.billing.services.credits.product import charge_enrich_credits

        charge_enrich_credits(
            workspace=workspace or getattr(lead, "workspace", None),
            lead=lead,
            phone_reveal=bool((reveal or {}).get("reveal_phone_number")),
        )
    except PlanGateError:
        raise
    except Exception:
        logger.exception(
            "Failed to charge enrich credits for lead %s",
            getattr(lead, "id", None),
        )


def _completed_lead_enrichment_payload(
    lead: Lead,
    reveal: dict[str, Any],
    apollo_status,
    *,
    person_found: bool,
) -> dict[str, Any]:
    phone_reveal = bool(reveal.get("reveal_phone_number"))
    has_phone = bool((lead.phone or "").strip())
    # Phone numbers are async. If Apollo returned 200 with no person, the
    # webhook may still deliver a number. A non-200 with no person is a miss.
    phone_pending = phone_reveal and not has_phone and (
        person_found or apollo_status == 200
    )
    return {
        "status": "completed",
        "apollo_status": apollo_status,
        "lead_id": str(lead.id),
        "email": lead.email or "",
        "phone": lead.phone or "",
        "phone_pending": phone_pending,
        "phone_reveal_requested": phone_reveal,
        "phone_webhook_unreachable": bool(reveal.get("phone_webhook_unreachable")),
        "email_reveal_requested": bool(reveal.get("reveal_personal_emails")),
        "first_name": lead.first_name or "",
        "last_name": lead.last_name or "",
        "display_name": lead.display_name or "",
        "company": lead.company or "",
        "job_title": lead.job_title or "",
        "website": lead.website or "",
        "linkedin_url": lead.linkedin_url or "",
    }


def set_lead_enrichment_status(lead: Lead, result: dict[str, Any]) -> None:
    payload = dict(lead.raw_payload or {})
    payload["enrichment"] = {
        **result,
        "at": timezone.now().isoformat(),
    }
    lead.raw_payload = payload
    lead.save(update_fields=["raw_payload", "updated_at"])


def apply_apollo_phone_webhook(lead_id, payload: dict[str, Any]) -> dict[str, Any]:
    """
    Apply async Apollo phone reveal webhook to a lead (fill-empty only).
    """
    lead = Lead.objects.filter(id=lead_id).select_related("person").first()
    if not lead:
        return {"status": "ignored", "reason": "lead_not_found"}

    people = payload.get("people") if isinstance(payload, dict) else None
    if not isinstance(people, list) or not people:
        return {"status": "ignored", "reason": "no_people"}

    phone_numbers = people[0].get("phone_numbers") if isinstance(people[0], dict) else None
    phone = pick_apollo_phone(phone_numbers if isinstance(phone_numbers, list) else [])
    if not phone:
        return {"status": "ignored", "reason": "no_phone"}

    if (lead.phone or "").strip():
        return {"status": "skipped", "reason": "phone_already_set", "lead_id": str(lead.id)}

    lead.phone = phone[:50]
    lead.save(update_fields=["phone", "updated_at"])
    person = lead.person
    if person and not (person.primary_phone or "").strip():
        person.primary_phone = phone[:50]
        person.save(update_fields=["primary_phone", "updated_at"])

    logger.info("Applied Apollo phone webhook for lead %s", lead.id)
    return {"status": "completed", "lead_id": str(lead.id), "phone": phone}
