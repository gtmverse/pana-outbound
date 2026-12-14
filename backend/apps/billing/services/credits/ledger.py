"""
Persist a usage debit (or grant credit) and update the cached balance.

Missing workspace context is a no-op (warning log). Never raises to callers.
Duplicate idempotency_key returns the existing row without a second debit.

When PLAN_ENFORCEMENT_MODE=hard, debits that would take the balance below
zero are refused (return None) unless the plan has unlimited AI credits.

Pools:
  - ``plan`` — monthly allotment (resets each period)
  - ``purchased`` — one-time packs (roll over)
  - ``auto`` — debits spend plan first, then purchased
"""

from __future__ import annotations

import logging
import uuid
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import F

from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.context import get_credits_context
from apps.billing.services.credits.rates import calculate_credits

logger = logging.getLogger(__name__)

POOL_PLAN = 'plan'
POOL_PURCHASED = 'purchased'
POOL_AUTO = 'auto'

# Sources that always credit the purchased pool.
PURCHASED_CREDIT_SOURCES = frozenset(
    {
        'stripe_credit_pack',
        'manual_grant',
        'welcome_grant',
    }
)

# Sources that always credit/debit the plan pool.
PLAN_CREDIT_SOURCES = frozenset(
    {
        'plan_grant',
        'plan_expire',
    }
)


def _as_optional_str(value) -> str:
    if value in (None, ''):
        return ''
    return str(value)


def _ai_credits_unlimited(workspace_id: str) -> bool:
    try:
        from apps.workspaces.models import Workspace
        from apps.billing.entitlements.resolver import get_workspace_entitlements

        ws = Workspace.objects.filter(pk=workspace_id).first()
        if not ws:
            return False
        return get_workspace_entitlements(ws).limit('ai_credits_month') is None
    except Exception:
        logger.exception(
            'Failed to resolve AI credit limit for workspace=%s', workspace_id
        )
        return False


def _resolve_pool(source: str, pool: str | None) -> str:
    explicit = (pool or '').strip().lower()
    if explicit in (POOL_PLAN, POOL_PURCHASED, POOL_AUTO):
        return explicit
    if source in PURCHASED_CREDIT_SOURCES:
        return POOL_PURCHASED
    if source in PLAN_CREDIT_SOURCES:
        return POOL_PLAN
    return POOL_AUTO


def record_usage(
    *,
    workspace_id=None,
    source: str,
    raw_quantity,
    feature: str | None = None,
    user_id=None,
    direction: str = CreditLedgerEntry.Direction.DEBIT,
    idempotency_key: str | None = None,
    reference_type: str | None = None,
    reference_id: str | None = None,
    metadata: dict | None = None,
    raw_unit: str | None = None,
    multiplier: Decimal | None = None,
    credits: Decimal | None = None,
    enforce_balance: bool = True,
    pool: str | None = None,
) -> CreditLedgerEntry | None:
    """
    Persist a usage debit (or grant credit) and update the cached balance.

    Missing workspace context is a no-op (warning log). Never raises to callers.
    Duplicate idempotency_key returns the existing row without a second debit.

    ``enforce_balance`` (default True): when PLAN_ENFORCEMENT_MODE is hard and
    the workspace does not have unlimited AI credits, refuse debits that exceed
    the current balance. Soft mode logs and still allows the debit.

    ``pool``: ``plan`` | ``purchased`` | ``auto`` (default by source / auto spend).
    """
    try:
        ctx = get_credits_context()
        workspace_id = _as_optional_str(workspace_id or ctx.workspace_id)
        if not workspace_id:
            logger.warning(
                'Skipping credit usage record: no workspace context (source=%s feature=%s)',
                source,
                feature or ctx.feature,
            )
            return None

        feature = _as_optional_str(feature if feature is not None else ctx.feature)
        user_id = _as_optional_str(user_id if user_id is not None else ctx.user_id) or None
        reference_type = _as_optional_str(
            reference_type if reference_type is not None else ctx.reference_type
        )
        reference_id = _as_optional_str(
            reference_id if reference_id is not None else ctx.reference_id
        )
        key = (idempotency_key or '').strip() or f'{source}:{workspace_id}:{uuid.uuid4()}'
        resolved_pool = _resolve_pool(source, pool)

        if credits is None or multiplier is None or not raw_unit:
            calc_credits, calc_multiplier, calc_unit = calculate_credits(
                source, raw_quantity
            )
            if credits is None:
                credits = calc_credits
            if multiplier is None:
                multiplier = calc_multiplier
            if not raw_unit:
                raw_unit = calc_unit

        credits_dec = Decimal(str(credits))
        if credits_dec <= 0:
            return None

        meta = dict(metadata or {})
        meta.setdefault('pool', resolved_pool)

        defaults = {
            'workspace_id': workspace_id,
            'user_id': user_id,
            'direction': direction,
            'source': source,
            'feature': feature,
            'raw_unit': raw_unit or '',
            'raw_quantity': Decimal(str(raw_quantity or 0)),
            'multiplier': Decimal(str(multiplier)),
            'credits': credits_dec,
            'reference_type': reference_type,
            'reference_id': reference_id,
            'metadata': meta,
        }

        try:
            with transaction.atomic():
                bal, _ = WorkspaceCreditBalance.objects.select_for_update().get_or_create(
                    workspace_id=workspace_id,
                    defaults={
                        'balance': Decimal('0'),
                        'plan_balance': Decimal('0'),
                        'purchased_balance': Decimal('0'),
                        'plan_period_key': '',
                        'lifetime_debited': Decimal('0'),
                        'lifetime_credited': Decimal('0'),
                    },
                )

                if (
                    enforce_balance
                    and direction == CreditLedgerEntry.Direction.DEBIT
                ):
                    from apps.billing.entitlements.resolver import get_enforcement_mode

                    mode = get_enforcement_mode()
                    if mode != 'off' and not _ai_credits_unlimited(workspace_id):
                        if bal.balance < credits_dec:
                            if mode == 'hard':
                                logger.warning(
                                    'Insufficient AI credits workspace=%s '
                                    'balance=%s needed=%s source=%s',
                                    workspace_id,
                                    bal.balance,
                                    credits_dec,
                                    source,
                                )
                                return None
                            logger.warning(
                                'plan_gate soft deny insufficient credits '
                                'workspace=%s balance=%s needed=%s source=%s',
                                workspace_id,
                                bal.balance,
                                credits_dec,
                                source,
                            )

                plan_delta = Decimal('0')
                purchased_delta = Decimal('0')

                if direction == CreditLedgerEntry.Direction.CREDIT:
                    if resolved_pool == POOL_PURCHASED:
                        purchased_delta = credits_dec
                    else:
                        # plan_grant / explicit plan / unknown credit → plan pool
                        plan_delta = credits_dec
                else:
                    # Debit
                    if resolved_pool == POOL_PLAN:
                        plan_delta = -credits_dec
                    elif resolved_pool == POOL_PURCHASED:
                        purchased_delta = -credits_dec
                    else:
                        # auto: plan first, then purchased
                        from_plan = min(bal.plan_balance, credits_dec)
                        if from_plan < 0:
                            from_plan = Decimal('0')
                        from_purchased = credits_dec - from_plan
                        plan_delta = -from_plan
                        purchased_delta = -from_purchased
                    meta['pool_split'] = {
                        'plan': str(-plan_delta if plan_delta < 0 else Decimal('0')),
                        'purchased': str(
                            -purchased_delta if purchased_delta < 0 else Decimal('0')
                        ),
                    }
                    defaults['metadata'] = meta

                entry = CreditLedgerEntry.objects.create(
                    idempotency_key=key,
                    **defaults,
                )

                update_kwargs = {
                    'balance': F('balance')
                    + (
                        entry.credits
                        if direction == CreditLedgerEntry.Direction.CREDIT
                        else -entry.credits
                    ),
                    'plan_balance': F('plan_balance') + plan_delta,
                    'purchased_balance': F('purchased_balance') + purchased_delta,
                }
                if direction == CreditLedgerEntry.Direction.CREDIT:
                    update_kwargs['lifetime_credited'] = (
                        F('lifetime_credited') + entry.credits
                    )
                else:
                    update_kwargs['lifetime_debited'] = (
                        F('lifetime_debited') + entry.credits
                    )

                WorkspaceCreditBalance.objects.filter(workspace_id=workspace_id).update(
                    **update_kwargs
                )
            return entry
        except IntegrityError:
            return CreditLedgerEntry.objects.filter(idempotency_key=key).first()
    except Exception:
        logger.exception(
            'Failed to record credit usage source=%s workspace=%s',
            source,
            workspace_id,
        )
        return None
