"""Customer-facing product credit charges (flat rates per action)."""

from __future__ import annotations

import logging
import uuid
from decimal import Decimal
from typing import Any

from django.conf import settings

from apps.billing.models import CreditLedgerEntry
from apps.billing.services.credits.context import get_credits_context
from apps.billing.services.credits.ledger import record_usage
from apps.billing.services.credits.rates import calculate_credits

logger = logging.getLogger(__name__)

# Features where PRODUCT_CREDITS_PRIMARY replaces vendor debits.
PRODUCT_BILLABLE_FEATURES = frozenset(
    {
        'lead_ocr',
        'lead_enrich',
        'event_discovery',
    }
)

ACTION_LEAD_OCR_CARD = 'lead_ocr_card'
ACTION_LEAD_OCR_BADGE = 'lead_ocr_badge'
ACTION_LEAD_ENRICH = 'lead_enrich'
ACTION_LEAD_ENRICH_PHONE = 'lead_enrich_phone'
ACTION_EVENT_DISCOVERY = 'event_discovery'


def product_credits_primary() -> bool:
    return bool(getattr(settings, 'PRODUCT_CREDITS_PRIMARY', True))


def skip_vendor_debit_for_feature(feature: str | None = None) -> bool:
    """True when vendor Apollo/OpenAI rows should not debit for this feature."""
    if not product_credits_primary():
        return False
    feat = (feature if feature is not None else get_credits_context().feature) or ''
    return feat.strip() in PRODUCT_BILLABLE_FEATURES


def ocr_action_for_card_type(card_type: str | None) -> str:
    kind = (card_type or '').strip().lower()
    if kind in ('event_badge', 'badge', 'employee_id'):
        return ACTION_LEAD_OCR_BADGE
    return ACTION_LEAD_OCR_CARD


def enrich_action(*, phone_reveal: bool = False) -> str:
    return ACTION_LEAD_ENRICH_PHONE if phone_reveal else ACTION_LEAD_ENRICH


def product_credit_cost(action: str) -> Decimal:
    credits, _multiplier, _unit = calculate_credits(action, 1)
    return credits


def charge_product_credits(
    *,
    action: str,
    workspace_id=None,
    user_id=None,
    feature: str = '',
    reference_type: str = '',
    reference_id: str = '',
    idempotency_key: str | None = None,
    metadata: dict[str, Any] | None = None,
    enforce_balance: bool = True,
) -> CreditLedgerEntry | None:
    """
    Debit flat product credits for an action.

    Idempotent via ``idempotency_key``. When PRODUCT_CREDITS_PRIMARY is off, no-op.
    """
    if not product_credits_primary():
        return None

    credits, multiplier, unit = calculate_credits(action, 1)
    if credits <= 0:
        return None

    key = (idempotency_key or '').strip() or (
        f'product:{action}:{workspace_id or "ws"}:{uuid.uuid4()}'
    )
    meta = {'product_action': action, **(metadata or {})}
    return record_usage(
        workspace_id=workspace_id,
        user_id=user_id,
        source=action,
        feature=feature or action,
        raw_quantity=1,
        raw_unit=unit or 'call',
        multiplier=multiplier,
        credits=credits,
        direction=CreditLedgerEntry.Direction.DEBIT,
        idempotency_key=key,
        reference_type=reference_type,
        reference_id=reference_id,
        metadata=meta,
        enforce_balance=enforce_balance,
    )


def charge_ocr_credits(
    *,
    workspace,
    user=None,
    extracted: dict | None = None,
    reference_type: str = '',
    reference_id: str = '',
) -> CreditLedgerEntry | None:
    """Debit OCR product credits from extracted card_type (card=1, badge=2)."""
    if not product_credits_primary() or workspace is None:
        return None
    action = ocr_action_for_card_type((extracted or {}).get('card_type'))
    assert_product_credits_available(workspace, action)
    ref = str(reference_id or workspace.pk)
    return charge_product_credits(
        action=action,
        workspace_id=workspace.pk,
        user_id=getattr(user, 'id', None),
        feature='lead_ocr',
        reference_type=reference_type or 'ocr',
        reference_id=ref,
        idempotency_key=f'product:lead_ocr:{reference_type or "ocr"}:{ref}',
        metadata={
            'card_type': ((extracted or {}).get('card_type') or ''),
            'action': action,
        },
    )


def charge_enrich_credits(
    *,
    workspace,
    lead,
    phone_reveal: bool = False,
    user=None,
) -> CreditLedgerEntry | None:
    """Debit enrich product credits (3, or 10 when phone reveal requested)."""
    if not product_credits_primary() or workspace is None or lead is None:
        return None
    action = enrich_action(phone_reveal=phone_reveal)
    assert_product_credits_available(workspace, action)
    lead_id = str(getattr(lead, 'id', '') or '')
    return charge_product_credits(
        action=action,
        workspace_id=workspace.pk,
        user_id=getattr(user, 'id', None),
        feature='lead_enrich',
        reference_type='lead',
        reference_id=lead_id,
        idempotency_key=f'product:lead_enrich:{lead_id}:{action}',
        metadata={'phone_reveal': bool(phone_reveal), 'action': action},
    )


def charge_discovery_credits(
    *,
    workspace=None,
    workspace_id=None,
    job_id: str = '',
    user_id=None,
) -> CreditLedgerEntry | None:
    """Debit flat discovery credits once per job / provider call."""
    if not product_credits_primary():
        return None
    ws_id = workspace_id or getattr(workspace, 'pk', None)
    if not ws_id:
        return None
    if workspace is not None:
        assert_product_credits_available(workspace, ACTION_EVENT_DISCOVERY)
    ref = str(job_id or ws_id)
    return charge_product_credits(
        action=ACTION_EVENT_DISCOVERY,
        workspace_id=ws_id,
        user_id=user_id,
        feature='event_discovery',
        reference_type='discovery_job' if job_id else 'workspace',
        reference_id=ref,
        idempotency_key=f'product:event_discovery:{ref}',
        metadata={'action': ACTION_EVENT_DISCOVERY},
    )


def assert_product_credits_available(workspace, action: str):
    """
    Gate an action on credit balance when enforcement is soft/hard.

    No-op when PRODUCT_CREDITS_PRIMARY is off or enforcement is off.
    Raises PlanGateError in hard mode when balance is insufficient.
    """
    if not product_credits_primary() or workspace is None:
        return

    from apps.billing.entitlements.gates import PlanGateError
    from apps.billing.entitlements.resolver import get_enforcement_mode
    from apps.billing.services.credits.queries import get_workspace_credit_balance

    mode = get_enforcement_mode()
    if mode == 'off':
        return

    needed = product_credit_cost(action)
    if needed <= 0:
        return

    try:
        from apps.billing.entitlements.resolver import get_workspace_entitlements

        if get_workspace_entitlements(workspace).limit('ai_credits_month') is None:
            return
    except Exception:
        logger.exception(
            'Failed to resolve unlimited AI credits for workspace=%s',
            getattr(workspace, 'pk', None),
        )

    bal = get_workspace_credit_balance(workspace.pk)
    balance = Decimal(str(bal.get('balance') or 0))
    if balance >= needed:
        return

    reason = (
        f'Not enough AI credits (need {needed}, have {balance}). '
        'Top up or upgrade your plan.'
    )
    if mode == 'hard':
        raise PlanGateError(
            'insufficient_credits',
            reason,
            limit_key='ai_credits_month',
            limit=int(needed) if needed == needed.to_integral_value() else None,
            used=int(balance) if balance == balance.to_integral_value() else None,
        )
    logger.warning(
        'plan_gate soft deny insufficient product credits workspace=%s '
        'action=%s balance=%s needed=%s',
        workspace.pk,
        action,
        balance,
        needed,
    )
