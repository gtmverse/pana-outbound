"""
Minimal signal handlers — only for cases where no explicit API view is involved.
Most notification events are emitted directly from views via emit_notification_event().
"""
import logging

from django.db.models.signals import post_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)


@receiver(post_save, sender='workspaces.WorkspaceMembership')
def on_membership_activated(sender, instance, created, **kwargs):
    """
    When a pending invite is accepted (is_active flips to True and user is set),
    emit an admin.member_joined event. This covers flows where the activation
    happens outside a dedicated view (e.g. signup_with_invite).
    """
    if not instance.user_id or not instance.is_active:
        return

    if created:
        return

    try:
        old = sender.objects.get(pk=instance.pk)
    except sender.DoesNotExist:
        return

    was_pending = not old.is_active or old.user_id is None
    is_now_active = instance.is_active and instance.user_id is not None

    if was_pending and is_now_active:
        try:
            from apps.notifications.emitters import emit_notification_event
            emit_notification_event(
                workspace_id=instance.workspace_id,
                event_type='admin.member_joined',
                payload={
                    'user_id': str(instance.user_id),
                },
            )
        except Exception:
            logger.exception('Failed to emit member_joined notification')
