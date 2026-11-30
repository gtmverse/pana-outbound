"""Monthly / period AI credit grants from plan entitlements."""

from __future__ import annotations

import logging
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone

from apps.billing.entitlements.catalog import is_olai_plan
from apps.billing.entitlements.resolver import get_workspace_entitlements
from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.ledger import POOL_PLAN, record_usage

logger = logging.getLogger(__name__)

PLAN_GRANT_SOURCE = 'plan_grant'
PLAN_EXPIRE_SOURCE = 'plan_expire'
ONE_TIME_GRANT_SOURCE = 'plan_grant_one_time'
ONE_TIME_EXPIRE_SOURCE = 'plan_expire_one_time'


def _one_time_window(workspace, ent):
    """
    (amount, expires_at) when the plan gives one-time credits (Olai Free: 20
    credits for the first 30 days after signup), else None.

    Only Olai workspaces qualify, so Pana Outbound workspaces on `free` are untouched.
    """
    from datetime import timedelta

    amount = ent.limit('ai_credits_one_time')
    if not amount or int(amount) <= 0:
        return None
    created = getattr(workspace, 'created_at', None)
    if created is None:
        return None
    from apps.billing.entitlements.olai import is_olai_workspace

    if not is_olai_workspace(workspace):
        return None
    days = int(ent.limit('ai_credits_one_time_days') or 30)
    if timezone.is_naive(created):
        created = timezone.make_aware(created, timezone.utc)
    return int(amount), created + timedelta(days=days)


def _ensure_one_time_credits(workspace, ent) -> bool:
    """
    Grant the one-time credits once, then expire what is left when the window ends.

    Returns True while the window is open, so the caller does not expire the
    plan pool at a calendar-month change in the middle of the window.
    """
    window = _one_time_window(workspace, ent)
    if window is None:
        return False
    amount, expires_at = window
    now = timezone.now()
    grant_key = f'one_time_grant:{workspace.pk}'

    if now < expires_at:
        record_usage(
            workspace_id=workspace.pk,
            source=ONE_TIME_GRANT_SOURCE,
            direction=CreditLedgerEntry.Direction.CREDIT,
            raw_quantity=Decimal(amount),
            raw_unit='credit',
            multiplier=Decimal('1'),
            credits=Decimal(amount),
            feature='plan_grant',
            pool=POOL_PLAN,
            idempotency_key=grant_key,
            reference_type='one_time_grant',
            reference_id=str(workspace.pk),
            metadata={
                'plan_tier': ent.plan_tier,
                'expires_at': expires_at.isoformat(),
            },
            enforce_balance=False,
        )
        return True

    # Window over: expire whatever is left of the one-time grant (once).
    if not CreditLedgerEntry.objects.filter(idempotency_key=grant_key).exists():
        return False
    bal = WorkspaceCreditBalance.objects.filter(workspace_id=workspace.pk).first()
    leftover = min(
        Decimal(str(bal.plan_balance)) if bal else Decimal('0'),
        Decimal(amount),
    )
    if leftover > 0:
        record_usage(
            workspace_id=workspace.pk,
            source=ONE_TIME_EXPIRE_SOURCE,
            direction=CreditLedgerEntry.Direction.DEBIT,
            raw_quantity=leftover,
            raw_unit='credit',
            multiplier=Decimal('1'),
            credits=leftover,
            feature='plan_expire',
            pool=POOL_PLAN,
            idempotency_key=f'one_time_expire:{workspace.pk}',
            reference_type='one_time_grant',
            reference_id=str(workspace.pk),
            metadata={'expired': str(leftover)},
            enforce_balance=False,
        )
    return False


def grant_signup_credits(workspace) -> None:
    """
    Grant a new workspace's starting credits (Olai Free: the one-time 20) at
    signup, so every client sees them at once instead of waiting for the first
    /credits/balance/ read or the daily sweep. Never fails the signup.
    """
    if workspace is None:
        return
    try:
        ensure_period_credit_grant(workspace)
    except Exception:
        logger.exception('Signup credit grant failed workspace=%s', workspace.pk)


def _monthly_slot_end(period_end, now):
    """
    End of the month-long slot of a billing period that contains `now`.

    Slots count back from `period_end` in whole months, so a monthly
    subscription has one slot (its period end) and a yearly one has twelve.
    """
    from dateutil.relativedelta import relativedelta

    months_back = 0
    # 24 is a safety cap; a yearly period needs at most 11.
    while months_back < 24 and period_end - relativedelta(months=months_back + 1) > now:
        months_back += 1
    return period_end - relativedelta(months=months_back)


def period_key_for_workspace(workspace, ent=None) -> str:
    """
    Identity for the current credit period.

    Stripe-backed workspaces use subscription_current_period_end date.
    Olai plans grant `ai_credits_month` every month, also on yearly billing,
    so they use the end of the current monthly slot instead (the same date
    as the period end on a monthly subscription).
    Others use UTC calendar month (YYYY-MM).
    """
    end = getattr(workspace, 'subscription_current_period_end', None)
    if end is not None:
        if timezone.is_naive(end):
            end = timezone.make_aware(end, timezone.utc)
        if ent is None:
            ent = get_workspace_entitlements(workspace)
        if _is_olai(workspace, ent):
            end = _monthly_slot_end(end, timezone.now())
        return end.astimezone(timezone.utc).date().isoformat()
    return timezone.now().astimezone(timezone.utc).strftime('%Y-%m')


def _is_olai(workspace, ent) -> bool:
    """Olai workspace on an Olai plan. Pana Outbound workspaces are never changed."""
    from apps.billing.entitlements.olai import is_olai_workspace

    return is_olai_plan(ent) and is_olai_workspace(workspace)


def plan_credits_roll_over(workspace, ent) -> bool:
    """True when unused plan credits carry into the next period (Olai Team+ only)."""
    return bool(ent.has_feature('credit_rollover')) and _is_olai(workspace, ent)


def plan_spent_for_period(workspace_id, period_key: str, plan_balance) -> Decimal:
    """
    Plan-pool credits consumed this period.

    Spent is what was granted for the period, plus credits carried over from
    the previous period, minus what is still in the plan pool. If nothing was
    granted, spent is 0 — do not treat a missing grant (or a raised cap) as usage.
    """
    granted = _granted_for_period(workspace_id, period_key)
    if granted <= 0:
        return Decimal('0')
    remaining = Decimal(str(plan_balance or 0))
    spent = granted + _carried_into_period(workspace_id, period_key) - remaining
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


def _carried_into_period(workspace_id, period_key: str) -> Decimal:
    """Plan credits carried over into this period (recorded on its grant)."""
    total = Decimal('0')
    for meta in CreditLedgerEntry.objects.filter(
        workspace_id=workspace_id,
        direction=CreditLedgerEntry.Direction.CREDIT,
        source=PLAN_GRANT_SOURCE,
        reference_type='billing_period',
        reference_id=period_key,
    ).values_list('metadata', flat=True):
        try:
            total += Decimal(str((meta or {}).get('carried_over') or 0))
        except Exception:
            continue
    return total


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
      Plans with `credit_rollover` (Olai Team+) keep the leftover instead, so it
      adds to the next month's allotment.
    - Then grant (or top up) the plan allotment for the new period into plan_balance.
    Idempotent via ledger idempotency keys.
    """
    from django.db import transaction

    ent = get_workspace_entitlements(workspace)
    try:
        one_time_open = _ensure_one_time_credits(workspace, ent)
    except Exception:
        logger.exception('One-time credit grant failed workspace=%s', workspace.pk)
        one_time_open = False

    amount = ent.limit('ai_credits_month')
    if amount is None:
        # Unlimited — no pool grant required; still clear plan period tracking
        return None
    amount = int(amount)

    period = period_key_for_workspace(workspace, ent)
    carried_over = Decimal('0')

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
        if previous and previous != period and one_time_open:
            # Keep one-time credits through their own window, not the calendar month.
            WorkspaceCreditBalance.objects.filter(workspace_id=workspace.pk).update(
                plan_period_key=period,
            )
        elif previous and previous != period and plan_credits_roll_over(workspace, ent):
            # Unused credits carry forward: keep plan_balance, move to the new period.
            carried_over = max(Decimal(str(bal.plan_balance or 0)), Decimal('0'))
            WorkspaceCreditBalance.objects.filter(workspace_id=workspace.pk).update(
                plan_period_key=period,
            )
            if carried_over > 0:
                logger.info(
                    'Carried %s plan AI credits workspace=%s from_period=%s to_period=%s',
                    carried_over,
                    workspace.pk,
                    previous,
                    period,
                )
        elif previous and previous != period:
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
            'carried_over': str(carried_over),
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
