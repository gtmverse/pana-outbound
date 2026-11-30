"""OAuth flow for connecting Gmail/Outlook mailboxes."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

from apps.email_campaigns.models import (
    MailboxAuthType,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
)
from apps.email_campaigns.services.mailbox_defaults import (
    ensure_workspace_has_default,
)
from apps.email_campaigns.services.token_refresh import (
    fetch_google_user_email,
    fetch_outlook_user_email,
)
from apps.integrations.models import OAuthState
from apps.integrations.oauth_callback import OAuthCallbackError, consume_oauth_state

# gmail.readonly is required for reply/bounce detection (thread + message reads).
# gmail.send alone is enough to send, but not to inspect the mailbox afterward.
GMAIL_SCOPES = [
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile',
]
OUTLOOK_SCOPES = [
    'https://graph.microsoft.com/Mail.Send',
    'https://graph.microsoft.com/Mail.Read',
    'https://graph.microsoft.com/User.Read',
    'offline_access',
]


def _normalize_provider(provider: str) -> str:
    p = (provider or '').strip().lower()
    if p in ('gmail', 'google', 'gmail-mailbox'):
        return MailboxProvider.GMAIL
    if p in ('outlook', 'microsoft', 'outlook-mailbox'):
        return MailboxProvider.OUTLOOK
    raise ValueError(f'Unsupported mailbox provider: {provider}')


def start_mailbox_oauth(
    workspace,
    user,
    provider: str,
    *,
    redirect_uri: str,
    app_domain: str | None = None,
) -> dict:
    normalized = _normalize_provider(provider)
    effective_redirect = (redirect_uri or '').strip()
    if not effective_redirect:
        raise ValueError('redirect_uri is required')

    state = secrets.token_urlsafe(32)
    oauth_provider = 'gmail-mailbox' if normalized == MailboxProvider.GMAIL else 'outlook-mailbox'
    OAuthState.create_state(
        state=state,
        user_id=str(user.pk),
        redirect_uri=effective_redirect,
        provider=oauth_provider,
        workspace_id=str(workspace.id),
        app_domain=(app_domain or '').strip() or None,
    )

    if normalized == MailboxProvider.GMAIL:
        client_id = (getattr(settings, 'GOOGLE_OAUTH_CLIENT_ID', None) or '').strip()
        if not client_id:
            raise ValueError('Google OAuth client ID is not configured')
        params = {
            'client_id': client_id,
            'redirect_uri': effective_redirect,
            'response_type': 'code',
            'scope': ' '.join(GMAIL_SCOPES),
            'access_type': 'offline',
            'prompt': 'consent',
            'state': state,
        }
        auth_url = f'https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}'
    else:
        client_id = (getattr(settings, 'MICROSOFT_OAUTH_CLIENT_ID', None) or '').strip()
        if not client_id:
            raise ValueError('Microsoft OAuth client ID is not configured')
        params = {
            'client_id': client_id,
            'redirect_uri': effective_redirect,
            'response_type': 'code',
            'scope': ' '.join(OUTLOOK_SCOPES),
            'response_mode': 'query',
            'prompt': 'consent',
            'state': state,
        }
        auth_url = f'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?{urlencode(params)}'

    return {'auth_url': auth_url, 'provider': normalized}


@transaction.atomic
def complete_mailbox_oauth(
    workspace,
    user,
    provider: str,
    *,
    code: str,
    state: str,
    redirect_uri: str | None = None,
) -> dict:
    normalized = _normalize_provider(provider)
    oauth_provider = 'gmail-mailbox' if normalized == MailboxProvider.GMAIL else 'outlook-mailbox'

    try:
        ctx = consume_oauth_state(
            state,
            user,
            workspace_id=workspace.id,
            redirect_uri=redirect_uri or None,
        )
    except OAuthCallbackError as exc:
        raise ValueError(exc.message) from exc

    effective_redirect = (redirect_uri or '').strip() or ctx.redirect_uri
    token_data = _exchange_code(normalized, code, effective_redirect)

    access_token = token_data.get('access_token', '')
    refresh_token = token_data.get('refresh_token', '')
    expires_in = int(token_data.get('expires_in', 3600))
    expires_at = timezone.now() + timedelta(seconds=expires_in)

    if normalized == MailboxProvider.GMAIL:
        email, name = fetch_google_user_email(access_token)
    else:
        email, name = fetch_outlook_user_email(access_token)

    if not email:
        raise ValueError('Could not determine mailbox email address')

    email = email.strip().lower()
    defaults = {
        'display_name': name or '',
        'auth_type': MailboxAuthType.OAUTH2,
        'credentials': {
            'access_token': access_token,
            'refresh_token': refresh_token,
        },
        'status': MailboxConnectionStatus.CONNECTED,
        'expires_at': expires_at,
        'last_error': '',
        'connected_by': user,
        'config': {},
    }

    connection = (
        MailboxConnection.objects.filter(
            workspace=workspace,
            provider=normalized,
            email_address=email,
        )
        .exclude(status=MailboxConnectionStatus.DISCONNECTED)
        .first()
    )
    if connection is None:
        # Reuse a disconnected row for the same email if present.
        connection = MailboxConnection.objects.filter(
            workspace=workspace,
            provider=normalized,
            email_address=email,
            status=MailboxConnectionStatus.DISCONNECTED,
        ).first()

    if connection is None:
        has_default = MailboxConnection.objects.filter(
            workspace=workspace,
            is_default=True,
        ).exclude(status=MailboxConnectionStatus.DISCONNECTED).exists()
        connection = MailboxConnection.objects.create(
            workspace=workspace,
            provider=normalized,
            email_address=email,
            is_default=not has_default,
            **defaults,
        )
    else:
        for key, value in defaults.items():
            setattr(connection, key, value)
        connection.email_address = email
        connection.provider = normalized
        connection.save()

    ensure_workspace_has_default(workspace.id)
    connection.refresh_from_db()

    # Near-real-time reply detection (Gmail Pub/Sub / Outlook Graph). Best-effort.
    try:
        from apps.email_campaigns.tasks import ensure_mailbox_push_task

        ensure_mailbox_push_task.delay(str(connection.id))
    except Exception:
        logger.info(
            'Could not enqueue mailbox push setup for %s',
            connection.id,
            exc_info=True,
        )

    return {
        'connected': True,
        'connection_id': str(connection.id),
        'email_address': email,
        'provider': normalized,
        'is_default': connection.is_default,
        'app_domain': ctx.app_domain,
    }


def _exchange_code(provider: str, code: str, redirect_uri: str) -> dict:
    if provider == MailboxProvider.GMAIL:
        response = requests.post(
            'https://oauth2.googleapis.com/token',
            data={
                'code': code,
                'client_id': settings.GOOGLE_OAUTH_CLIENT_ID,
                'client_secret': settings.GOOGLE_OAUTH_CLIENT_SECRET,
                'redirect_uri': redirect_uri,
                'grant_type': 'authorization_code',
            },
            timeout=30,
        )
    else:
        response = requests.post(
            'https://login.microsoftonline.com/common/oauth2/v2.0/token',
            data={
                'code': code,
                'client_id': settings.MICROSOFT_OAUTH_CLIENT_ID,
                'client_secret': settings.MICROSOFT_OAUTH_CLIENT_SECRET,
                'redirect_uri': redirect_uri,
                'grant_type': 'authorization_code',
            },
            timeout=30,
        )
    response.raise_for_status()
    return response.json()


@transaction.atomic
def disconnect_mailbox(connection: MailboxConnection) -> None:
    was_default = connection.is_default
    workspace_id = connection.workspace_id
    try:
        from apps.email_campaigns.services.mailbox_push import stop_mailbox_push

        stop_mailbox_push(connection)
    except Exception:
        logger.info(
            'Mailbox push stop failed during disconnect for %s',
            connection.id,
            exc_info=True,
        )
    connection.status = MailboxConnectionStatus.DISCONNECTED
    connection.credentials = {}
    connection.is_default = False
    connection.last_error = ''
    connection.save(
        update_fields=['status', 'credentials', 'is_default', 'last_error', 'updated_at']
    )
    if was_default:
        ensure_workspace_has_default(workspace_id)


def create_or_update_smtp_mailbox(
    workspace,
    user,
    data: dict,
    *,
    connection: MailboxConnection | None = None,
) -> MailboxConnection:
    from apps.email_campaigns.services.smtp_adapter import (
        SmtpValidationError,
        parse_smtp_payload,
        settings_from_connection,
        test_smtp_connection,
    )

    require_password = connection is None or bool(
        data.get('password') or data.get('app_password')
    )
    try:
        config, password, display_name, imap_password = parse_smtp_payload(
            data,
            require_password=require_password if connection else True,
        )
    except SmtpValidationError:
        raise

    email_address = config['from_email']
    label = (data.get('label') or '').strip() or f"SMTP ({email_address})"

    with transaction.atomic():
        if connection is None:
            conflict = (
                MailboxConnection.objects.filter(
                    workspace=workspace,
                    email_address=email_address,
                )
                .exclude(status=MailboxConnectionStatus.DISCONNECTED)
                .first()
            )
            if conflict:
                raise ValueError('A mailbox with this email address is already connected')

            has_default = MailboxConnection.objects.filter(
                workspace=workspace,
                is_default=True,
            ).exclude(status=MailboxConnectionStatus.DISCONNECTED).exists()

            creds: dict = {}
            if password:
                creds['password'] = password
            if imap_password:
                creds['imap_password'] = imap_password

            connection = MailboxConnection(
                workspace=workspace,
                provider=MailboxProvider.SMTP,
                auth_type=MailboxAuthType.SMTP,
                email_address=email_address,
                display_name=display_name,
                label=label,
                config=config,
                credentials=creds,
                status=MailboxConnectionStatus.CONNECTED,
                connected_by=user,
                is_default=not has_default,
                last_error='',
            )
            connection.save()
        else:
            creds = dict(connection.credentials or {})
            if password:
                creds['password'] = password
            if imap_password:
                creds['imap_password'] = imap_password
            elif data.get('imap_enabled') in (False, 'false', '0', 0):
                creds.pop('imap_password', None)
            connection.credentials = creds
            connection.provider = MailboxProvider.SMTP
            connection.auth_type = MailboxAuthType.SMTP
            connection.email_address = email_address
            connection.display_name = display_name or connection.display_name
            connection.label = label or connection.label
            connection.config = config
            connection.status = MailboxConnectionStatus.CONNECTED
            connection.connected_by = user
            connection.last_error = ''
            connection.save()

        # Validate credentials before committing as connected.
        try:
            smtp_settings = settings_from_connection(connection)
            test_smtp_connection(smtp_settings)
            if config.get('imap_enabled'):
                from apps.email_campaigns.services.imap_adapter import (
                    imap_settings_from_connection,
                    test_imap_connection,
                )

                imap_settings = imap_settings_from_connection(connection)
                if imap_settings:
                    test_imap_connection(imap_settings)
        except Exception as exc:
            connection.status = MailboxConnectionStatus.ERROR
            connection.last_error = str(exc)[:2000]
            connection.save(update_fields=['status', 'last_error', 'updated_at'])
            raise ValueError(f'SMTP connection test failed: {exc}') from exc

        ensure_workspace_has_default(workspace.id)
        connection.refresh_from_db()
        return connection
