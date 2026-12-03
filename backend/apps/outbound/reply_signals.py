"""Queue the reply agent for every newly detected campaign reply."""

from __future__ import annotations

from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.email_campaigns.models import EmailReply

# Imported so the Celery worker registers the tasks (not named tasks.py, so
# autodiscovery would skip it).
from apps.outbound import reply_tasks  # noqa: F401


@receiver(post_save, sender=EmailReply, dispatch_uid="outbound_triage_new_reply")
def queue_reply_triage(sender, instance: EmailReply, created: bool, **kwargs):
    if not created or kwargs.get("raw"):
        return
    reply_id = str(instance.id)
    transaction.on_commit(lambda: reply_tasks.triage_reply.delay(reply_id))
