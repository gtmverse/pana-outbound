"""Token refresh for mailbox OAuth credentials."""

from __future__ import annotations

import logging
from datetime import timedelta

import requests
from django.conf import settings
from django.utils import timezone

from apps.email_campaigns.models import MailboxConnection, MailboxConnectionStatus, MailboxProvider

logger = logging.getLogger(__name__)


class TransientProviderError(Exception):
    """Retryable provider error."""


def ensure_valid_access_token(connection: MailboxConnection) -> str:
    """Refresh token if expired; return valid access token."""
    creds = connection.credentials or {}
    access_token = creds.get('access_token', '')
    if connection.expires_at and connection.expires_at > timezone.now() + timedelta(minutes=2):
        return access_token

    refresh_token = creds.get('refresh_token', '')
    if not refresh_token:
        connection.status = MailboxConnectionStatus.EXPIRED
        connection.last_error = 'No refresh token available'
        connection.save(update_fields=['status', 'last_error', 'updated_at'])
        raise ValueError('Mailbox connection expired — reconnect required')

    if connection.provider == MailboxProvider.GMAIL:
        data = _refresh_google(refresh_token)
    elif connection.provider == MailboxProvider.OUTLOOK:
        data = _refresh_microsoft(refresh_token)
    else:
        raise ValueError(f'Unknown provider: {connection.provider}')

    new_access = data.get('access_token', '')
    if not new_access:
        connection.status = MailboxConnectionStatus.ERROR
        connection.last_error = 'Token refresh returned no access token'
        connection.save(update_fields=['status', 'last_error', 'updated_at'])
        raise ValueError(connection.last_error)

    expires_in = int(data.get('expires_in', 3600))
    connection.credentials = {
        'access_token': new_access,
        'refresh_token': data.get('refresh_token') or refresh_token,
    }
    connection.expires_at = timezone.now() + timedelta(seconds=expires_in)
    connection.status = MailboxConnectionStatus.CONNECTED
    connection.last_error = ''
    connection.save(
        update_fields=['credentials', 'expires_at', 'status', 'last_error', 'updated_at']
    )
    return new_access


def _refresh_google(refresh_token: str) -> dict:
    try:
        response = requests.post(
            'https://oauth2.googleapis.com/token',
            data={
                'client_id': settings.GOOGLE_OAUTH_CLIENT_ID,
                'client_secret': settings.GOOGLE_OAUTH_CLIENT_SECRET,
                'refresh_token': refresh_token,
                'grant_type': 'refresh_token',
            },
            timeout=30,
        )
        if response.status_code >= 500:
            raise TransientProviderError(response.text)
        response.raise_for_status()
        return response.json()
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc


def _refresh_microsoft(refresh_token: str) -> dict:
    try:
        response = requests.post(
            'https://login.microsoftonline.com/common/oauth2/v2.0/token',
            data={
                'client_id': settings.MICROSOFT_OAUTH_CLIENT_ID,
                'client_secret': settings.MICROSOFT_OAUTH_CLIENT_SECRET,
                'refresh_token': refresh_token,
                'grant_type': 'refresh_token',
            },
            timeout=30,
        )
        if response.status_code >= 500:
            raise TransientProviderError(response.text)
        response.raise_for_status()
        return response.json()
    except requests.RequestException as exc:
        raise TransientProviderError(str(exc)) from exc


def fetch_google_user_email(access_token: str) -> tuple[str, str]:
    response = requests.get(
        'https://www.googleapis.com/oauth2/v2/userinfo',
        headers={'Authorization': f'Bearer {access_token}'},
        timeout=30,
    )
    response.raise_for_status()
    data = response.json()
    return data.get('email', ''), data.get('name', '')


def fetch_outlook_user_email(access_token: str) -> tuple[str, str]:
    response = requests.get(
        'https://graph.microsoft.com/v1.0/me',
        headers={'Authorization': f'Bearer {access_token}'},
        timeout=30,
    )
    response.raise_for_status()
    data = response.json()
    email = data.get('mail') or data.get('userPrincipalName', '')
    return email, data.get('displayName', '')
