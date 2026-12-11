"""Calendly OAuth app credentials and webhook signing keys."""

from __future__ import annotations

from django.conf import settings


def _setting(name: str) -> str:
    return (getattr(settings, name, '') or '').strip()


def oauth_credentials() -> tuple[str, str]:
    """(client_id, client_secret); blank strings when unset."""
    return _setting('CALENDLY_CLIENT_ID'), _setting('CALENDLY_CLIENT_SECRET')


def webhook_signing_keys() -> list[str]:
    """Signing keys accepted for incoming Calendly webhooks."""
    key = _setting('CALENDLY_WEBHOOK_SIGNING_KEY')
    return [key] if key else []
