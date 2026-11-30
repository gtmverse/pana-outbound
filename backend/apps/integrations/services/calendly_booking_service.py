"""Calendly scheduled-event cancel and programmatic rebook helpers."""

from __future__ import annotations

import logging
import re

import requests

from apps.integrations.api.calendly import (
    CALENDLY_API_BASE,
    _calendly_auth_headers,
    _get_calendly_integration,
)

logger = logging.getLogger(__name__)

_CALENDLY_HTTP_TIMEOUT = 30


def _scheduled_event_uuid(event_uri: str | None) -> str | None:
    uri = (event_uri or "").strip().rstrip("/")
    if not uri:
        return None
    match = re.search(r"/scheduled_events/([^/]+)$", uri)
    if match:
        return match.group(1)
    parts = uri.split("/")
    return parts[-1] if parts else None


def cancel_calendly_scheduled_event(
    integration,
    event_uri: str,
    *,
    reason: str = "Cancelled from demo booking",
) -> tuple[bool, str | None]:
    """POST /scheduled_events/{uuid}/cancellation. Returns (ok, error)."""
    event_uuid = _scheduled_event_uuid(event_uri)
    if not event_uuid:
        return False, "Missing Calendly event URI"

    url = f"{CALENDLY_API_BASE}/scheduled_events/{event_uuid}/cancellation"
    try:
        response = requests.post(
            url,
            headers={
                **_calendly_auth_headers(integration),
                "Content-Type": "application/json",
            },
            json={"reason": (reason or "Cancelled")[:10000]},
            timeout=_CALENDLY_HTTP_TIMEOUT,
        )
        if response.status_code in (200, 201, 204):
            return True, None
        if response.status_code == 404:
            return True, None
        return False, response.text or f"HTTP {response.status_code}"
    except requests.RequestException as exc:
        return False, str(exc)


def create_calendly_invitee_booking(
    integration,
    *,
    event_type_uri: str,
    start_time: str,
    invitee_email: str,
    invitee_name: str = "",
    timezone: str | None = None,
) -> tuple[dict | None, str | None]:
    """
    Create a Calendly booking via POST /invitees.
    Returns (resource dict with event_uri, invitee_uri, meeting_url, error).
    """
    if not (event_type_uri or "").strip():
        return None, "Missing Calendly event type URI"
    if not (invitee_email or "").strip():
        return None, "Missing invitee email"
    if not (start_time or "").strip():
        return None, "Missing start time"

    payload = {
        "event_type": event_type_uri.strip(),
        "start_time": start_time,
        "invitee": {
            "email": invitee_email.strip(),
            "name": (invitee_name or "").strip() or invitee_email.strip(),
        },
    }
    if timezone:
        payload["invitee"]["timezone"] = timezone

    try:
        response = requests.post(
            f"{CALENDLY_API_BASE}/invitees",
            headers={
                **_calendly_auth_headers(integration),
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=15,
        )
        if response.status_code not in (200, 201):
            return None, response.text or f"HTTP {response.status_code}"
        body = response.json()
        resource = body.get("resource", body) or {}
        event_uri = resource.get("event", "") or ""
        meeting_url = resource.get("meeting_url", "") or ""

        if event_uri and not meeting_url:
            event_response = requests.get(
                event_uri,
                headers=_calendly_auth_headers(integration),
                timeout=15,
            )
            if event_response.status_code == 200:
                event_resource = event_response.json().get("resource", {})
                location = event_resource.get("location", {}) or {}
                meeting_url = (
                    location.get("join_url", "")
                    or location.get("location", "")
                    or meeting_url
                )

        return (
            {
                "event_uri": event_uri,
                "invitee_uri": resource.get("uri", ""),
                "meeting_url": meeting_url,
            },
            None,
        )
    except requests.RequestException as exc:
        return None, str(exc)


def resolve_calendly_for_booking(workspace, user):
    return _get_calendly_integration(workspace, user)
