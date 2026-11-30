"""Currency-safe aggregation using amount_base (Phase 2)."""

from __future__ import annotations

from collections import defaultdict
from datetime import date
from decimal import Decimal

from django.db.models import Q, Sum

from apps.workspaces.models import Workspace, WorkspaceCurrency


def get_workspace_base_currency(workspace_id) -> str:
    ws = Workspace.objects.filter(id=workspace_id).only("currency").first()
    return (ws.currency if ws and ws.currency else "USD").upper()


def get_enabled_currency_codes(workspace_id) -> set[str]:
    codes = WorkspaceCurrency.objects.filter(
        workspace_id=workspace_id
    ).values_list("code", flat=True)
    code_set = {c.upper() for c in codes}
    if code_set:
        return code_set
    return {get_workspace_base_currency(workspace_id)}


def validate_expense_currency(workspace_id, currency: str) -> str:
    """Normalize and validate currency against workspace enabled list."""
    from apps.workspaces.iso4217 import is_valid_iso4217, normalize_currency_code

    code = normalize_currency_code(currency) or ""
    if not code or not is_valid_iso4217(code):
        raise ValueError(f"Invalid currency code: {currency}")

    enabled = get_enabled_currency_codes(workspace_id)
    if code not in enabled:
        enabled_list = ", ".join(sorted(enabled))
        raise ValueError(
            f"Currency {code} is not enabled for this workspace. "
            f"Enabled: {enabled_list}"
        )
    return code


def _expense_rate_date(expense) -> date | None:
    if expense.spent_from:
        return expense.spent_from
    created_at = getattr(expense, "created_at", None)
    if created_at is not None:
        return created_at.date()
    return None


def resolve_effective_amount_base(expense, workspace_id) -> Decimal | None:
    """
    Resolve an expense amount in the workspace's current base currency.

    Uses locked amount_base when it matches the current base. Otherwise converts
    from the original expense currency (or re-converts stale locked bases).
    """
    base = get_workspace_base_currency(workspace_id)
    expense_currency = (expense.currency or "USD").upper()
    stored_base = expense.amount_base
    stored_base_ccy = (expense.base_currency_at_save or "").upper()
    rate_date = _expense_rate_date(expense)

    if stored_base is not None and stored_base_ccy == base:
        return stored_base

    from .exchange_rate_service import convert

    amount = expense.amount or Decimal("0")

    if expense_currency == base:
        return amount

    converted, _ = convert(amount, expense_currency, base, rate_date)
    return converted


def _queryset_workspace_id(queryset, workspace_id=None):
    if workspace_id is not None:
        return str(workspace_id)
    return queryset.values_list("workspace_id", flat=True).first()


def sum_amount_base(queryset, status_filter=None, *, workspace_id=None) -> Decimal:
    qs = queryset
    if status_filter is not None:
        qs = qs.filter(status=status_filter)

    ws_id = _queryset_workspace_id(qs, workspace_id)
    if not ws_id:
        return Decimal("0.00")

    total = Decimal("0.00")
    for expense in qs.only(
        "amount",
        "currency",
        "amount_base",
        "base_currency_at_save",
        "spent_from",
        "created_at",
    ):
        effective = resolve_effective_amount_base(expense, ws_id)
        if effective is not None:
            total += effective
    return total


def build_unconverted_metadata(
    queryset, status_filter=None, *, workspace_id=None
) -> dict:
    qs = queryset
    if status_filter is not None:
        qs = qs.filter(status=status_filter)

    ws_id = _queryset_workspace_id(qs, workspace_id)
    count = 0
    if ws_id:
        for expense in qs.only(
            "amount",
            "currency",
            "amount_base",
            "base_currency_at_save",
            "spent_from",
            "created_at",
        ):
            if resolve_effective_amount_base(expense, ws_id) is None:
                count += 1
    else:
        count = qs.count()

    return {
        "has_unconverted": count > 0,
        "unconverted_count": count,
        "unconverted_message": (
            f"{count} expense(s) excluded from totals — exchange rate needed"
            if count > 0
            else None
        ),
    }


def get_excluded_by_currency(
    queryset, target_currency: str, status_filter=None, *, workspace_id=None
) -> dict[str, float]:
    """Amounts in other currencies that could not be converted to target."""
    qs = queryset
    if status_filter is not None:
        qs = qs.filter(status=status_filter)

    ws_id = _queryset_workspace_id(qs, workspace_id)
    excluded: dict[str, Decimal] = defaultdict(lambda: Decimal("0"))
    target = target_currency.upper()

    for expense in qs.only(
        "amount",
        "currency",
        "amount_base",
        "base_currency_at_save",
        "spent_from",
        "created_at",
    ):
        code = (expense.currency or "UNKNOWN").upper()
        if code == target:
            continue
        if ws_id and resolve_effective_amount_base(expense, ws_id) is not None:
            continue
        excluded[code] += expense.amount or Decimal("0")

    return {k: float(v) for k, v in excluded.items() if v}


def build_currency_guard_metadata(
    queryset, target_currency: str, status_filter=None, *, workspace_id=None
) -> dict:
    ws_id = workspace_id or _queryset_workspace_id(queryset)
    unconverted_meta = build_unconverted_metadata(
        queryset, status_filter, workspace_id=ws_id
    )
    excluded = get_excluded_by_currency(
        queryset, target_currency, status_filter, workspace_id=ws_id
    )
    rollup = target_currency.upper()
    mixed = unconverted_meta["has_unconverted"] or bool(excluded)
    return {
        "mixed_currency_warning": mixed,
        "rollup_currency": rollup,
        "excluded_by_currency": excluded,
        "mixed_currency_message": unconverted_meta["unconverted_message"],
        **unconverted_meta,
    }
