"""
Microsoft Calendar service — all Graph API calls.

Mirrors CalendarService (Google) in structure so views can call both symmetrically.

Key changes vs original:
  - Tenant read from settings.MICROSOFT_OAUTH_TENANT_ID, falls back to 'common'
    so personal accounts (@outlook.com) also work.
  - ensure_valid_token() guards against None expires_at.
  - graph_request() now extracts Graph error messages from response JSON.
  - create_calendar_event / update_calendar_event consolidated through graph_request().
  - create_demo_event_with_teams() falls back to normal Outlook event when Teams
    online-meeting creation fails (e.g. missing Exchange Online mailbox).
  - Mailbox detection helper added (_check_mailbox).
  - All Graph calls log URL, method, status, and Graph error details.
  - No debug print() statements.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.utils import timezone

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

_GRAPH_BASE = "https://graph.microsoft.com/v1.0"
_HTTP_TIMEOUT = 30

_DEFAULT_SCOPES = [
    "offline_access",
    "User.Read",
    "Calendars.ReadWrite",
]

# ---------------------------------------------------------------------------
# Exceptions
# ---------------------------------------------------------------------------


class MicrosoftGraphError(Exception):
    """Raised on non-2xx Microsoft Graph responses."""

    def __init__(self, message: str, status_code: int = 0, graph_code: str = ""):
        super().__init__(message)
        self.status_code = status_code
        self.graph_code = graph_code


class MicrosoftTokenExpiredError(MicrosoftGraphError):
    """Raised when the access token is expired and cannot be refreshed."""


class MicrosoftMailboxNotFoundError(MicrosoftGraphError):
    """Raised when the account has no Exchange Online mailbox."""


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _tenant_id() -> str:
    """Return the configured tenant ID, or 'common' for multi-tenant."""
    return (
        getattr(settings, "MICROSOFT_OAUTH_TENANT_ID", None) or "common"
    ).strip()


def _token_url() -> str:
    return (
        f"https://login.microsoftonline.com/{_tenant_id()}/oauth2/v2.0/token"
    )


def _auth_url() -> str:
    return (
        f"https://login.microsoftonline.com/{_tenant_id()}/oauth2/v2.0/authorize"
    )


def _graph_headers(access_token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }


def _extract_graph_error(response: requests.Response) -> tuple[str, str]:
    """
    Return (human_message, graph_error_code) from a Graph error response.
    Never raises.
    """
    try:
        body = response.json()
        err = body.get("error") or {}
        if isinstance(err, dict):
            code = err.get("code", "")
            msg = err.get("message", response.text or f"HTTP {response.status_code}")
            return msg, code
    except Exception:
        pass
    return response.text or f"HTTP {response.status_code}", ""


def _raise_graph_error(response: requests.Response, context: str = "") -> None:
    """Raise a typed MicrosoftGraphError for non-2xx responses."""
    if response.ok:
        return
    msg, code = _extract_graph_error(response)
    prefix = f"{context}: " if context else ""
    full_msg = f"{prefix}{msg}"

    logger.error(
        "Microsoft Graph %s — status=%s code=%r message=%r",
        context or response.url,
        response.status_code,
        code,
        msg,
    )

    if response.status_code == 401:
        raise MicrosoftTokenExpiredError(full_msg, response.status_code, code)
    if response.status_code == 403 and code in ("ErrorMailboxNotEnabledForRESTAPI", "MailboxNotEnabledForRESTAPI"):
        raise MicrosoftMailboxNotFoundError(
            "This Microsoft account does not have an Exchange Online mailbox. "
            "Calendar events cannot be created.",
            response.status_code,
            code,
        )
    if response.status_code == 404 and "mailbox" in msg.lower():
        raise MicrosoftMailboxNotFoundError(
            "This Microsoft account does not have an Exchange Online mailbox. "
            "Calendar events cannot be created.",
            response.status_code,
            code,
        )
    raise MicrosoftGraphError(full_msg, response.status_code, code)


def _update_sync_errors(event, provider_key: str, message: str) -> None:
    """Write a sync error for provider_key into event.calendar_sync_errors."""
    errors = dict(event.calendar_sync_errors or {})
    errors[provider_key] = message
    errors["timestamp"] = timezone.now().isoformat()
    event.calendar_sync_errors = errors
    event.save(update_fields=["calendar_sync_errors"])


# ---------------------------------------------------------------------------
# MicrosoftCalendarService
# ---------------------------------------------------------------------------


class MicrosoftCalendarService:
    """
    Service for interacting with Microsoft Graph Calendar API.
    Mirrors CalendarService (Google) in structure so events/api/views.py
    can call both symmetrically.

    All public static methods accept an access_token string.
    Token refresh is handled by ensure_valid_token() which accepts an adapter
    (ConnectionMicrosoftTokenAdapter) that wraps the Connection row.
    """

    # Keep these as class attributes for legacy compat — actual values are
    # built from settings at call time via the module-level helpers above.
    GRAPH_BASE_URL = _GRAPH_BASE
    SCOPES = _DEFAULT_SCOPES

    @property
    def TENANT_ID(self) -> str:  # noqa: N802
        return _tenant_id()

    @property
    def TOKEN_URL(self) -> str:  # noqa: N802
        return _token_url()

    @property
    def AUTH_URL(self) -> str:  # noqa: N802
        return _auth_url()

    # ------------------------------------------------------------------ #
    # Auth URL                                                             #
    # ------------------------------------------------------------------ #

    @staticmethod
    def generate_auth_url(redirect_uri: str, state: str) -> str:
        """
        Build the Microsoft OAuth2 authorization URL.
        Called by MicrosoftCalendarConnector.build_authorize_url().
        """
        client_id = (
            getattr(settings, "MICROSOFT_OAUTH_CLIENT_ID", None) or ""
        ).strip()
        if not client_id:
            raise ValueError(
                "Microsoft OAuth client ID is not configured. "
                "Set MICROSOFT_OAUTH_CLIENT_ID in the backend .env."
            )
        params = {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": " ".join(_DEFAULT_SCOPES),
            "response_mode": "query",
            "prompt": "consent",
            "state": state,
        }
        return f"{_auth_url()}?{urlencode(params)}"

    # ------------------------------------------------------------------ #
    # Datetime helpers                                                     #
    # ------------------------------------------------------------------ #

    @staticmethod
    def _dt_to_microsoft_datetime(dt) -> str | None:
        """Convert a Django datetime to ISO 8601 string for Graph API."""
        if dt is None:
            return None
        if timezone.is_aware(dt):
            return dt.isoformat()
        return dt.strftime("%Y-%m-%dT%H:%M:%S")

    @staticmethod
    def resolve_event_time_range(event):
        """
        Returns (start_iso, end_iso, tz_name) for Graph dateTime + timeZone fields.
        Mirrors CalendarService.resolve_event_time_range_for_google().
        """
        tz_name = (event.timezone or "UTC").strip() or "UTC"

        if event.start_date and event.end_date:
            s = event.start_time.strftime("%H:%M:%S") if event.start_time else "00:00:00"
            e = event.end_time.strftime("%H:%M:%S") if event.end_time else "00:00:00"
            return (
                f"{event.start_date.isoformat()}T{s}",
                f"{event.end_date.isoformat()}T{e}",
                tz_name,
            )

        if event.start_date:
            s = event.start_time.strftime("%H:%M:%S") if event.start_time else "00:00:00"
            e = event.end_time.strftime("%H:%M:%S") if event.end_time else "23:59:59"
            d = event.start_date.isoformat()
            return f"{d}T{s}", f"{d}T{e}", tz_name

        if event.start_datetime:
            end_dt = event.end_datetime or (event.start_datetime + timedelta(hours=1))
            return (
                MicrosoftCalendarService._dt_to_microsoft_datetime(event.start_datetime),
                MicrosoftCalendarService._dt_to_microsoft_datetime(end_dt),
                tz_name,
            )

        return None, None, None

    # ------------------------------------------------------------------ #
    # Token exchange / refresh                                             #
    # ------------------------------------------------------------------ #

    @staticmethod
    def exchange_code_for_tokens(code: str, redirect_uri: str) -> dict[str, Any]:
        """Exchange an OAuth authorization code for access + refresh tokens."""
        response = requests.post(
            _token_url(),
            data={
                "client_id": settings.MICROSOFT_OAUTH_CLIENT_ID,
                "client_secret": settings.MICROSOFT_OAUTH_CLIENT_SECRET,
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
            },
            timeout=_HTTP_TIMEOUT,
        )
        logger.info("Microsoft token exchange: status=%s", response.status_code)
        if not response.ok:
            msg, _ = _extract_graph_error(response)
            raise MicrosoftGraphError(
                f"OAuth token exchange failed: {msg}", response.status_code
            )
        return response.json()

    @staticmethod
    def refresh_access_token(refresh_token: str) -> dict[str, Any]:
        """Exchange a refresh token for a new access token."""
        response = requests.post(
            _token_url(),
            data={
                "client_id": settings.MICROSOFT_OAUTH_CLIENT_ID,
                "client_secret": settings.MICROSOFT_OAUTH_CLIENT_SECRET,
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
            },
            timeout=_HTTP_TIMEOUT,
        )
        logger.info("Microsoft token refresh: status=%s", response.status_code)
        if not response.ok:
            msg, _ = _extract_graph_error(response)
            raise MicrosoftTokenExpiredError(
                f"Token refresh failed — reconnect Microsoft Calendar: {msg}",
                response.status_code,
            )
        return response.json()

    @staticmethod
    def ensure_valid_token(oauth_token, force_refresh: bool = False) -> str:
        """
        Return a valid access token, refreshing if expired (5-minute buffer) or forced.

        ``oauth_token`` must be a ConnectionMicrosoftTokenAdapter instance.
        Raises MicrosoftTokenExpiredError when refresh also fails.
        """
        expires_at = getattr(oauth_token, "expires_at", None)
        is_expired = (
            force_refresh
            or expires_at is None
            or expires_at <= timezone.now() + timedelta(minutes=5)
        )

        if is_expired:
            refresh_token = getattr(oauth_token, "refresh_token", None)
            if not refresh_token:
                raise MicrosoftTokenExpiredError(
                    "Microsoft Calendar refresh token missing. "
                    "Reconnect Microsoft Calendar under Settings → Integrations."
                )
            logger.info(
                "Refreshing Microsoft token for user=%s (forced=%s)",
                getattr(oauth_token, "user", None),
                force_refresh,
            )
            new_tokens = MicrosoftCalendarService.refresh_access_token(refresh_token)
            oauth_token.access_token_encrypted = new_tokens["access_token"]
            oauth_token.expires_at = timezone.now() + timedelta(
                seconds=int(new_tokens.get("expires_in", 3600))
            )
            # Update refresh token if a new one was issued
            if new_tokens.get("refresh_token"):
                oauth_token.refresh_token_encrypted = new_tokens["refresh_token"]
            oauth_token.save()
            logger.info("Microsoft token refreshed successfully")

        return oauth_token.access_token

    # ------------------------------------------------------------------ #
    # Graph API helpers                                                    #
    # ------------------------------------------------------------------ #

    @staticmethod
    def get_user_profile(access_token: str) -> dict[str, Any]:
        """GET /me — returns the authenticated user's profile."""
        url = f"{_GRAPH_BASE}/me"
        logger.debug("Microsoft Graph GET %s", url)
        response = requests.get(
            url,
            headers=_graph_headers(access_token),
            timeout=_HTTP_TIMEOUT,
        )
        _raise_graph_error(response, "GET /me")
        return response.json()

    @staticmethod
    def _check_mailbox(access_token: str) -> bool:
        """
        Return True if the account has an Exchange Online mailbox (required for
        Calendar API and Teams meeting creation).

        Checks GET /me/mailboxSettings — returns 403/404 with a known error
        code when no Exchange mailbox is provisioned.
        """
        url = f"{_GRAPH_BASE}/me/mailboxSettings"
        logger.debug("Microsoft Graph GET %s (mailbox check)", url)
        response = requests.get(
            url,
            headers=_graph_headers(access_token),
            timeout=_HTTP_TIMEOUT,
        )
        if response.ok:
            return True
        _, code = _extract_graph_error(response)
        if response.status_code in (403, 404) or code in (
            "ErrorMailboxNotEnabledForRESTAPI",
            "MailboxNotEnabledForRESTAPI",
            "MailboxNotFound",
        ):
            return False
        # Any other error — assume mailbox might exist, let the real call surface it
        return True

    @staticmethod
    def graph_request(
        method: str,
        endpoint: str,
        access_token: str,
        payload: dict | None = None,
        params: dict | None = None,
        context: str = "",
    ) -> dict[str, Any]:
        """
        Generic Microsoft Graph HTTP helper.

        Logs URL, method, status. Extracts Graph error messages on failure.
        Raises MicrosoftGraphError (or subclass) on non-2xx responses.
        """
        url = f"{_GRAPH_BASE}{endpoint}"
        logger.debug("Microsoft Graph %s %s payload_keys=%s", method.upper(), url, list((payload or {}).keys()))

        response = requests.request(
            method=method,
            url=url,
            headers=_graph_headers(access_token),
            json=payload,
            params=params,
            timeout=_HTTP_TIMEOUT,
        )
        logger.info(
            "Microsoft Graph %s %s → %s",
            method.upper(),
            url,
            response.status_code,
        )
        _raise_graph_error(response, context or f"{method.upper()} {endpoint}")

        if response.content:
            return response.json()
        return {}

    # ------------------------------------------------------------------ #
    # Calendar event CRUD                                                  #
    # ------------------------------------------------------------------ #

    @staticmethod
    def _build_event_payload(event_data: dict) -> dict[str, Any]:
        """Build the Graph event body shared by create and update."""
        location_parts = [
            event_data.get("venue_name", ""),
            event_data.get("address", ""),
            event_data.get("city", ""),
            event_data.get("country", ""),
        ]
        location = ", ".join(p for p in location_parts if p)
        tz_name = event_data.get("timezone", "UTC") or "UTC"

        payload: dict[str, Any] = {
            "subject": event_data["name"],
            "body": {
                "contentType": "HTML",
                "content": event_data.get("description", "") or "",
            },
            "start": {
                "dateTime": event_data["start_date"],
                "timeZone": tz_name,
            },
            "end": {
                "dateTime": event_data["end_date"],
                "timeZone": tz_name,
            },
            "location": {"displayName": location},
            "isReminderOn": True,
            "reminderMinutesBeforeStart": 30,
        }

        invited = event_data.get("invited_users") or []
        attendees = [
            {"emailAddress": {"address": email}, "type": "required"}
            for email in invited
            if isinstance(email, str) and "@" in email
        ]
        if attendees:
            payload["attendees"] = attendees

        if event_data.get("online_meeting_enabled"):
            payload["isOnlineMeeting"] = True
            payload["onlineMeetingProvider"] = "teamsForBusiness"

        return payload

    @staticmethod
    def create_calendar_event(access_token: str, event_data: dict) -> dict[str, Any]:
        """
        Create an event in the user's default Outlook calendar.

        event_data keys: name, description, start_date (ISO), end_date (ISO),
        venue_name, address, city, country, timezone, invited_users.
        """
        payload = MicrosoftCalendarService._build_event_payload(event_data)
        return MicrosoftCalendarService.graph_request(
            "POST", "/me/events", access_token, payload=payload,
            context="Create calendar event",
        )

    @staticmethod
    def update_calendar_event(
        access_token: str, microsoft_event_id: str, event_data: dict
    ) -> dict[str, Any]:
        """PATCH an existing Outlook calendar event."""
        payload = MicrosoftCalendarService._build_event_payload(event_data)
        return MicrosoftCalendarService.graph_request(
            "PATCH",
            f"/me/events/{microsoft_event_id}",
            access_token,
            payload=payload,
            context="Update calendar event",
        )

    @staticmethod
    def delete_calendar_event(access_token: str, microsoft_event_id: str) -> bool:
        """
        DELETE a calendar event. Returns True on success including 404 (already deleted).
        """
        url = f"{_GRAPH_BASE}/me/events/{microsoft_event_id}"
        logger.debug("Microsoft Graph DELETE %s", url)
        response = requests.delete(
            url,
            headers=_graph_headers(access_token),
            timeout=_HTTP_TIMEOUT,
        )
        logger.info("Microsoft Graph DELETE %s → %s", url, response.status_code)
        if response.status_code == 404:
            logger.info("Microsoft Calendar event %s already deleted", microsoft_event_id)
            return True
        _raise_graph_error(response, f"Delete calendar event {microsoft_event_id}")
        return True

    # ------------------------------------------------------------------ #
    # Demo event (with Teams fallback)                                    #
    # ------------------------------------------------------------------ #

    @staticmethod
    def create_demo_event_with_teams(
        access_token: str,
        title: str,
        start_dt,
        end_dt,
        attendee_email: str,
        description: str = "",
        timezone_name: str = "UTC",
    ) -> dict[str, Any]:
        """
        Create a Microsoft Calendar event.

        Attempts to create a Teams online meeting (isOnlineMeeting=true).
        If the account lacks an Exchange Online mailbox or Teams licence,
        automatically falls back to a plain Outlook event without Teams.

        Returns: { microsoft_event_id, meeting_link, web_link }
        """
        start_iso = MicrosoftCalendarService._dt_to_microsoft_datetime(start_dt)
        end_iso = MicrosoftCalendarService._dt_to_microsoft_datetime(end_dt)

        base_payload: dict[str, Any] = {
            "subject": title,
            "body": {"contentType": "HTML", "content": description or ""},
            "start": {"dateTime": start_iso, "timeZone": timezone_name},
            "end": {"dateTime": end_iso, "timeZone": timezone_name},
            "attendees": [
                {"emailAddress": {"address": attendee_email}, "type": "required"}
            ],
            "isReminderOn": True,
            "reminderMinutesBeforeStart": 30,
        }

        # --- Attempt 1: with Teams online meeting ---
        teams_payload = {
            **base_payload,
            "isOnlineMeeting": True,
            "onlineMeetingProvider": "teamsForBusiness",
        }

        logger.info(
            "Microsoft: creating demo event with Teams for attendee=%s", attendee_email
        )
        try:
            event = MicrosoftCalendarService.graph_request(
                "POST", "/me/events", access_token,
                payload=teams_payload,
                context="Create Teams demo event",
            )
            online_meeting = event.get("onlineMeeting") or {}
            meeting_link = online_meeting.get("joinUrl", "")
            logger.info(
                "Microsoft: Teams demo event created id=%s meeting_link=%s",
                event.get("id"),
                bool(meeting_link),
            )
            return {
                "microsoft_event_id": event.get("id", ""),
                "meeting_link": meeting_link,
                "web_link": event.get("webLink", ""),
                "teams_meeting": True,
            }

        except MicrosoftMailboxNotFoundError:
            raise  # no point falling back — no mailbox at all

        except MicrosoftGraphError as exc:
            # 403 / 423 can mean Teams not licensed; fall back to plain Outlook event
            if exc.status_code in (400, 403, 423):
                logger.warning(
                    "Microsoft: Teams meeting creation failed (status=%s code=%s) "
                    "— falling back to plain Outlook event",
                    exc.status_code,
                    exc.graph_code,
                )
            else:
                raise

        # --- Attempt 2: plain Outlook event (no Teams) ---
        logger.info("Microsoft: creating plain Outlook demo event (no Teams)")
        event = MicrosoftCalendarService.graph_request(
            "POST", "/me/events", access_token,
            payload=base_payload,
            context="Create Outlook demo event (fallback)",
        )
        logger.info("Microsoft: plain Outlook event created id=%s", event.get("id"))
        return {
            "microsoft_event_id": event.get("id", ""),
            "meeting_link": "",
            "web_link": event.get("webLink", ""),
            "teams_meeting": False,
            "teams_fallback_reason": "Teams meeting not available for this account",
        }

    # ------------------------------------------------------------------ #
    # High-level sync                                                      #
    # ------------------------------------------------------------------ #

    @staticmethod
    def sync_event_to_microsoft_calendar(event, user, workspace):
        """
        High-level method to sync an Event model instance to Microsoft Calendar.
        Mirrors CalendarService.sync_event_to_google_calendar().

        Handles creation and updates; stores the remote event ID in
        event.microsoft_calendar_event_id.
        """
        logger.info(
            "Microsoft Calendar sync: starting for event=%s (%s)",
            event.name,
            event.id,
        )

        try:
            if not getattr(event, "calendar_sync_enabled", True):
                logger.debug("Sync skipped: calendar_sync_enabled=False for event %s", event.id)
                return None

            oauth_token = MicrosoftCalendarService.get_workspace_microsoft_token(workspace, user)
            if not oauth_token:
                msg = (
                    f"No Microsoft OAuth token for workspace {workspace.id}. "
                    "Connect Microsoft Calendar in Settings → Integrations."
                )
                logger.warning(msg)
                _update_sync_errors(event, "microsoft", msg)
                return None

            logger.debug("Microsoft Calendar sync: using account %s", getattr(oauth_token, "user", None))

            access_token = MicrosoftCalendarService.ensure_valid_token(oauth_token)

            start_iso, end_iso, tz_name = MicrosoftCalendarService.resolve_event_time_range(event)
            if not start_iso or not end_iso:
                msg = "Event has no start/end schedule — add dates before syncing to Microsoft Calendar."
                logger.warning("Microsoft Calendar sync skipped for event %s: %s", event.id, msg)
                _update_sync_errors(event, "microsoft", msg)
                return None

            all_emails: set[str] = set()
            if isinstance(event.organizer, list):
                all_emails.update(e for e in event.organizer if isinstance(e, str) and "@" in e)
            if isinstance(event.invited_users, list):
                all_emails.update(e for e in event.invited_users if isinstance(e, str) and "@" in e)

            event_data = {
                "name": event.name,
                "description": event.description,
                "start_date": start_iso,
                "end_date": end_iso,
                "venue_name": getattr(event, "venue_name", ""),
                "address": getattr(event, "address", ""),
                "city": getattr(event, "city", ""),
                "country": getattr(event, "country", ""),
                "invited_users": list(all_emails),
                "timezone": tz_name,
                "online_meeting_enabled": getattr(event, "online_meeting_enabled", False),
            }

            ms_event_id = getattr(event, "microsoft_calendar_event_id", None)

            def _do_sync(token: str):
                if ms_event_id:
                    logger.debug("Microsoft Calendar sync: updating event %s", ms_event_id)
                    return MicrosoftCalendarService.update_calendar_event(token, ms_event_id, event_data)
                logger.debug("Microsoft Calendar sync: creating new event")
                return MicrosoftCalendarService.create_calendar_event(token, event_data)

            try:
                result = _do_sync(access_token)
            except MicrosoftTokenExpiredError:
                logger.info("Microsoft Calendar: 401 — refreshing token and retrying")
                access_token = MicrosoftCalendarService.ensure_valid_token(oauth_token, force_refresh=True)
                result = _do_sync(access_token)

            if not ms_event_id:
                event.microsoft_calendar_event_id = result.get("id", "")
                logger.info(
                    "Microsoft Calendar event created: id=%s", event.microsoft_calendar_event_id
                )

            # Extract meeting link and web link
            online_meeting = result.get("onlineMeeting") or {}
            event.calendar_join_url = online_meeting.get("joinUrl", "") or event.calendar_join_url
            event.calendar_web_link = result.get("webLink", "") or event.calendar_web_link
            event.calendar_provider = 'microsoft'
            event.calendar_sync_status = 'success'
            event.calendar_last_synced_at = timezone.now()

            errors = dict(event.calendar_sync_errors or {})
            errors.pop("microsoft", None)
            event.calendar_sync_errors = errors
            event.save(update_fields=[
                "microsoft_calendar_event_id",
                "calendar_sync_errors",
                "calendar_join_url",
                "calendar_web_link",
                "calendar_provider",
                "calendar_sync_status",
                "calendar_last_synced_at",
            ])

            logger.info("Microsoft Calendar sync: completed for event %s", event.id)
            return result

        except Exception as exc:
            error_msg = str(exc)
            logger.error(
                "Microsoft Calendar sync FAILED for event %s: %s",
                event.id,
                error_msg,
                exc_info=True,
            )
            event.calendar_sync_status = 'failed'
            _update_sync_errors(event, "microsoft", error_msg)
            event.save(update_fields=["calendar_sync_status"])
            raise

    # ------------------------------------------------------------------ #
    # Token resolution                                                     #
    # ------------------------------------------------------------------ #

    @staticmethod
    def get_workspace_microsoft_token(workspace, user):
        """Resolve active Microsoft Connection for a workspace/user."""
        from apps.integrations.services.credential_resolver import (
            resolve_microsoft_oauth_token,
        )
        return resolve_microsoft_oauth_token(workspace, user)