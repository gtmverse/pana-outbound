"""Send notification emails via platform React Email templates + Resend."""
from __future__ import annotations

import logging
from typing import Any, Dict

from django.conf import settings

from apps.notifications.models import Notification, NotificationPreference
from apps.notifications.notification_url import (
    build_notification_action_url,
    build_notification_settings_url,
)

logger = logging.getLogger(__name__)

CATEGORY_LABELS = {
    'task': 'Tasks',
    'lead': 'Leads',
    'demo_booking': 'Demo bookings',
    'event': 'Events',
    'expense': 'Expenses',
    'admin': 'Admin & workspace',
}


def get_channel_preferences(recipient, workspace, category: str) -> tuple[bool, bool]:
    """
    Return (in_app_enabled, email_enabled).
    Missing preference row: in-app on, email off (matches model defaults).
    """
    pref = NotificationPreference.objects.filter(
        user=recipient,
        workspace=workspace,
        category=category,
    ).first()
    if pref is None:
        return True, False
    return pref.in_app_enabled, pref.email_enabled


def _actor_display_name(actor) -> str:
    if not actor:
        return ''
    return (getattr(actor, 'name', None) or getattr(actor, 'email', None) or '').strip()


def _email_props(
    *,
    recipient,
    workspace,
    category: str,
    title: str,
    description: str = '',
    target_type: str = '',
    target_id=None,
    target_url: str = '',
    actor=None,
    group_count: int = 1,
) -> Dict[str, Any]:
    action_url = build_notification_action_url(
        workspace_id=workspace.id,
        category=category,
        target_type=target_type,
        target_id=target_id,
        target_url=target_url,
        workspace=workspace,
    )
    return {
        'recipient_name': (getattr(recipient, 'name', None) or recipient.email or 'there').split()[0],
        'workspace_name': workspace.name,
        'category_label': CATEGORY_LABELS.get(category, category.replace('_', ' ').title()),
        'title': title,
        'description': description or '',
        'actor_name': _actor_display_name(actor),
        'action_url': action_url,
        'settings_url': build_notification_settings_url(workspace.id, workspace=workspace),
        'group_count': group_count,
    }


def deliver_notification_email_for_instance(notification: Notification) -> Dict[str, Any]:
    """Send email for an existing Notification row if the recipient opted in."""
    notification = Notification.objects.select_related(
        'recipient', 'workspace', 'actor',
    ).get(pk=notification.pk)

    _, email_enabled = get_channel_preferences(
        notification.recipient,
        notification.workspace,
        notification.category,
    )
    if not email_enabled:
        return {'skipped': True, 'reason': 'email_disabled'}

    recipient_email = getattr(notification.recipient, 'email', None)
    if not recipient_email:
        return {'skipped': True, 'reason': 'no_recipient_email'}

    return _send_notification_email(
        to_email=recipient_email,
        props=_email_props(
            recipient=notification.recipient,
            workspace=notification.workspace,
            category=notification.category,
            title=notification.title,
            description=notification.description,
            target_type=notification.target_type,
            target_id=notification.target_id,
            target_url=notification.target_url,
            actor=notification.actor,
            group_count=notification.group_count,
        ),
    )


def deliver_notification_email_direct(
    *,
    recipient,
    workspace,
    category: str,
    title: str,
    description: str = '',
    target_type: str = '',
    target_id=None,
    target_url: str = '',
    actor=None,
) -> Dict[str, Any]:
    """Send email when in-app notification is disabled but email is enabled."""
    _, email_enabled = get_channel_preferences(recipient, workspace, category)
    if not email_enabled:
        return {'skipped': True, 'reason': 'email_disabled'}

    recipient_email = getattr(recipient, 'email', None)
    if not recipient_email:
        return {'skipped': True, 'reason': 'no_recipient_email'}

    return _send_notification_email(
        to_email=recipient_email,
        props=_email_props(
            recipient=recipient,
            workspace=workspace,
            category=category,
            title=title,
            description=description,
            target_type=target_type,
            target_id=target_id,
            target_url=target_url,
            actor=actor,
        ),
    )


def deliver_daily_digest_email(*, user, workspace, overdue_tasks, due_today_tasks) -> Dict[str, Any]:
    recipient_email = getattr(user, 'email', None)
    if not recipient_email:
        return {'skipped': True, 'reason': 'no_recipient_email'}

    base = (getattr(settings, 'APP_DOMAIN', None) or 'http://localhost:3000').rstrip('/')
    ws = str(workspace.id)

    def _task_rows(qs):
        rows = []
        for task in qs[:25]:
            rows.append({
                'title': task.title,
                'status': task.status.replace('_', ' ').title(),
                'due_label': task.due_date.strftime('%b %d, %Y') if task.due_date else 'No due date',
                'url': f'{base}/events/{ws}/dashboard',
            })
        return rows

    overdue = _task_rows(overdue_tasks)
    due_today = _task_rows(due_today_tasks)
    if not overdue and not due_today:
        return {'skipped': True, 'reason': 'no_tasks'}

    from common.platform_email import send_platform_email

    return send_platform_email(
        template_id='notification_daily_digest',
        to=recipient_email,
        props={
            'recipient_name': (getattr(user, 'name', None) or user.email or 'there').split()[0],
            'workspace_name': workspace.name,
            'overdue_tasks': overdue,
            'due_today_tasks': due_today,
            'dashboard_url': f'{base}/events/{ws}/dashboard',
            'settings_url': build_notification_settings_url(workspace.id),
        },
    )


def _send_notification_email(*, to_email: str, props: Dict[str, Any]) -> Dict[str, Any]:
    if not getattr(settings, 'RESEND_API_KEY', None):
        logger.warning('RESEND_API_KEY not configured; skipping notification email to %s', to_email)
        return {'skipped': True, 'reason': 'resend_not_configured'}

    from common.platform_email import send_platform_email

    return send_platform_email(
        template_id='notification_alert',
        to=to_email,
        props=props,
    )


def deliver_custom_notification_email(
    *,
    recipient,
    workspace,
    template_id: str,
    subject: str,
    props: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """
    Send a notification through its own email template (not the generic alert).

    The caller already decided this email should go out (see email_mode in
    create_notification), so preferences are not checked again here. A user
    without an email address is skipped, not retried.
    """
    recipient_email = (getattr(recipient, 'email', None) or '').strip()
    if not recipient_email:
        logger.info(
            'Notification email %s skipped: user %s has no email address',
            template_id,
            getattr(recipient, 'id', None),
        )
        return {'skipped': True, 'reason': 'no_recipient_email'}
    if not getattr(settings, 'RESEND_API_KEY', None):
        logger.warning('RESEND_API_KEY not configured; skipping notification email to %s', recipient_email)
        return {'skipped': True, 'reason': 'resend_not_configured'}

    full_props = {
        'recipient_name': (getattr(recipient, 'name', None) or recipient_email or 'there').split()[0],
        'workspace_name': workspace.name,
        'settings_url': build_notification_settings_url(workspace.id, workspace=workspace),
        **(props or {}),
    }

    from common.platform_email import send_platform_email

    return send_platform_email(
        template_id=template_id,
        to=recipient_email,
        props=full_props,
        subject=subject or None,
    )


def queue_custom_notification_email(**kwargs) -> None:
    """Enqueue async delivery of a dedicated notification email template."""
    try:
        from apps.notifications.tasks import send_custom_notification_email_task
        send_custom_notification_email_task.delay(kwargs)
    except Exception:
        logger.exception('Failed to queue notification email %s', kwargs.get('template_id'))


def queue_notification_email(notification: Notification) -> None:
    """Enqueue async email delivery for a persisted notification."""
    try:
        from apps.notifications.tasks import send_notification_email_task
        send_notification_email_task.delay(str(notification.id))
    except Exception:
        logger.exception('Failed to queue notification email for %s', notification.id)


def queue_notification_email_direct(**kwargs) -> None:
    """Enqueue async email when no in-app notification row exists."""
    try:
        from apps.notifications.tasks import send_notification_email_direct_task
        send_notification_email_direct_task.delay(kwargs)
    except Exception:
        logger.exception('Failed to queue direct notification email')
