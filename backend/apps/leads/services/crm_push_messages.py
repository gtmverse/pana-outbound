"""User-facing CRM push messages and skip classification."""

from __future__ import annotations

CRM_PUSH_SKIP_NO_EMAIL = "no_email"

_PROVIDER_LABELS = {
    "hubspot": "HubSpot",
    "pipedrive": "Pipedrive",
    "salesforce": "Salesforce",
    "zoho-crm": "Zoho CRM",
    "microsoft-dynamics-365": "Microsoft Dynamics 365",
    "attio": "Attio",
}


def provider_label(provider: str) -> str:
    return _PROVIDER_LABELS.get(provider, provider.replace("_", " ").title())


def classify_crm_push_skip_reason(error: str | None) -> str | None:
    """Return a skip reason code when a push failure is expected (not a hard error)."""
    if not error:
        return None
    lowered = error.lower()
    if "email is required" in lowered:
        return CRM_PUSH_SKIP_NO_EMAIL
    return None


def crm_push_skip_user_message(provider: str) -> str:
    label = _PROVIDER_LABELS.get(provider, provider.replace("_", " ").title())
    return f"This lead has no email address. Add an email to push to {label}."


def format_crm_push_bulk_message(
    *,
    provider: str,
    pushed: int,
    failed: int,
    skipped: int,
    skipped_no_email: int = 0,
) -> str:
    label = _PROVIDER_LABELS.get(provider, provider.replace("_", " ").title())
    parts: list[str] = []
    if pushed:
        parts.append(f"Pushed {pushed} lead(s) to {label}")
        if provider == "hubspot":
            parts[-1] += ". Search HubSpot Contacts by the lead email if the name looks different"
    if skipped:
        if skipped_no_email and skipped_no_email == skipped:
            parts.append(f"{skipped} skipped (no email)")
        else:
            parts.append(f"{skipped} skipped")
    if failed:
        parts.append(f"{failed} failed")
    return ". ".join(parts) + "." if parts else "No leads processed."
