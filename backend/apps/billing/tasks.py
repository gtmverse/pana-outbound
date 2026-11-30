"""Celery tasks for billing / plan credit grants."""

from __future__ import annotations

import logging

from celery import shared_task
from django.db.models import Q

logger = logging.getLogger(__name__)

_ACTIVE_STATUSES = (
    'active',
    'trialing',
    'in_trial',
    'past_due',
    'paused',
    'non_renewing',
    'future',
)


@shared_task(name='apps.billing.tasks.ensure_all_plan_credit_grants')
def ensure_all_plan_credit_grants():
    """
    Daily sweep: grant (or top up) plan AI credits for workspaces in an
    active billing state or with an enabled plan override.
    """
    from apps.workspaces.models import Workspace
    from apps.billing.services.credits.grants import ensure_period_credit_grant

    from datetime import timedelta

    from django.utils import timezone

    # Recent signups too, so the Olai Free one-time credits (first 30 days)
    # are granted and then expired on time.
    recent_signup_cutoff = timezone.now() - timedelta(days=40)
    qs = (
        Workspace.objects.filter(
            Q(subscription_status__in=_ACTIVE_STATUSES)
            | Q(plan_override__enabled=True)
            | Q(created_at__gte=recent_signup_cutoff)
        )
        .distinct()
        .iterator()
    )
    granted = 0
    scanned = 0
    for workspace in qs:
        scanned += 1
        try:
            entry = ensure_period_credit_grant(workspace)
            if entry:
                granted += 1
        except Exception:
            logger.exception(
                'ensure_period_credit_grant failed workspace=%s', workspace.pk
            )
    logger.info(
        'ensure_all_plan_credit_grants scanned=%s granted=%s', scanned, granted
    )
    return {'scanned': scanned, 'granted': granted}
