"""Minimal client for Pana's own HubSpot portal (private app token, Starter tier)."""

from __future__ import annotations

from urllib.parse import quote

import requests
from django.conf import settings

API_BASE = 'https://api.hubapi.com'
FORMS_SUBMIT_URL = (
    'https://api.hsforms.com/submissions/v3/integration/secure/submit/{portal_id}/{form_id}'
)
TIMEOUT_SECONDS = 15


class HubSpotError(Exception):
    pass


class HubSpotRejected(HubSpotError):
    """HubSpot refused the request (bad form id, invalid field). Retrying won't help."""


class HubSpotRetryable(HubSpotError):
    """The request was not accepted (rate limit, no connection). Safe to resend."""


class HubSpotAmbiguous(HubSpotError):
    """No reliable answer (timeout, 5xx). HubSpot may or may not have processed it."""


def _headers() -> dict:
    token = (getattr(settings, 'HUBSPOT_PANA_PRIVATE_APP_TOKEN', '') or '').strip()
    return {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'}


def _request(method: str, url: str, **kwargs) -> requests.Response:
    try:
        resp = requests.request(method, url, headers=_headers(), timeout=TIMEOUT_SECONDS, **kwargs)
    except requests.exceptions.ConnectTimeout as exc:
        raise HubSpotRetryable(f'connect timeout: {exc}') from exc
    except requests.exceptions.RequestException as exc:
        # Read timeouts and dropped connections may happen after HubSpot
        # received the request.
        raise HubSpotAmbiguous(f'{type(exc).__name__}: {exc}') from exc
    if resp.status_code == 429:
        raise HubSpotRetryable(f'rate limited: {resp.text[:300]}')
    if resp.status_code in (401, 403):
        # Token or scope problem: nothing was processed, resend once fixed.
        raise HubSpotRetryable(f'auth HTTP {resp.status_code}: {resp.text[:300]}')
    if resp.status_code >= 500:
        raise HubSpotAmbiguous(f'HTTP {resp.status_code}: {resp.text[:300]}')
    return resp


def upsert_contact(email: str, properties: dict) -> None:
    """Create or update the contact keyed by email, writing only the given properties."""
    resp = _request(
        'POST',
        f'{API_BASE}/crm/v3/objects/contacts/batch/upsert',
        json={'inputs': [{'id': email, 'idProperty': 'email', 'properties': properties}]},
    )
    if resp.status_code >= 400:
        raise HubSpotRejected(f'upsert HTTP {resp.status_code}: {resp.text[:300]}')


def get_contact(email: str, properties: list[str]) -> dict | None:
    """Contact properties by email, or None when no contact exists."""
    resp = _request(
        'GET',
        f'{API_BASE}/crm/v3/objects/contacts/{quote(email, safe="")}',
        params={'idProperty': 'email', 'properties': ','.join(properties)},
    )
    if resp.status_code == 404:
        return None
    if resp.status_code >= 400:
        raise HubSpotRejected(f'get contact HTTP {resp.status_code}: {resp.text[:300]}')
    return (resp.json() or {}).get('properties') or {}


def submit_form(
    form_id: str,
    fields: dict,
    *,
    page_uri: str = '',
) -> None:
    """
    Submit the form. No legalConsentOptions are sent, so a submission never
    changes the contact's subscription status in HubSpot.
    """
    portal_id = (getattr(settings, 'HUBSPOT_PANA_PORTAL_ID', '') or '').strip()
    body: dict = {
        'fields': [
            {'objectTypeId': '0-1', 'name': name, 'value': str(value)}
            for name, value in fields.items()
            if value not in (None, '')
        ],
    }
    if page_uri:
        # Matches the domain allowlisted for the portal's form submissions.
        body['context'] = {'pageUri': page_uri, 'pageName': 'Pana Olai'}
    resp = _request(
        'POST',
        FORMS_SUBMIT_URL.format(portal_id=portal_id, form_id=form_id),
        json=body,
    )
    if resp.status_code >= 400:
        raise HubSpotRejected(f'form HTTP {resp.status_code}: {resp.text[:300]}')


def form_submission_exists(form_id: str, email: str, *, since_ms: int, max_pages: int = 10) -> bool:
    """
    True when the form has a submission for ``email`` at or after ``since_ms``.

    Used to settle an ambiguous submit (timeout / 5xx) before retrying.
    Results come newest first, so paging stops once older than ``since_ms``.
    """
    target = email.strip().lower()
    after = None
    for _ in range(max_pages):
        params = {'limit': 50}
        if after:
            params['after'] = after
        resp = _request(
            'GET',
            f'{API_BASE}/form-integrations/v1/submissions/forms/{form_id}',
            params=params,
        )
        if resp.status_code >= 400:
            raise HubSpotRetryable(f'submissions HTTP {resp.status_code}: {resp.text[:300]}')
        data = resp.json() or {}
        results = data.get('results') or []
        for row in results:
            submitted = int(row.get('submittedAt') or 0)
            if submitted < since_ms:
                return False
            for value in row.get('values') or []:
                if value.get('name') == 'email' and str(value.get('value') or '').strip().lower() == target:
                    return True
        after = ((data.get('paging') or {}).get('next') or {}).get('after')
        if not after or not results:
            return False
    # Too many newer submissions to scan; treat as unknown rather than absent.
    raise HubSpotAmbiguous('submission scan exceeded page limit')
