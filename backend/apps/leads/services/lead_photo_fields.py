"""Shared helpers for lead photo_url (write) vs avatar_url (read)."""

from __future__ import annotations

from typing import Any


def resolve_incoming_photo_url(
    initial_data: dict[str, Any] | None,
    attrs: dict[str, Any],
) -> str:
    """
    Resolve photo from mobile enrich/create payloads.

    ``photo_url`` (enrich shape) wins over ``profile_image_url``.
    External URLs are not written directly — callers should persist via
    ``apply_incoming_photo_url`` after the lead row exists.
    """
    photo_url = str((initial_data or {}).get("photo_url") or "").strip()
    profile_image_url = str(attrs.get("profile_image_url") or "").strip()
    attrs.pop("photo_url", None)
    resolved = photo_url or profile_image_url
    if resolved:
        attrs.pop("profile_image_url", None)
    return resolved


def apply_incoming_photo_url(lead, url: str) -> bool:
    from apps.leads.services.enrichment import apply_profile_photo_to_lead

    return apply_profile_photo_to_lead(lead, url)
