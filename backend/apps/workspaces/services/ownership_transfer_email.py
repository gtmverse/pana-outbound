"""Emails sent when workspace ownership is transferred."""

import logging

from django.conf import settings

from common.platform_email import send_platform_email

logger = logging.getLogger(__name__)


def _display_name(user) -> str:
    meta = user.metadata or {}
    first = (meta.get('first_name') or '').strip()
    last = (meta.get('last_name') or '').strip()
    combined = f'{first} {last}'.strip()
    return combined or (user.name or '').strip() or user.email


def _workspace_settings_url(workspace) -> str:
    app_domain = getattr(settings, 'APP_DOMAIN', 'http://localhost:3000').rstrip('/')
    return f'{app_domain}/events/{workspace.id}/settings/general'


def send_ownership_transferred_emails(*, workspace, previous_owner, new_owner) -> None:
    """Notify the new and previous owners after a successful transfer."""
    workspace_name = workspace.name or 'your workspace'
    settings_url = _workspace_settings_url(workspace)
    previous_name = _display_name(previous_owner)
    new_name = _display_name(new_owner)

    result = send_platform_email(
        'ownership_transferred_new_owner',
        new_owner.email,
        {
            'workspace_name': workspace_name,
            'previous_owner_name': previous_name,
            'previous_owner_email': previous_owner.email,
            'settings_link': settings_url,
        },
    )
    if result.get('error'):
        logger.error(
            'Failed to send ownership transfer email to new owner %s: %s',
            new_owner.email,
            result['error'],
        )

    result = send_platform_email(
        'ownership_transferred_previous_owner',
        previous_owner.email,
        {
            'workspace_name': workspace_name,
            'new_owner_name': new_name,
            'new_owner_email': new_owner.email,
            'settings_link': settings_url,
        },
    )
    if result.get('error'):
        logger.error(
            'Failed to send ownership transfer email to previous owner %s: %s',
            previous_owner.email,
            result['error'],
        )
