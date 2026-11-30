"""One-time Stripe AI credit pack grants."""

from __future__ import annotations

import logging
from decimal import Decimal

from apps.billing.models import CreditLedgerEntry
from apps.billing.services.credits.ledger import POOL_PURCHASED, record_usage

logger = logging.getLogger(__name__)

STRIPE_CREDIT_PACK_SOURCE = 'stripe_credit_pack'
REVENUECAT_CREDIT_PACK_SOURCE = 'revenuecat_credit_pack'


def grant_stripe_credit_pack(
    *,
    workspace,
    credits: int,
    checkout_session_id: str,
    lookup_key: str = '',
    user_id=None,
    metadata: dict | None = None,
) -> CreditLedgerEntry | None:
    """
    Credit the workspace ledger for a paid one-time pack (purchased pool).

    Purchased credits roll over across billing periods. Idempotent on session id.
    """
    amount = int(credits or 0)
    session_id = (checkout_session_id or '').strip()
    if amount <= 0 or not session_id or workspace is None:
        return None

    entry = record_usage(
        workspace_id=workspace.pk,
        user_id=user_id,
        source=STRIPE_CREDIT_PACK_SOURCE,
        direction=CreditLedgerEntry.Direction.CREDIT,
        raw_quantity=amount,
        raw_unit='credit',
        multiplier=Decimal('1'),
        credits=Decimal(amount),
        feature='credit_pack',
        pool=POOL_PURCHASED,
        idempotency_key=f'stripe_credit_pack:{session_id}',
        reference_type='stripe_checkout_session',
        reference_id=session_id[:64],
        metadata={
            'lookup_key': (lookup_key or '')[:128],
            'credits': amount,
            **(metadata or {}),
        },
        enforce_balance=False,
    )
    if entry:
        logger.info(
            'Granted %s credit-pack credits workspace=%s session=%s lookup=%s',
            amount,
            workspace.pk,
            session_id,
            lookup_key,
        )
    return entry


def grant_revenuecat_credit_pack(
    *,
    workspace,
    credits: int,
    transaction_id: str,
    product_id: str = '',
    metadata: dict | None = None,
) -> CreditLedgerEntry | None:
    """
    Credit purchased-pool AI credits from a RevenueCat NON_RENEWING_PURCHASE.

    Idempotent on store transaction id. Does not change subscription plan.
    """
    amount = int(credits or 0)
    txn = (transaction_id or '').strip()
    if amount <= 0 or not txn or workspace is None:
        return None

    entry = record_usage(
        workspace_id=workspace.pk,
        source=REVENUECAT_CREDIT_PACK_SOURCE,
        direction=CreditLedgerEntry.Direction.CREDIT,
        raw_quantity=amount,
        raw_unit='credit',
        multiplier=Decimal('1'),
        credits=Decimal(amount),
        feature='credit_pack',
        pool=POOL_PURCHASED,
        idempotency_key=f'revenuecat_credit_pack:{txn}',
        reference_type='revenuecat_transaction',
        reference_id=txn[:64],
        metadata={
            'product_id': (product_id or '')[:128],
            'credits': amount,
            **(metadata or {}),
        },
        enforce_balance=False,
    )
    if entry:
        logger.info(
            'Granted %s RevenueCat credit-pack credits workspace=%s txn=%s product=%s',
            amount,
            workspace.pk,
            txn,
            product_id,
        )
    return entry
