"""Celery tasks for Olai lifecycle emails."""

from __future__ import annotations

import datetime as dt
import logging

from celery import shared_task
from django.db.models import Q
from django.utils import timezone

logger = logging.getLogger(__name__)

SWEEP_BATCH = 200
# How far back the sweep looks for missed reminders and unsynced signals.
SWEEP_LOOKBACK = dt.timedelta(days=7)


@shared_task(
    name='apps.olai_lifecycle.tasks.sync_signal_to_hubspot',
    bind=True,
    max_retries=5,
)
def sync_signal_to_hubspot(self, signal_id):
    from apps.olai_lifecycle.models import ProductSignal
    from apps.olai_lifecycle.services.dispatch import sync_milestones
    from apps.olai_lifecycle.services.hubspot_client import HubSpotError

    signal = ProductSignal.objects.select_related('user').filter(pk=signal_id).first()
    if signal is None or signal.hubspot_synced_at:
        return
    try:
        sync_milestones(signal.user)
    except HubSpotError as exc:
        raise self.retry(exc=exc, countdown=60 * (2 ** self.request.retries))


@shared_task(name='apps.olai_lifecycle.tasks.evaluate_welcome')
def evaluate_welcome(user_id):
    from django.contrib.auth import get_user_model

    from apps.olai_lifecycle.services.config import lifecycle_enabled
    from apps.olai_lifecycle.services.dispatch import process_send, queue_welcome_if_eligible

    if not lifecycle_enabled():
        return
    user = get_user_model().objects.filter(pk=user_id).first()
    if user is None:
        return
    send = queue_welcome_if_eligible(user)
    if send is not None:
        process_send(send.pk)


@shared_task(name='apps.olai_lifecycle.tasks.process_lifecycle_emails')
def process_lifecycle_emails():
    """Periodic sweep: queue due reminders, catch missed work, and process due sends."""
    from django.contrib.auth import get_user_model

    from apps.olai_lifecycle.models import LifecycleEmailSend, ProductSignal
    from apps.olai_lifecycle.services.config import lifecycle_enabled, release_cutoff
    from apps.olai_lifecycle.services.dispatch import (
        STALE_DISPATCH,
        process_send,
        queue_send,
        queue_welcome_if_eligible,
        sync_milestones,
    )
    from apps.olai_lifecycle.services.eligibility import REMINDER_DELAY
    from apps.olai_lifecycle.services.hubspot_client import HubSpotError

    cutoff = release_cutoff()
    if not lifecycle_enabled() or cutoff is None:
        return {'skipped': True}

    now = timezone.now()
    since = max(cutoff, now - SWEEP_LOOKBACK)
    User = get_user_model()
    stats = {'reminders_queued': 0, 'welcomes_queued': 0, 'synced': 0, 'processed': 0}

    # 1. Reminders: Olai signups at least 24h old without a reminder record.
    #    Eligibility (incl. "already activated → suppress") is decided at dispatch.
    due_users = (
        User.objects.filter(
            created_at__gte=since,
            created_at__lte=now - REMINDER_DELAY,
            olai_product_signals__signal_type=ProductSignal.SIGNUP_COMPLETED,
        )
        .exclude(olai_lifecycle_emails__email_type=LifecycleEmailSend.INCOMPLETE_SIGNUP)
        .distinct()[:SWEEP_BATCH]
    )
    for user in due_users:
        _, created = queue_send(user, LifecycleEmailSend.INCOMPLETE_SIGNUP)
        stats['reminders_queued'] += int(created)

    # 2. Welcome safety net for evaluate_welcome tasks lost to a broker outage.
    entered = (
        User.objects.filter(
            created_at__gte=cutoff,
            olai_product_signals__signal_type=ProductSignal.FIRST_PRODUCT_ENTRY,
            olai_product_signals__created_at__gte=now - SWEEP_LOOKBACK,
        )
        .exclude(olai_lifecycle_emails__email_type=LifecycleEmailSend.WELCOME)
        .distinct()[:SWEEP_BATCH]
    )
    for user in entered:
        stats['welcomes_queued'] += int(queue_welcome_if_eligible(user) is not None)

    # 3. Milestones that never reached HubSpot.
    unsynced_user_ids = (
        ProductSignal.objects.filter(
            hubspot_synced_at__isnull=True,
            created_at__gte=now - SWEEP_LOOKBACK,
            user__created_at__gte=cutoff,
        )
        .values_list('user_id', flat=True)
        .distinct()[:SWEEP_BATCH]
    )
    for user in User.objects.filter(pk__in=list(unsynced_user_ids)):
        try:
            stats['synced'] += int(sync_milestones(user))
        except HubSpotError:
            logger.warning('olai lifecycle: milestone sync failed user=%s', user.pk)

    # 4. Due sends, including unknown outcomes to reconcile and stale claims.
    due_sends = (
        LifecycleEmailSend.objects.filter(
            Q(
                status__in=[LifecycleEmailSend.PENDING, LifecycleEmailSend.UNKNOWN],
                next_attempt_at__isnull=True,
            )
            | Q(
                status__in=[LifecycleEmailSend.PENDING, LifecycleEmailSend.UNKNOWN],
                next_attempt_at__lte=now,
            )
            | Q(
                status=LifecycleEmailSend.DISPATCHING,
                dispatched_at__lte=now - STALE_DISPATCH,
            )
        )
        .order_by('created_at')
        .values_list('pk', flat=True)[:SWEEP_BATCH]
    )
    for send_id in list(due_sends):
        try:
            process_send(send_id, now=now)
            stats['processed'] += 1
        except Exception:
            logger.exception('olai lifecycle: process_send failed send=%s', send_id)

    return stats
