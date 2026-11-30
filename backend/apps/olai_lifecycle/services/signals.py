"""Record Olai product milestones. Never raises into the calling request or webhook."""

from __future__ import annotations

import logging

from django.db import transaction
from django.utils import timezone

from apps.olai_lifecycle.models import ProductSignal
from apps.olai_lifecycle.services.eligibility import access_state, is_olai_segment

logger = logging.getLogger(__name__)

# Milestones after which the welcome email may become due.
WELCOME_TRIGGERS = frozenset(
    {
        ProductSignal.ONBOARDING_COMPLETED,
        ProductSignal.PAYMENT_CONFIRMED,
        ProductSignal.TRIAL_STARTED,
        ProductSignal.FIRST_PRODUCT_ENTRY,
    }
)


def record_signal(user, signal_type, *, source='', metadata=None, occurred_at=None):
    """Store the milestone once per user. Returns the signal, or None if skipped."""
    if user is None or not is_olai_segment(user):
        return None
    try:
        with transaction.atomic():
            signal, created = ProductSignal.objects.get_or_create(
                user=user,
                signal_type=signal_type,
                defaults={
                    'email': user.email,
                    'occurred_at': occurred_at or timezone.now(),
                    'source': source[:40],
                    'metadata': metadata or {},
                },
            )
    except Exception:
        logger.exception('olai lifecycle: failed to record %s for user=%s', signal_type, user.pk)
        return None
    if created:
        transaction.on_commit(lambda: _enqueue_followups(signal.pk, user.pk, signal_type))
    return signal


def _enqueue_followups(signal_id, user_id, signal_type):
    # A broker outage must not surface to the user; the periodic sweep in
    # tasks.process_lifecycle_emails picks up anything missed here.
    try:
        from apps.olai_lifecycle import tasks

        tasks.sync_signal_to_hubspot.delay(str(signal_id))
        if signal_type in WELCOME_TRIGGERS:
            tasks.evaluate_welcome.delay(str(user_id))
    except Exception:
        logger.exception('olai lifecycle: enqueue failed for signal=%s', signal_id)


def record_billing_signals(workspace, *, source: str) -> None:
    """After a provider-driven subscription sync, record payment or trial milestones."""
    try:
        from apps.billing.services.subscription_access import workspace_plan_segment
        from apps.users.services.plan_segment import PLAN_SEGMENT_INDIVIDUAL

        owner = getattr(workspace, 'owner', None)
        if owner is None or workspace_plan_segment(workspace) != PLAN_SEGMENT_INDIVIDUAL:
            return
        state = access_state(workspace)
        status = (workspace.subscription_status or '').strip().lower()
        meta = {'workspace_id': str(workspace.pk), 'subscription_status': status}
        # A trial is access, not payment. Only a provider-confirmed active
        # subscription counts as payment confirmed.
        if status == 'active':
            record_signal(owner, ProductSignal.PAYMENT_CONFIRMED, source=source, metadata=meta)
        elif state.trial:
            record_signal(owner, ProductSignal.TRIAL_STARTED, source=source, metadata=meta)
    except Exception:
        logger.exception('olai lifecycle: billing signal failed workspace=%s', getattr(workspace, 'pk', None))
