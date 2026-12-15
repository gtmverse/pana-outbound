"""Monthly / period AI credit grants from plan entitlements."""

from __future__ import annotations

from datetime import timezone as dt_timezone
import logging
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone

from apps.billing.entitlements.resolver import get_workspace_entitlements
from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.ledger import POOL_PLAN, record_usage

logger = logging.getLogger(__name__)

PLAN_GRANT_SOURCE = 'plan_grant'
PLAN_EXPIRE_SOURCE = 'plan_expire'


WELCOME_GRANT_SOURCE = 'welcome_grant'


def welcome_credits() -> int:
    from django.conf import settings

    return max(0, int(getattr(settings, 'WELCOME_CREDITS', 150) or 0))


def grant_welcome_credits(workspace) -> CreditLedgerEntry | None:
    """One-time starting credits for a new workspace (purchased pool, no expiry)."""
    amount = welcome_credits()
    if workspace is None or amount <= 0:
        return None
    return record_usage(
        workspace_id=workspace.pk,
        source=WELCOME_GRANT_SOURCE,
        direction=CreditLedgerEntry.Direction.CREDIT,
        raw_quantity=Decimal(amount),
        raw_unit='credit',
        multiplier=Decimal('1'),
        credits=Decimal(amount),
        feature='welcome_grant',
        idempotency_key=f'welcome_grant:{workspace.pk}',
        reference_type='workspace',
        reference_id=str(workspace.pk),
        metadata={'reason': 'welcome'},
    )


def grant_signup_credits(workspace) -> None:
    """
    Give a new workspace its starting credits at signup, so every client sees
    them at once. Idempotent; never fails the signup.
    """
    if workspace is None:
        return
    try:
        grant_welcome_credits(workspace)
        ensure_period_credit_grant(workspace)
    except Exception:
        logger.exception('Signup credit grant failed workspace=%s', workspace.pk)


def period_key_for_workspace(workspace, ent=None) -> str:
    """
    Identity for the current credit period.

    Stripe-backed workspaces use subscription_current_period_end date.
    Others use UTC calendar month (YYYY-MM).
    """
    end = getattr(workspace, 'subscription_current_period_end', None)
    if end is not None:
        if timezone.is_naive(end):
            end = timezone.make_aware(end, dt_timezone.utc)
        return end.astimezone(dt_timezone.utc).date().isoformat()
    return timezone.now().astimezone(dt_timezone.utc).strftime('%Y-%m')


def plan_spent_for_period(workspace_id, period_key: str, plan_balance) -> Decimal:
    """
    Plan-pool credits consumed this period.

    Spent is what was granted for the period minus what is still in the plan pool. If nothing was
    granted, spent is 0 — do not treat a missing grant (or a raised cap) as usage.
    """
    granted = _granted_for_period(workspace_id, period_key)
    if granted <= 0:
        return Decimal('0')
    remaining = Decimal(str(plan_balance or 0))
    spent = granted - remaining
    if spent < 0:
        return Decimal('0')
    return spent


def _granted_for_period(workspace_id, period_key: str) -> Decimal:
    total = (
        CreditLedgerEntry.objects.filter(
            workspace_id=workspace_id,
            direction=CreditLedgerEntry.Direction.CREDIT,
            source=PLAN_GRANT_SOURCE,
            reference_type='billing_period',
            reference_id=period_key,
        ).aggregate(s=Sum('credits'))['s']
        or 0
    )
    return Decimal(str(total))


def _expire_plan_credits_for_period_change(
    workspace,
    *,
    previous_period: str,
    new_period: str,
) -> CreditLedgerEntry | None:
    """
    Clear leftover plan credits when the billing period changes.

    Purchased credits are never touched.
    """
    bal = (
        WorkspaceCreditBalance.objects.select_for_update()
        .filter(workspace_id=workspace.pk)
        .first()
    )
    leftover = Decimal(str(bal.plan_balance)) if bal else Decimal('0')
    if leftover <= 0:
        WorkspaceCreditBalance.objects.filter(workspace_id=workspace.pk).update(
            plan_period_key=new_period,
            plan_balance=Decimal('0'),
        )
        return None

    entry = record_usage(
        workspace_id=workspace.pk,
        source=PLAN_EXPIRE_SOURCE,
        direction=CreditLedgerEntry.Direction.DEBIT,
        raw_quantity=leftover,
        raw_unit='credit',
        multiplier=Decimal('1'),
        credits=leftover,
        feature='plan_expire',
        pool=POOL_PLAN,
        idempotency_key=f'plan_expire:{workspace.pk}:{previous_period}:{new_period}',
        reference_type='billing_period',
        reference_id=previous_period[:64],
        metadata={
            'from_period': previous_period,
            'to_period': new_period,
            'expired': str(leftover),
        },
        enforce_balance=False,
    )
    WorkspaceCreditBalance.objects.filter(workspace_id=workspace.pk).update(
        plan_period_key=new_period,
    )
    if entry:
        logger.info(
            'Expired %s plan AI credits workspace=%s from_period=%s to_period=%s',
            leftover,
            workspace.pk,
            previous_period,
            new_period,
        )
    return entry


def ensure_period_credit_grant(workspace) -> CreditLedgerEntry | None:
    """
    Ensure the workspace has its plan AI credit allotment for the current period.

    - When the period key changes: expire leftover **plan** credits, keep purchased.
    - Then grant (or top up) the plan allotment for the new period into plan_balance.
    Idempotent via ledger idempotency keys.
    """
    from django.db import transaction

    ent = get_workspace_entitlements(workspace)

    amount = ent.limit('ai_credits_month')
    if amount is None:
        # Unlimited — no pool grant required; still clear plan period tracking
        return None
    amount = int(amount)

    period = period_key_for_workspace(workspace, ent)

    with transaction.atomic():
        bal, _ = WorkspaceCreditBalance.objects.select_for_update().get_or_create(
            workspace_id=workspace.pk,
            defaults={
                'balance': Decimal('0'),
                'plan_balance': Decimal('0'),
                'purchased_balance': Decimal('0'),
                'plan_period_key': '',
                'lifetime_debited': Decimal('0'),
                'lifetime_credited': Decimal('0'),
            },
        )
        previous = (bal.plan_period_key or '').strip()
        if previous and previous != period:
            _expire_plan_credits_for_period_change(
                workspace,
                previous_period=previous,
                new_period=period,
            )
        elif not previous:
            WorkspaceCreditBalance.objects.filter(workspace_id=workspace.pk).update(
                plan_period_key=period,
            )

    if amount <= 0:
        return None

    already = _granted_for_period(workspace.pk, period)
    target = Decimal(amount)
    delta = target - already
    if delta <= 0:
        return None

    entry = record_usage(
        workspace_id=workspace.pk,
        source=PLAN_GRANT_SOURCE,
        direction=CreditLedgerEntry.Direction.CREDIT,
        raw_quantity=delta,
        raw_unit='credit',
        multiplier=Decimal('1'),
        credits=delta,
        feature='plan_grant',
        pool=POOL_PLAN,
        idempotency_key=f'plan_grant:{workspace.pk}:{period}:{amount}',
        reference_type='billing_period',
        reference_id=period,
        metadata={
            'plan_tier': ent.plan_tier,
            'period': period,
            'target_amount': amount,
            'previously_granted': str(already),
        },
        enforce_balance=False,
    )
    if entry:
        WorkspaceCreditBalance.objects.filter(workspace_id=workspace.pk).update(
            plan_period_key=period,
        )
        logger.info(
            'Granted %s AI credits to workspace %s period=%s tier=%s',
            delta,
            workspace.pk,
            period,
            ent.plan_tier,
        )
    return entry
