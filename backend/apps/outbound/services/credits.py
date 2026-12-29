"""Credit reservations for outbound spend.

Before a paid step (Apollo unlock, AI copy) the engine reserves its cost.
Available credits = ledger balance - open reservations, checked under a row
lock, so two workers can't spend the same credits. After the step succeeds the
reservation is confirmed (a debit through the billing ledger); on failure it is
released.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.billing.models import WorkspaceCreditBalance
from apps.billing.services.credits.product import (
    charge_product_credits,
    product_credit_cost,
    product_credits_primary,
)
from apps.outbound.models import CreditReservation

logger = logging.getLogger(__name__)

ACTION_COMPANY_ANALYZE = "outbound_company_analyze"
ACTION_SEQUENCE_WRITE = "outbound_sequence_write"
ACTION_PROSPECT_UNLOCK = "outbound_prospect_unlock"
ACTION_AI_PERSONALIZE = "outbound_ai_personalize"
ACTION_REPLY_AI = "outbound_reply_ai"
ACTION_AGENT_COMMAND = "outbound_agent_command"
ACTION_EMAIL_SEND = "outbound_email_send"


class InsufficientCredits(Exception):
    pass


def action_cost(action: str) -> Decimal:
    return product_credit_cost(action)


def cost_per_lead() -> Decimal:
    """Credits one prospect costs end to end (unlock + personalized opener)."""
    return action_cost(ACTION_PROSPECT_UNLOCK) + action_cost(ACTION_AI_PERSONALIZE)


def _ledger_balance(workspace_id) -> Decimal:
    row = WorkspaceCreditBalance.objects.filter(workspace_id=workspace_id).first()
    return Decimal(row.balance) if row else Decimal("0")


def open_reservations(workspace_id) -> Decimal:
    total = CreditReservation.objects.filter(
        workspace_id=workspace_id,
        status=CreditReservation.Status.RESERVED,
    ).aggregate(total=Sum("amount"))["total"]
    return Decimal(total or 0)


def available_credits(workspace_id) -> Decimal:
    if not product_credits_primary():
        return Decimal("Infinity")
    return _ledger_balance(workspace_id) - open_reservations(workspace_id)


def reserve(workspace_id, action: str, *, campaign=None, reference: str = "") -> CreditReservation:
    amount = action_cost(action)
    with transaction.atomic():
        # Lock the balance row so concurrent reservations serialize.
        list(WorkspaceCreditBalance.objects.select_for_update().filter(workspace_id=workspace_id))
        if product_credits_primary() and available_credits(workspace_id) < amount:
            raise InsufficientCredits(f"Not enough credits for {action}.")
        return CreditReservation.objects.create(
            workspace_id=workspace_id,
            campaign=campaign,
            action=action,
            amount=amount,
            reference=reference,
        )


def confirm(reservation: CreditReservation, *, user_id=None) -> Decimal:
    """Debit the reserved credits. Returns the amount charged."""
    if reservation.status != CreditReservation.Status.RESERVED:
        return Decimal("0")
    charge_product_credits(
        action=reservation.action,
        workspace_id=reservation.workspace_id,
        user_id=user_id,
        feature="outbound",
        reference_type="outbound_reservation",
        reference_id=str(reservation.id),
        idempotency_key=f"outbound:{reservation.id}",
        metadata={"campaign_id": str(reservation.campaign_id or ""), "reference": reservation.reference},
        # The reservation already checked the balance.
        enforce_balance=False,
    )
    reservation.status = CreditReservation.Status.CONFIRMED
    reservation.settled_at = timezone.now()
    reservation.save(update_fields=["status", "settled_at"])
    return reservation.amount


def release(reservation: CreditReservation) -> None:
    if reservation.status != CreditReservation.Status.RESERVED:
        return
    reservation.status = CreditReservation.Status.RELEASED
    reservation.settled_at = timezone.now()
    reservation.save(update_fields=["status", "settled_at"])


def charge_once(workspace_id, action: str, *, user_id=None, reference: str = "") -> Decimal:
    """Reserve and immediately confirm (for user-triggered one-off actions)."""
    res = reserve(workspace_id, action, reference=reference)
    return confirm(res, user_id=user_id)


def release_stale_reservations(older_than_minutes: int = 60) -> int:
    """Release reservations a crashed worker left behind."""
    cutoff = timezone.now() - timedelta(minutes=older_than_minutes)
    return CreditReservation.objects.filter(
        status=CreditReservation.Status.RESERVED,
        created_at__lt=cutoff,
    ).update(status=CreditReservation.Status.RELEASED, settled_at=timezone.now())
