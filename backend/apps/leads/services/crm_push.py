"""Registry and helpers for pushing leads to connected CRM providers."""

from __future__ import annotations

from importlib import import_module
from typing import Callable

from rest_framework import status

PushLeadsFn = Callable[[str, list], dict]

# Add new CRM bulk-push handlers here — no new views/urls required.
CRM_PUSH_HANDLERS: dict[str, tuple[str, str]] = {
    "hubspot": (
        "apps.integrations.services.hubspot_service",
        "push_leads_to_hubspot",
    ),
    "pipedrive": (
        "apps.integrations.services.pipedrive_service",
        "push_leads_to_pipedrive",
    ),
    "zoho-crm": (
        "apps.integrations.services.zohocrmservice",
        "push_leads_to_zoho_crm",
    ),
    "microsoft-dynamics-365": (
        "apps.integrations.services.microsoft_dynamics_365_service",
        "push_leads_to_microsoft_dynamics_365",
    ),
    "attio": (
        "apps.integrations.services.attio_service",
        "push_leads_to_attio",
    ),
    "salesforce": (
        "apps.integrations.services.salesforce_service",
        "push_leads_to_salesforce",
    ),
}


def supported_crm_push_providers() -> list[str]:
    return sorted(CRM_PUSH_HANDLERS.keys())


def get_crm_push_handler(provider: str) -> PushLeadsFn | None:
    key = (provider or "").strip().lower()
    target = CRM_PUSH_HANDLERS.get(key)
    if not target:
        return None
    module_path, attr = target
    module = import_module(module_path)
    return getattr(module, attr)


def bulk_push_leads(
    workspace_id,
    lead_ids,
    *,
    provider: str,
    resolve_auth: Callable,
    push_one: Callable,
    user=None,
) -> dict:
    """
    Push leads one by one with `push_one(integration, lead) -> (ok, error)` and
    report the outcome the way the push endpoints expect. A lead without an
    email is counted as skipped rather than failed, and every pushed lead gets
    a "pushed to CRM" activity entry.
    """
    import logging

    from apps.leads.models import Lead
    from apps.leads.services.crm_push_messages import (
        CRM_PUSH_SKIP_NO_EMAIL,
        classify_crm_push_skip_reason,
        crm_push_skip_user_message,
        format_crm_push_bulk_message,
        provider_label,
    )
    from apps.leads.services.crm_push_tracking import get_crm_id_for_provider, log_crm_push_activity

    def failure(error: str) -> dict:
        return {"error": error, "pushed": 0, "failed": 0, "skipped": 0, "results": []}

    integration = resolve_auth(workspace_id)
    if integration is None:
        return failure(f"{provider_label(provider)} is not connected for this workspace.")
    if not isinstance(lead_ids, list) or not lead_ids:
        return failure("lead_ids must be a non-empty list.")

    leads = list(Lead.objects.filter(workspace_id=workspace_id, id__in=lead_ids).order_by("created_at"))
    if not leads:
        return failure("No matching leads found.")

    results = []
    pushed = failed = skipped = skipped_no_email = 0
    for lead in leads:
        try:
            ok, err = push_one(integration, lead)
        except Exception as exc:
            logging.getLogger(__name__).exception("%s push failed for lead %s", provider, lead.id)
            ok, err = False, str(exc)
        skip_reason = classify_crm_push_skip_reason(err) if not ok else None
        if ok:
            pushed += 1
            try:
                log_crm_push_activity(
                    lead, provider, user=user, crm_id=get_crm_id_for_provider(lead, provider)
                )
            except Exception as exc:
                logging.getLogger(__name__).warning(
                    "Failed to log %s push activity for lead %s: %s", provider, lead.id, exc
                )
        elif skip_reason:
            skipped += 1
            if skip_reason == CRM_PUSH_SKIP_NO_EMAIL:
                skipped_no_email += 1
        else:
            failed += 1
        results.append(
            {
                "lead_id": str(lead.id),
                "ok": ok,
                "skipped": bool(skip_reason),
                "skip_reason": skip_reason or "",
                "error": crm_push_skip_user_message(provider) if skip_reason else (err or ""),
                "matched_crm_id": (lead.matched_crm_id or "").strip(),
            }
        )

    return {
        "pushed": pushed,
        "failed": failed,
        "skipped": skipped,
        "results": results,
        "message": format_crm_push_bulk_message(
            provider=provider,
            pushed=pushed,
            failed=failed,
            skipped=skipped,
            skipped_no_email=skipped_no_email,
        ),
    }


def parse_lead_ids(raw) -> list | None:
    if not isinstance(raw, list) or not raw:
        return None
    return raw


def response_for_crm_push_result(result: dict, *, single_lead: bool = False):
    """
    Map a bulk-push result dict to (payload, http_status).
    """
    from rest_framework.response import Response

    if single_lead:
        if result.get("error") and result.get("pushed", 0) == 0 and result.get("skipped", 0) == 0:
            status_code = (
                status.HTTP_404_NOT_FOUND
                if "not connected" in (result.get("error") or "").lower()
                else status.HTTP_400_BAD_REQUEST
            )
            return Response({"error": result["error"]}, status=status_code)

        row = (result.get("results") or [{}])[0]
        if not row.get("ok"):
            payload = {
                "error": row.get("error") or result.get("error") or "Push failed",
                **result,
            }
            if row.get("skip_reason"):
                payload["skip_reason"] = row["skip_reason"]
            return Response(payload, status=status.HTTP_400_BAD_REQUEST)
        return Response(result, status=status.HTTP_200_OK)

    if result.get("error") and not result.get("results"):
        status_code = (
            status.HTTP_404_NOT_FOUND
            if "not connected" in (result.get("error") or "").lower()
            else status.HTTP_400_BAD_REQUEST
        )
        return Response({"error": result["error"]}, status=status_code)

    status_code = status.HTTP_200_OK
    pushed = result.get("pushed", 0)
    failed = result.get("failed", 0)
    skipped = result.get("skipped", 0)
    if pushed == 0 and failed > 0:
        status_code = status.HTTP_400_BAD_REQUEST
    elif pushed == 0 and skipped > 0 and failed == 0:
        status_code = status.HTTP_200_OK
    return Response(result, status=status_code)
