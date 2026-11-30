"""Keep Event.allocated_budget and the 1:1 Budget record in sync.

Budget is the source of truth for expense/ROI rollups. Event.allocated_budget
is the create/edit form field and is mirrored both ways so list/detail UIs agree.
"""

from __future__ import annotations

import logging
import threading
from decimal import Decimal
from typing import Any

logger = logging.getLogger(__name__)

_sync_guard = threading.local()


def _guard_active() -> bool:
    return bool(getattr(_sync_guard, "active", False))


def _set_guard(active: bool) -> None:
    _sync_guard.active = active


def _as_decimal(value: Any) -> Decimal:
    if value is None:
        return Decimal("0")
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except Exception:
        return Decimal("0")


def sync_budget_from_event(event, *, user=None) -> Any:
    """
    Upsert the event's Budget from Event.allocated_budget.

    Creates a Budget when allocated_budget is greater than zero.
    Updates an existing Budget whenever the event amount/currency changes
    (including setting allocated_budget to 0).
    Skips when allocated_budget is zero/null and no Budget exists yet.
    """
    if event is None or not getattr(event, "id", None):
        return None
    if _guard_active():
        return getattr(event, "budget", None)

    from apps.expenses.models import Budget
    from apps.expenses.services.budget_conversion import (
        BUDGET_BASE_FIELDS,
        populate_budget_base_amount,
    )
    from apps.expenses.signals import _update_budget_stats

    allocated = event.allocated_budget
    existing = Budget.objects.filter(event_id=event.id).first()
    amount = _as_decimal(allocated)

    # Do not create empty $0 budgets for every new event (field defaults to 0).
    if existing is None and amount <= 0:
        return None

    currency = (
        (event.allocated_budget_currency or "").strip().upper()
        or (getattr(event.workspace, "currency", None) or "USD")
    ).upper()

    _set_guard(True)
    try:
        if existing is None:
            budget = Budget(
                workspace_id=event.workspace_id,
                event=event,
                title=f"Budget for {event.name}"[:255],
                total_budget=amount,
                currency=currency,
                created_by=user if getattr(user, "is_authenticated", False) else None,
            )
            populate_budget_base_amount(budget, event.workspace)
            budget.save()
            _update_budget_stats(event)
            logger.info(
                "Created budget %s for event %s from allocated_budget=%s",
                budget.id,
                event.id,
                amount,
            )
            return budget

        changed = False
        update_fields: list[str] = []
        if existing.total_budget != amount:
            existing.total_budget = amount
            changed = True
            update_fields.append("total_budget")
        if (existing.currency or "").upper() != currency:
            existing.currency = currency
            changed = True
            update_fields.append("currency")

        if changed:
            populate_budget_base_amount(existing, event.workspace)
            update_fields.extend(BUDGET_BASE_FIELDS)
            update_fields.append("updated_at")
            existing.save(update_fields=list(dict.fromkeys(update_fields)))
            logger.info(
                "Updated budget %s for event %s from allocated_budget=%s",
                existing.id,
                event.id,
                amount,
            )
        return existing
    finally:
        _set_guard(False)


def sync_event_from_budget(budget) -> Any:
    """
    Mirror Budget.total_budget onto Event.allocated_budget (+ conversion fields).
    """
    if budget is None or not budget.event_id:
        return None
    if _guard_active():
        return budget.event

    from apps.events.services.allocated_budget_conversion import (
        ALLOCATED_BUDGET_BASE_FIELDS,
        populate_allocated_budget_base,
    )

    event = budget.event
    if event is None:
        return None

    amount = _as_decimal(budget.total_budget)
    currency = (budget.currency or "USD").upper()

    _set_guard(True)
    try:
        changed = False
        update_fields: list[str] = []

        if event.allocated_budget != amount:
            event.allocated_budget = amount
            changed = True
            update_fields.append("allocated_budget")

        if (event.allocated_budget_currency or "").upper() != currency:
            event.allocated_budget_currency = currency
            changed = True
            update_fields.append("allocated_budget_currency")

        if not changed and event.allocated_budget_base is not None:
            return event

        workspace = event.workspace
        if workspace:
            populate_allocated_budget_base(event, workspace)
            update_fields.extend(ALLOCATED_BUDGET_BASE_FIELDS)

        if update_fields:
            update_fields.append("updated_at")
            event.save(update_fields=list(dict.fromkeys(update_fields)))
            logger.info(
                "Mirrored budget %s onto event %s allocated_budget=%s",
                budget.id,
                event.id,
                amount,
            )
        return event
    finally:
        _set_guard(False)


def backfill_budgets_for_workspace(workspace_id=None, *, dry_run: bool = False) -> dict:
    """
    Create missing Budget rows for events that have allocated_budget set.
    Does not overwrite existing budgets that already differ.
    """
    from apps.events.models import Event
    from apps.expenses.models import Budget

    qs = Event.objects.filter(allocated_budget__gt=0).select_related("workspace")
    if workspace_id:
        qs = qs.filter(workspace_id=workspace_id)

    created = skipped = 0
    for event in qs.iterator():
        if Budget.objects.filter(event_id=event.id).exists():
            skipped += 1
            continue
        if dry_run:
            created += 1
            continue
        sync_budget_from_event(event)
        created += 1

    return {"created": created, "skipped": skipped, "dry_run": dry_run}
