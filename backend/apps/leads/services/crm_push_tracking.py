"""Track CRM push destinations per lead without overwriting capture source."""

from __future__ import annotations

from django.utils import timezone

from apps.leads.models import Lead

CRM_PROVIDER_LABELS = {
    "hubspot": "HubSpot",
    "pipedrive": "Pipedrive",
    "salesforce": "Salesforce",
    "attio": "Attio",
    "zoho-crm": "Zoho CRM",
    "microsoft-dynamics-365": "Microsoft Dynamics 365",
}


def get_crm_links(lead) -> dict[str, dict]:
    """Return ``{provider: {id, pushed_at}}`` from ``raw_payload.crm_links``."""
    payload = lead.raw_payload if isinstance(lead.raw_payload, dict) else {}
    links = payload.get("crm_links")
    if not isinstance(links, dict):
        return {}
    out: dict[str, dict] = {}
    for provider, meta in links.items():
        if not isinstance(meta, dict):
            continue
        crm_id = str(meta.get("id") or "").strip()
        if crm_id:
            out[str(provider).strip().lower()] = meta
    return out


def get_crm_id_for_provider(lead, provider: str) -> str:
    """CRM record id for a provider (crm_links first, then legacy matched_crm_provider)."""
    key = (provider or "").strip().lower()
    link = get_crm_links(lead).get(key) or {}
    crm_id = str(link.get("id") or "").strip()
    if crm_id:
        return crm_id
    channel = (lead.matched_crm_provider or "").strip().lower()
    if channel == key:
        return (lead.matched_crm_id or "").strip()
    return ""


def lead_pushed_to_providers(lead) -> list[str]:
    """Providers this lead has been pushed/linked to, sorted for display."""
    providers = set(get_crm_links(lead).keys())
    channel = (lead.matched_crm_provider or "").strip().lower()
    if channel in CRM_PROVIDER_LABELS and (lead.matched_crm_id or "").strip():
        providers.add(channel)
    return sorted(providers, key=lambda p: CRM_PROVIDER_LABELS.get(p, p))


def lead_already_pushed_to_provider(lead, provider: str) -> bool:
    return bool(get_crm_id_for_provider(lead, provider))


def record_crm_link(lead, provider: str, crm_id: str) -> None:
    """Persist provider link in ``raw_payload.crm_links``; set legacy fields when unset."""
    key = (provider or "").strip().lower()
    crm_id = (crm_id or "").strip()
    if not key or not crm_id:
        return

    payload = dict(lead.raw_payload or {})
    links = dict(payload.get("crm_links") or {})
    links[key] = {
        "id": crm_id,
        "pushed_at": timezone.now().isoformat(),
    }
    payload["crm_links"] = links

    update_fields: dict = {"raw_payload": payload}
    channel = (lead.matched_crm_provider or "").strip().lower()
    # The lead's own provider also refreshes matched_crm_id: its record can be
    # re-created (deleted in the CRM, or a different CRM workspace), and inbound
    # sync matches on this id.
    if not channel or (channel == key and (lead.matched_crm_id or "").strip() != crm_id):
        update_fields["matched_crm_id"] = crm_id
        update_fields["matched_crm_provider"] = key

    Lead.objects.filter(pk=lead.pk).update(**update_fields)
    lead.raw_payload = payload
    if "matched_crm_id" in update_fields:
        lead.matched_crm_id = crm_id
        lead.matched_crm_provider = key


def log_crm_push_activity(lead, provider: str, *, user=None, crm_id: str = "") -> None:
    from apps.leads.models.activity import LeadActivity

    label = CRM_PROVIDER_LABELS.get((provider or "").strip().lower(), provider)
    details = f"Lead pushed to {label}"
    if crm_id:
        details = f"{details} (ID: {crm_id})"
    LeadActivity.objects.create(
        lead=lead,
        user=user,
        action="crm_pushed",
        details=details,
        changes={
            "provider": (provider or "").strip().lower(),
            "crm_id": crm_id,
        },
    )
