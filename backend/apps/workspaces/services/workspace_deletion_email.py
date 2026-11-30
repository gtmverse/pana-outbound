"""Emails sent when a workspace deletion is scheduled or executed."""

import logging
from datetime import datetime

from django.conf import settings

logger = logging.getLogger(__name__)


def _format_scheduled_at(scheduled_for: datetime) -> str:
    return scheduled_for.strftime('%B %d, %Y at %H:%M UTC')


def notify_workspace_deletion_scheduled(
    *,
    workspace_name: str,
    member_emails: list[str],
    deleted_by_name: str,
    deleted_by_email: str,
    scheduled_for: datetime,
    owner_email: str,
    cancel_token: str | None = None,
) -> None:
    """Notify workspace owner and members that deletion has been scheduled."""
    from common.platform_email import send_platform_email

    if not getattr(settings, 'RESEND_API_KEY', None):
        logger.warning(
            'RESEND_API_KEY not configured; workspace deletion emails skipped',
        )
        return

    app_domain = getattr(settings, 'APP_DOMAIN', 'http://localhost:3000').rstrip('/')
    scheduled_at = _format_scheduled_at(scheduled_for)
    owner_email_norm = (owner_email or '').strip().lower()
    member_recipients = [
        e.strip()
        for e in member_emails
        if e and e.strip().lower() != owner_email_norm
    ]

    if member_recipients:
        result = send_platform_email(
            'workspace_deletion_scheduled_member',
            member_recipients,
            {
                'workspace_name': workspace_name,
                'scheduled_at': scheduled_at,
                'deleted_by_name': deleted_by_name,
            },
        )
        if result.get('error'):
            logger.exception(
                'Failed to send workspace deletion scheduled member emails for %s: %s',
                workspace_name,
                result['error'],
            )

    if owner_email_norm:
        token = (cancel_token or '').strip()
        cancel_link = (
            f'{app_domain}/workspace/cancel-deletion?token={token}'
            if token
            else f'{app_domain}/onboarding'
        )
        result = send_platform_email(
            'workspace_deletion_scheduled_owner',
            owner_email_norm,
            {
                'workspace_name': workspace_name,
                'scheduled_at': scheduled_at,
                'cancel_link': cancel_link,
                'member_count': len(member_recipients),
            },
        )
        if result.get('error'):
            logger.exception(
                'Failed to send workspace deletion scheduled owner email for %s: %s',
                workspace_name,
                result['error'],
            )


def notify_workspace_deleted(
    *,
    workspace_name: str,
    member_emails: list[str],
    deleted_by_name: str,
    deleted_by_email: str,
    exclude_email: str | None = None,
) -> None:
    """Notify workspace members that the workspace was permanently deleted."""
    from common.platform_email import send_platform_email

    app_domain = getattr(settings, 'APP_DOMAIN', 'http://localhost:3000').rstrip('/')
    onboarding_url = f'{app_domain}/onboarding'

    recipients = [
        e.strip()
        for e in member_emails
        if e and e.strip().lower() != (exclude_email or '').strip().lower()
    ]
    if not recipients:
        return

    result = send_platform_email(
        'workspace_deleted',
        recipients,
        {
            'workspace_name': workspace_name,
            'deleted_by_name': deleted_by_name,
            'deleted_by_email': deleted_by_email,
            'onboarding_url': onboarding_url,
        },
    )
    if result.get('error'):
        logger.exception(
            'Failed to send workspace deletion emails for workspace %s: %s',
            workspace_name,
            result['error'],
        )
