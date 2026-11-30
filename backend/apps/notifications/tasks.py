"""Celery tasks for notification processing, email delivery, and cleanup."""
import logging
from datetime import timedelta

from celery import shared_task
from django.utils import timezone

logger = logging.getLogger(__name__)


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=10,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=120,
)
def process_notification_event(self, event_id: str):
    """Load a NotificationEvent, resolve its handler, and execute."""
    from apps.notifications.models import NotificationEvent
    from apps.notifications.dispatcher import resolve_handler

    try:
        event = NotificationEvent.objects.get(id=event_id)
    except NotificationEvent.DoesNotExist:
        logger.error('NotificationEvent %s not found, skipping.', event_id)
        return

    if event.status == 'completed':
        return

    event.status = 'processing'
    event.save(update_fields=['status'])

    handler = resolve_handler(event.event_type)
    if handler is None:
        event.status = 'failed'
        event.error = f'No handler registered for event_type={event.event_type}'
        event.processed_at = timezone.now()
        event.save(update_fields=['status', 'error', 'processed_at'])
        logger.warning('No handler for event_type=%s', event.event_type)
        return

    try:
        handler(event)
        event.status = 'completed'
        event.processed_at = timezone.now()
        event.save(update_fields=['status', 'processed_at'])
    except Exception as exc:
        event.status = 'failed'
        event.error = str(exc)[:2000]
        event.processed_at = timezone.now()
        event.save(update_fields=['status', 'error', 'processed_at'])
        raise self.retry(exc=exc)


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=60,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def send_notification_email_task(self, notification_id: str):
    """Send a single notification alert email for a persisted notification."""
    from apps.notifications.models import Notification
    from apps.notifications.email_delivery import deliver_notification_email_for_instance

    try:
        notification = Notification.objects.get(pk=notification_id)
    except Notification.DoesNotExist:
        logger.warning('Notification %s not found for email delivery', notification_id)
        return {'skipped': True, 'reason': 'not_found'}

    result = deliver_notification_email_for_instance(notification)
    if result.get('error') and not result.get('skipped'):
        raise self.retry(exc=Exception(result['error']))
    return result


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=60,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def send_notification_email_direct_task(self, payload: dict):
    """Send email when only the email channel is enabled (no in-app row)."""
    from apps.users.models import User
    from apps.workspaces.models import Workspace
    from apps.notifications.email_delivery import deliver_notification_email_direct

    try:
        recipient = User.objects.get(pk=payload['recipient_id'])
        workspace = Workspace.objects.get(pk=payload['workspace_id'])
    except (User.DoesNotExist, Workspace.DoesNotExist, KeyError):
        logger.warning('Invalid direct notification email payload: %s', payload)
        return {'skipped': True, 'reason': 'invalid_payload'}

    actor = None
    actor_id = payload.get('actor_id')
    if actor_id:
        actor = User.objects.filter(pk=actor_id).first()

    target_id = payload.get('target_id')

    result = deliver_notification_email_direct(
        recipient=recipient,
        workspace=workspace,
        category=payload.get('category', ''),
        title=payload.get('title', ''),
        description=payload.get('description', ''),
        target_type=payload.get('target_type', ''),
        target_id=target_id,
        target_url=payload.get('target_url', ''),
        actor=actor,
    )
    if result.get('error') and not result.get('skipped'):
        raise self.retry(exc=Exception(result['error']))
    return result


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=60,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def send_custom_notification_email_task(self, payload: dict):
    """Send a notification through its own email template (lead assignment, follow-ups)."""
    from apps.users.models import User
    from apps.workspaces.models import Workspace
    from apps.notifications.email_delivery import deliver_custom_notification_email

    try:
        recipient = User.objects.get(pk=payload['recipient_id'])
        workspace = Workspace.objects.get(pk=payload['workspace_id'])
        template_id = payload['template_id']
    except (User.DoesNotExist, Workspace.DoesNotExist, KeyError):
        logger.warning('Invalid custom notification email payload: %s', payload)
        return {'skipped': True, 'reason': 'invalid_payload'}

    result = deliver_custom_notification_email(
        recipient=recipient,
        workspace=workspace,
        template_id=template_id,
        subject=payload.get('subject') or '',
        props=payload.get('props') or {},
    )
    if result.get('error') and not result.get('skipped'):
        raise self.retry(exc=Exception(result['error']))
    return result





def _build_notification_blocks(
    *,
    title: str,
    description: str,
    category: str,
    workspace_name: str,
    actor_name: str = '',
    target_url: str = '',
    slack_blocks_data: dict = None,
) -> list:
    """
    Build a Slack Block Kit message for a notification.
    All sections are rendered conditionally — no hardcoded content.
    """
    category_label = category.replace('_', ' ').title() if category else ''

    blocks = []

    # ── Header ──────────────────────────────────────────────────────────────
    blocks.append({
        'type': 'header',
        'text': {
            'type': 'plain_text',
            'text': 'New Notification',
        },
    })

    blocks.append({'type': 'divider'})

    # ── Category ─────────────────────────────────────────────────────────────
    if category_label:
        blocks.append({
            'type': 'section',
            'fields': [
                {
                    'type': 'mrkdwn',
                    'text': f'* Category*\n{category_label}',
                },
            ],
        })

    # ── Title ────────────────────────────────────────────────────────────────
    blocks.append({
        'type': 'section',
        'text': {
            'type': 'mrkdwn',
            'text': f'*{title}*' if title else '_(No title)_',
        },
    })

    # ── Body (Custom Fields or Description) ──────────────────────────────────
    if slack_blocks_data:
        keys = [
            'Name', 'Email', 'LinkedIn', 'Event Name', 'Company Name',
            'Interest Level', 'Source', 'Captured by', 'Notes',
        ]
        text_lines = []
        for key in keys:
            val = slack_blocks_data.get(key)
            if val:
                text_lines.append(f"*{key}:* {val}")
        blocks.append({
            'type': 'section',
            'text': {
                'type': 'mrkdwn',
                'text': "\n".join(text_lines),
            },
        })
    elif description:
        blocks.append({
            'type': 'section',
            'text': {
                'type': 'mrkdwn',
                'text': description,
            },
        })

    blocks.append({'type': 'divider'})

    # ── Metadata fields (actor · workspace · time) ────────────────────────────
    # Only show default metadata if custom fields aren't provided
    if not slack_blocks_data:
        fields = []
        if actor_name:
            fields.append({
                'type': 'mrkdwn',
                'text': f'*By*\n{actor_name}',
            })
        if workspace_name:
            fields.append({
                'type': 'mrkdwn',
                'text': f'*Workspace*\n{workspace_name}',
            })

        from django.utils import timezone as tz
        now_str = tz.now().strftime('%b %d, %Y · %H:%M UTC')
        fields.append({
            'type': 'mrkdwn',
            'text': f'*Time*\n{now_str}',
        })

        if fields:
            blocks.append({
                'type': 'section',
                'fields': fields,
            })

    # ── Button (omitted when no target_url) ──────────────────────────────────
    if target_url:
        blocks.append({
            'type': 'actions',
            'elements': [
                {
                    'type': 'button',
                    'text': {
                        'type': 'plain_text',
                        'text': 'Open in Pana Space',
                        'emoji': True,
                    },
                    'url': target_url,
                    'style': 'primary',
                    'action_id': 'open_notification',
                },
            ],
        })

    return blocks


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=30,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def send_slack_notification_task(self, payload: dict):
    """
    Send a Slack message for a notification.
    payload keys: workspace_id, title, description, category, target_url.
    Reads the default_channel from Connection.config.
    Skips silently if Slack is not connected or no channel is configured.
    """
    from apps.workspaces.models import Workspace
    from apps.integrations.services.credential_resolver import resolve_slack_auth
    from apps.integrations.services import slack_service

    workspace_id = payload.get('workspace_id')
    if not workspace_id:
        logger.warning('send_slack_notification_task: missing workspace_id, skipping')
        return {'skipped': True, 'reason': 'missing_workspace_id'}

    try:
        workspace = Workspace.objects.get(pk=workspace_id)
    except Workspace.DoesNotExist:
        logger.warning('send_slack_notification_task: workspace %s not found', workspace_id)
        return {'skipped': True, 'reason': 'workspace_not_found'}

    auth = resolve_slack_auth(workspace_id)
    if not auth:
        logger.debug('send_slack_notification_task: Slack not connected for workspace %s', workspace_id)
        return {'skipped': True, 'reason': 'slack_not_connected'}

    # Read default_channel from Connection.config; skip if not set
    channel = (auth._connection.config or {}).get('default_channel', '').strip()
    if not channel:
        logger.warning(
            'send_slack_notification_task: no default_channel configured for workspace %s; '
            'skipping. Set Connection.config["default_channel"] to enable Slack notifications.',
            workspace_id,
        )
        return {'skipped': True, 'reason': 'no_default_channel'}

    title = payload.get('title', '')
    description = payload.get('description', '')
    category = payload.get('category', '')
    target_url = payload.get('target_url', '')
    if target_url and target_url.startswith('/'):
        from django.conf import settings
        app_domain = getattr(settings, 'APP_DOMAIN', 'http://localhost:3000').rstrip('/')
        target_url = f"{app_domain}{target_url}"
    actor_name = payload.get('actor_name', '')

    blocks = _build_notification_blocks(
        title=title,
        description=description,
        category=category,
        workspace_name=workspace.name,
        actor_name=actor_name,
        target_url=target_url,
        slack_blocks_data=payload.get('slack_blocks_data'),
    )

    # Plain-text fallback (shown in notifications without block support, e.g. mobile push)
    fallback_lines = [f'[{category.replace("_", " ").title()}] {title}'] if title else []
    if description:
        fallback_lines.append(description)
    if target_url:
        fallback_lines.append(target_url)
    fallback_text = ' — '.join(fallback_lines) or title or 'New notification'

    access_token = auth.access_token
    data, err = slack_service.send_message(access_token, channel, fallback_text, blocks=blocks)
    if err:
        logger.warning(
            'send_slack_notification_task: Slack send failed for workspace %s channel %s: %s',
            workspace_id, channel, err,
        )
        raise self.retry(exc=Exception(err))

    logger.info(
        'send_slack_notification_task: sent to channel %s ts=%s',
        channel, (data or {}).get('ts'),
    )
    return {'ok': True, 'channel': channel, 'ts': (data or {}).get('ts')}



def _build_teams_adaptive_card(
    *,
    title: str,
    description: str,
    category: str,
    workspace_name: str,
    actor_name: str = '',
    target_url: str = '',
    teams_card_data: dict = None,
) -> dict:
    """
    Build a Microsoft Teams Adaptive Card for a notification.
    All sections are rendered conditionally — no hardcoded content.
    """
    category_label = category.replace('_', ' ').title() if category else ''

    body = []

    # ── Header ──────────────────────────────────────────────────────────────
    body.append({
        "type": "TextBlock",
        "text": "**New Notification**",
        "size": "Medium",
        "weight": "Bolder"
    })
    
    # ── Category ─────────────────────────────────────────────────────────────
    if category_label:
        body.append({
            "type": "TextBlock",
            "text": f" **Category:** {category_label}",
            "spacing": "Small"
        })
        
    # ── Title ────────────────────────────────────────────────────────────────
    body.append({
        "type": "TextBlock",
        "text": f"**{title}**" if title else "_(No title)_",
        "wrap": True,
        "spacing": "Medium"
    })

    # ── Body (Custom Fields or Description) ──────────────────────────────────
    if teams_card_data:
        keys = [
            'Name', 'Email', 'LinkedIn', 'Event Name', 'Company Name',
            'Interest Level', 'Source', 'Captured by', 'Notes',
        ]
        facts = []
        for key in keys:
            val = teams_card_data.get(key)
            if val:
                facts.append({"title": f"{key}:", "value": str(val)})
        
        if facts:
            body.append({
                "type": "FactSet",
                "facts": facts,
                "spacing": "Medium"
            })
    elif description:
        body.append({
            "type": "TextBlock",
            "text": description,
            "wrap": True,
            "spacing": "Medium"
        })

    # ── Metadata fields (actor · workspace · time) ────────────────────────────
    if not teams_card_data:
        facts = []
        if actor_name:
            facts.append({"title": "By", "value": actor_name})
        if workspace_name:
            facts.append({"title": "Workspace", "value": workspace_name})
            
        from django.utils import timezone as tz
        now_str = tz.now().strftime('%b %d, %Y · %H:%M UTC')
        facts.append({"title": "Time", "value": now_str})
        
        if facts:
            body.append({
                "type": "FactSet",
                "facts": facts,
                "spacing": "Medium"
            })

    card = {
        "type": "AdaptiveCard",
        "version": "1.4",
        "body": body,
        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json"
    }
    
    # ── Button (omitted when no target_url) ──────────────────────────────────
    if target_url:
        card["actions"] = [
            {
                "type": "Action.OpenUrl",
                "title": "Open in Pana Space",
                "url": target_url
            }
        ]

    return card


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=30,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def send_teams_notification_task(self, payload: dict):
    """
    Send a Microsoft Teams message for a notification.
    payload keys: workspace_id, title, description, category, target_url.
    Reads the default_team_id and default_channel_id from Connection.config.
    Skips silently if Teams is not connected or no channel is configured.
    """
    from apps.workspaces.models import Workspace
    from apps.integrations.services.credential_resolver import resolve_teams_auth
    from apps.integrations.services import teams_service

    workspace_id = payload.get('workspace_id')
    if not workspace_id:
        logger.warning('send_teams_notification_task: missing workspace_id, skipping')
        return {'skipped': True, 'reason': 'missing_workspace_id'}

    try:
        workspace = Workspace.objects.get(pk=workspace_id)
    except Workspace.DoesNotExist:
        logger.warning('send_teams_notification_task: workspace %s not found', workspace_id)
        return {'skipped': True, 'reason': 'workspace_not_found'}

    auth = resolve_teams_auth(workspace_id)
    if not auth:
        logger.debug('send_teams_notification_task: Teams not connected for workspace %s', workspace_id)
        return {'skipped': True, 'reason': 'teams_not_connected'}

    # Read default_team_id and default_channel_id from Connection.config; skip if either not set
    config = auth._connection.config or {}
    team_id = config.get('default_team_id', '').strip()
    channel_id = config.get('default_channel_id', '').strip()
    if not team_id or not channel_id:
        logger.warning(
            'send_teams_notification_task: no default_team_id or default_channel_id configured for workspace %s; '
            'skipping. Set Connection.config["default_team_id"] and "default_channel_id" to enable Teams notifications.',
            workspace_id,
        )
        return {'skipped': True, 'reason': 'no_default_channel'}

    title = payload.get('title', '')
    description = payload.get('description', '')
    category = payload.get('category', '')
    target_url = payload.get('target_url', '')
    if target_url and target_url.startswith('/'):
        from django.conf import settings
        app_domain = getattr(settings, 'APP_DOMAIN', 'http://localhost:3000').rstrip('/')
        target_url = f"{app_domain}{target_url}"
    actor_name = payload.get('actor_name', '')

    adaptive_card = _build_teams_adaptive_card(
        title=title,
        description=description,
        category=category,
        workspace_name=workspace.name,
        actor_name=actor_name,
        target_url=target_url,
        teams_card_data=payload.get('teams_card_data'),
    )

    data, err = teams_service.send_message(workspace_id, team_id, channel_id, adaptive_card)
    if err:
        logger.warning(
            'send_teams_notification_task: Teams send failed for workspace %s channel %s: %s',
            workspace_id, channel_id, err,
        )
        raise self.retry(exc=Exception(err))

    logger.info(
        'send_teams_notification_task: sent to channel %s',
        channel_id,
    )
    return {'ok': True, 'team_id': team_id, 'channel_id': channel_id}


@shared_task(name='apps.notifications.tasks.send_daily_digest_emails')
def send_daily_digest_emails():
    """
    Morning digest: overdue + due-today tasks for users who opted in.
    Runs via Celery Beat (see CELERY_BEAT_SCHEDULE).
    """
    from apps.notifications.models import NotificationUserSettings
    from apps.notifications.email_delivery import deliver_daily_digest_email
    from apps.tasks.models import Task

    now = timezone.now()
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    today_end = today_start + timedelta(days=1)

    open_statuses = ['OPEN', 'IN_PROGRESS']
    sent = 0
    skipped = 0

    settings_qs = NotificationUserSettings.objects.filter(
        daily_digest_enabled=True,
    ).select_related('user', 'workspace')

    for user_settings in settings_qs.iterator():
        user = user_settings.user
        workspace = user_settings.workspace
        if not getattr(user, 'email', None):
            skipped += 1
            continue

        base_qs = Task.objects.filter(
            workspace=workspace,
            assignee=user,
            status__in=open_statuses,
        ).order_by('due_date', '-priority')

        overdue = base_qs.filter(due_date__lt=today_start)
        due_today = base_qs.filter(due_date__gte=today_start, due_date__lt=today_end)

        if not overdue.exists() and not due_today.exists():
            skipped += 1
            continue

        result = deliver_daily_digest_email(
            user=user,
            workspace=workspace,
            overdue_tasks=overdue,
            due_today_tasks=due_today,
        )
        if result.get('skipped'):
            skipped += 1
        elif result.get('error'):
            logger.error(
                'Daily digest failed for user=%s workspace=%s: %s',
                user.id,
                workspace.id,
                result['error'],
            )
        else:
            sent += 1

    logger.info('Daily digest complete: sent=%s skipped=%s', sent, skipped)
    return {'sent': sent, 'skipped': skipped}


@shared_task
def cleanup_expired_notifications():
    """Periodic cleanup of expired and old archived notifications."""
    from apps.notifications.models import Notification, NotificationEvent

    now = timezone.now()

    expired = Notification.objects.filter(expires_at__lt=now).delete()
    logger.info('Deleted %d expired notifications.', expired[0])

    old_archived = Notification.objects.filter(
        is_archived=True,
        archived_at__lt=now - timedelta(days=90),
    ).delete()
    logger.info('Deleted %d old archived notifications.', old_archived[0])

    old_events = NotificationEvent.objects.filter(
        status='completed',
        processed_at__lt=now - timedelta(days=30),
    ).delete()
    logger.info('Deleted %d old completed notification events.', old_events[0])
