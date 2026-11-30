"""Calendly OAuth apps: the default (Pana Outbound) app and a separate Olai app.

The app is chosen by the OAuth redirect URI: Olai sends
``/api/v1/integrations/calendly/olai/callback/``; everything else uses the default
app. The app used at connect time is stored on the Connection (``config.oauth_app``)
so token refreshes keep using the same client credentials.
"""

from __future__ import annotations

import base64
import hashlib
import hmac

from django.conf import settings

DEFAULT_APP = 'default'
OLAI_APP = 'olai'

DEFAULT_CALLBACK_PATH = '/api/v1/integrations/calendly/callback/'
OLAI_CALLBACK_PATH = '/api/v1/integrations/calendly/olai/callback/'


def _setting(name: str) -> str:
    return (getattr(settings, name, '') or '').strip()


def app_for_redirect_uri(redirect_uri: str | None) -> str:
    uri = (redirect_uri or '').split('?', 1)[0]
    return OLAI_APP if uri.rstrip('/').endswith(OLAI_CALLBACK_PATH.rstrip('/')) else DEFAULT_APP


def normalize_app(app: str | None) -> str:
    return OLAI_APP if (app or '').strip().lower() == OLAI_APP else DEFAULT_APP


def is_olai_app_configured() -> bool:
    return bool(_setting('CALENDLY_OLAI_CLIENT_ID') and _setting('CALENDLY_OLAI_CLIENT_SECRET'))


def oauth_credentials(app: str | None) -> tuple[str, str]:
    """(client_id, client_secret) for the given app; blank strings when unset."""
    if normalize_app(app) == OLAI_APP:
        return _setting('CALENDLY_OLAI_CLIENT_ID'), _setting('CALENDLY_OLAI_CLIENT_SECRET')
    return _setting('CALENDLY_CLIENT_ID'), _setting('CALENDLY_CLIENT_SECRET')


def effective_redirect_uri(redirect_uri: str) -> str:
    """
    Fall back to the default callback when Olai asks for its own app but the
    Olai client is not configured yet, so connect keeps working during rollout.
    """
    if app_for_redirect_uri(redirect_uri) == OLAI_APP and not is_olai_app_configured():
        base, sep, query = redirect_uri.partition('?')
        idx = base.rfind(OLAI_CALLBACK_PATH.rstrip('/'))
        if idx >= 0:
            base = base[:idx] + DEFAULT_CALLBACK_PATH
        return f'{base}{sep}{query}'
    return redirect_uri


def uses_pkce(app: str | None) -> bool:
    """
    Calendly requires PKCE (S256) for OAuth apps created after it became mandatory.
    The Olai app is new; the legacy Pana apps keep the flow they were built with.
    """
    return normalize_app(app) == OLAI_APP


def pkce_code_verifier(state: str) -> str:
    """
    Deterministic PKCE verifier bound to the OAuth state (HMAC with SECRET_KEY),
    so the callback can recreate it without storing it. 43 url-safe chars.
    """
    digest = hmac.new(
        settings.SECRET_KEY.encode(),
        f'calendly-pkce:{state}'.encode(),
        hashlib.sha256,
    ).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b'=').decode()


def pkce_code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b'=').decode()


def webhook_signing_keys() -> list[str]:
    """Signing keys accepted for incoming Calendly webhooks (either app)."""
    keys = [
        _setting('CALENDLY_WEBHOOK_SIGNING_KEY'),
        _setting('CALENDLY_OLAI_WEBHOOK_SIGNING_KEY'),
    ]
    return [k for k in keys if k]
