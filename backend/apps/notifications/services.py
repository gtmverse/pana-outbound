"""
Core notification creation service with dedup, WebSocket push, mobile push, and email delivery.
"""
import logging

from django.db import IntegrityError
from django.utils import timezone

from apps.notifications.email_delivery import (
    get_channel_preferences,
    queue_custom_notification_email,
    queue_notification_email,
    queue_notification_email_direct,
)
from apps.notifications.models import Notification

logger = logging.getLogger(__name__)


def _is_channel_layer_connection_error(exc: BaseException) -> bool:
    """True when Redis/channel layer is unreachable (dev without Redis)."""
    name = type(exc).__name__
    if name in {'ConnectionError', 'TimeoutError', 'OSError'}:
        return True
    try:
        import redis

        if isinstance(exc, (redis.exceptions.ConnectionError, redis.exceptions.TimeoutError)):
            return True
    except ImportError:
        pass
    message = str(exc).lower()
    return 'connect' in message and ('6379' in message or 'redis' in message)


def _queue_slack(*, workspace, category, title, description, target_url, actor=None, slack_blocks_data=None):

    try:
        from apps.notifications.tasks import send_slack_notification_task
        payload = {
            'workspace_id': str(workspace.id),
            'category': category,
            'title': title,
            'description': description,
            'target_url': target_url,
        }
        if actor:
            payload['actor_name'] = actor.name or actor.email
        if slack_blocks_data:
            payload['slack_blocks_data'] = slack_blocks_data
        send_slack_notification_task.delay(payload)
    except Exception:
        logger.exception('Failed to queue Slack notification for workspace %s', workspace.id)


CHANNEL_POST_DEDUP_TTL_SECONDS = 24 * 60 * 60


def _claim_channel_post(channel: str, key: str) -> bool:
    """
    True the first time a shared-channel post (Slack/Teams) is claimed for key.

    A retried notification event re-runs its handler; without this the same
    card is posted to the channel again. No key means no dedup.
    """
    if not key:
        return True
    try:
        from django.core.cache import cache
        added = cache.add(
            f'notif-channel-post:{channel}:{key}', '1',
            timeout=CHANNEL_POST_DEDUP_TTL_SECONDS,
        )
        # django_redis with IGNORE_EXCEPTIONS returns None when Redis is down:
        # post rather than drop the message.
        return added is not False
    except Exception:
        logger.exception('Channel post dedup check failed for %s:%s', channel, key)
        return True


def _trigger_slack(*, workspace, category, title, description, target_url, actor=None, slack_blocks_data=None):
    try:
        from apps.integrations.services.credential_resolver import resolve_slack_auth
        if resolve_slack_auth(workspace.id):
            _queue_slack(
                workspace=workspace,
                category=category,
                title=title,
                description=description,
                target_url=target_url,
                actor=actor,
                slack_blocks_data=slack_blocks_data,
            )
    except Exception:
        logger.exception(
            'Failed to check/queue Slack notification for workspace %s', workspace.id
        )


def _queue_teams(*, workspace, category, title, description, target_url, actor=None, teams_card_data=None):
    try:
        from apps.notifications.tasks import send_teams_notification_task
        payload = {
            'workspace_id': str(workspace.id),
            'category': category,
            'title': title,
            'description': description,
            'target_url': target_url,
        }
        if actor:
            payload['actor_name'] = actor.name or actor.email
        if teams_card_data:
            payload['teams_card_data'] = teams_card_data
        send_teams_notification_task.delay(payload)
    except Exception:
        logger.exception('Failed to queue Teams notification for workspace %s', workspace.id)


def _trigger_teams(*, workspace, category, title, description, target_url, actor=None, teams_card_data=None):
    try:
        from apps.integrations.services.credential_resolver import resolve_teams_auth
        if resolve_teams_auth(workspace.id):
            _queue_teams(
                workspace=workspace,
                category=category,
                title=title,
                description=description,
                target_url=target_url,
                actor=actor,
                teams_card_data=teams_card_data,
            )
    except Exception:
        logger.exception(
            'Failed to check/queue Teams notification for workspace %s', workspace.id
        )


def _push_ws(notification: Notification):
    try:
        from channels.layers import get_channel_layer
        from asgiref.sync import async_to_sync

        channel_layer = get_channel_layer()
        if channel_layer is None:
            return

        group_name = f'notifications_{notification.recipient_id}'
        payload = {
            'type': 'send_notification',
            'data': {
                'id': str(notification.id),
                'category': notification.category,
                'verb': notification.verb,
                'title': notification.title,
                'description': notification.description,
                'target_type': notification.target_type,
                'target_id': str(notification.target_id) if notification.target_id else None,
                'target_url': notification.target_url,
                'actor': None,
                'is_read': notification.is_read,
                'group_key': notification.group_key,
                'group_count': notification.group_count,
                'created_at': notification.created_at.isoformat() if notification.created_at else None,
            },
        }

        if notification.actor:
            payload['data']['actor'] = {
                'id': str(notification.actor.id),
                'name': notification.actor.name or notification.actor.email,
                'email': notification.actor.email,
            }

        async_to_sync(channel_layer.group_send)(group_name, payload)
    except Exception as exc:
        if _is_channel_layer_connection_error(exc):
            logger.debug(
                'WebSocket push skipped (channel layer unavailable) for notification %s',
                notification.id,
            )
            return
        logger.exception('Failed to push notification %s via WebSocket', notification.id)


def _deliver_realtime(notification: Notification, *, push_title: str = '', push_body: str = ''):
    """WebSocket for the open web app, FCM for registered phones."""
    _push_ws(notification)
    from apps.notifications.push import push_notification
    push_notification(notification, title=push_title, body=push_body)


EMAIL_MODE_PREFERENCE = 'preference'
EMAIL_MODE_ALWAYS = 'always'
EMAIL_MODE_NEVER = 'never'


def _queue_email(
    *,
    notification,
    email_message,
    recipient,
    workspace,
    actor,
    category,
    title,
    description,
    target_type,
    target_id,
    target_url,
):
    """Queue the notification's email: a custom template when given, else the generic alert."""
    if email_message:
        queue_custom_notification_email(
            recipient_id=str(recipient.id),
            workspace_id=str(workspace.id),
            template_id=email_message['template_id'],
            subject=email_message.get('subject') or title,
            props=email_message.get('props') or {},
        )
        return
    if notification is not None:
        queue_notification_email(notification)
        return
    _queue_email_only(
        recipient=recipient,
        workspace=workspace,
        actor=actor,
        category=category,
        title=title,
        description=description,
        target_type=target_type,
        target_id=target_id,
        target_url=target_url,
    )


def _queue_email_only(
    *,
    recipient,
    workspace,
    actor,
    category,
    title,
    description,
    target_type,
    target_id,
    target_url,
):
    queue_notification_email_direct(
        recipient_id=str(recipient.id),
        workspace_id=str(workspace.id),
        actor_id=str(actor.id) if actor else None,
        category=category,
        title=title,
        description=description,
        target_type=target_type,
        target_id=str(target_id) if target_id else None,
        target_url=target_url,
    )


def create_notification(
    *,
    workspace,
    recipient,
    actor=None,
    category: str,
    verb: str,
    title: str,
    description: str = '',
    target_type: str = '',
    target_id=None,
    target_url: str = '',
    idempotency_key: str = '',
    group_key: str = '',
    expires_at=None,
    source_event=None,
    skip_slack=False,
    slack_blocks_data=None,
    skip_teams=False,
    teams_card_data=None,
    channel_title: str = '',
    notify_actor: bool = False,
    push_title: str = '',
    push_body: str = '',
    email_mode: str = EMAIL_MODE_PREFERENCE,
    email_message: dict | None = None,
):
    """
    Create a notification with dedup logic and optional email delivery.
    In-app and email channels are independent (see NotificationPreference).
    channel_title overrides title for Slack/Teams, which post into a shared
    channel and so cannot address the recipient as "you".

    notify_actor: also notify when the recipient is the actor (e.g. "you
    scheduled a follow-up"); otherwise people are not told about their own
    actions.
    push_title / push_body: phone push copy, when it differs from in-app.
    email_mode: "preference" follows the recipient's email setting for the
    category; "always" sends regardless; "never" sends no email.
    email_message: {"template_id", "subject", "props"} to send a dedicated
    email template instead of the generic notification alert.

    Returns the Notification instance (new or updated), or None if skipped.
    """
    if not recipient or not workspace:
        return None

    if actor and actor == recipient and not notify_actor:
        return None

    in_app_enabled, email_enabled = get_channel_preferences(recipient, workspace, category)
    if email_mode == EMAIL_MODE_ALWAYS:
        email_enabled = True
    elif email_mode == EMAIL_MODE_NEVER:
        email_enabled = False
    if not in_app_enabled and not email_enabled:
        logger.debug(
            'Notification skipped: user %s disabled both channels for %s',
            recipient.id,
            category,
        )
        return None

    created_new = False
    notification = None

    if in_app_enabled:
        # Honor per-event idempotency before group merge (avoids double-count).
        if idempotency_key:
            existing_idem = Notification.objects.filter(
                recipient=recipient,
                idempotency_key=idempotency_key,
            ).first()
            if existing_idem:
                logger.debug(
                    'Duplicate notification skipped: idempotency_key=%s',
                    idempotency_key,
                )
                return existing_idem

        if group_key:
            existing_group = Notification.objects.filter(
                recipient=recipient,
                group_key=group_key,
                is_archived=False,
            ).order_by('-created_at').first()

            if existing_group:
                existing_group.group_count += 1
                existing_group.title = title
                existing_group.description = description
                existing_group.is_read = False
                existing_group.read_at = None
                existing_group.updated_at = timezone.now()
                if actor:
                    existing_group.actor = actor
                if target_url:
                    existing_group.target_url = target_url
                if target_id:
                    existing_group.target_id = target_id
                existing_group.save(update_fields=[
                    'group_count', 'title', 'description', 'is_read',
                    'read_at', 'actor', 'updated_at', 'target_url', 'target_id',
                ])
                _deliver_realtime(existing_group, push_title=push_title, push_body=push_body)
                return existing_group

        try:
            notification = Notification.objects.create(
                workspace=workspace,
                recipient=recipient,
                actor=actor,
                category=category,
                verb=verb,
                title=title,
                description=description,
                target_type=target_type,
                target_id=target_id,
                target_url=target_url,
                idempotency_key=idempotency_key,
                group_key=group_key,
                expires_at=expires_at,
                source_event=source_event,
            )
            created_new = True
            _deliver_realtime(notification, push_title=push_title, push_body=push_body)
        except IntegrityError:
            logger.debug('Duplicate notification skipped: idempotency_key=%s', idempotency_key)
            return None
    elif email_enabled:
        _queue_email(
            notification=None,
            email_message=email_message,
            recipient=recipient,
            workspace=workspace,
            actor=actor,
            category=category,
            title=title,
            description=description,
            target_type=target_type,
            target_id=target_id,
            target_url=target_url,
        )
        return None

    if notification and email_enabled and created_new:
        _queue_email(
            notification=notification,
            email_message=email_message,
            recipient=recipient,
            workspace=workspace,
            actor=actor,
            category=category,
            title=title,
            description=description,
            target_type=target_type,
            target_id=target_id,
            target_url=target_url,
        )

    if not skip_slack:
        _trigger_slack(
            workspace=workspace,
            category=category,
            title=channel_title or title,
            description=description,
            target_url=target_url,
            actor=actor,
            slack_blocks_data=slack_blocks_data,
        )

    if not skip_teams:
        _trigger_teams(
            workspace=workspace,
            category=category,
            title=channel_title or title,
            description=description,
            target_url=target_url,
            actor=actor,
            teams_card_data=teams_card_data,
        )

    return notification


def bulk_create_notifications(
    *,
    workspace,
    recipients,
    actor=None,
    category: str,
    verb: str,
    title: str,
    description: str = '',
    target_type: str = '',
    target_id=None,
    target_url: str = '',
    idempotency_key_template: str = '',
    group_key: str = '',
    expires_at=None,
    source_event=None,
    slack_blocks_data=None,
    teams_card_data=None,
    channel_title: str = '',
):
    """
    Create notifications for multiple recipients.
    idempotency_key_template can contain {recipient_id} for per-user dedup.
    channel_title overrides title for the single Slack/Teams post, which lands
    in a shared channel and so cannot address the recipient as "you".
    """
    results = []
    for recipient in recipients:
        idem_key = idempotency_key_template.replace(
            '{recipient_id}', str(recipient.id)
        ) if idempotency_key_template else ''

        result = create_notification(
            workspace=workspace,
            recipient=recipient,
            actor=actor,
            category=category,
            verb=verb,
            title=title,
            description=description,
            target_type=target_type,
            target_id=target_id,
            target_url=target_url,
            idempotency_key=idem_key,
            group_key=group_key,
            expires_at=expires_at,
            source_event=source_event,
            skip_slack=True,
            skip_teams=True,
        )
        if result:
            results.append(result)

    # One channel post per source event, even when the event is retried.
    channel_key = f'{source_event.id}:{verb}' if source_event is not None else ''

    if _claim_channel_post('slack', channel_key):
        _trigger_slack(
            workspace=workspace,
            category=category,
            title=channel_title or title,
            description=description,
            target_url=target_url,
            actor=actor,
            slack_blocks_data=slack_blocks_data,
        )

    if _claim_channel_post('teams', channel_key):
        _trigger_teams(
            workspace=workspace,
            category=category,
            title=channel_title or title,
            description=description,
            target_url=target_url,
            actor=actor,
            teams_card_data=teams_card_data,
        )

    return results
