"""Shared lock-at-save FX conversion for monetary amounts."""

from datetime import date
from decimal import Decimal

from .exchange_rate_service import convert


def compute_locked_base_conversion(
    amount: Decimal,
    from_currency: str,
    workspace,
    *,
    rate_date: date | None = None,
    created_at=None,
) -> dict:
    """
    Compute base-currency snapshot fields (does not persist).

    Returns dict with keys: amount_base, exchange_rate, rate_date, base_currency_at_save.
    amount_base is None when FX rate is unavailable.
    """
    base_currency = (workspace.currency or "USD").upper()
    from_c = (from_currency or "USD").upper()

    effective_date = rate_date
    if not effective_date and created_at is not None:
        effective_date = created_at.date()
    if not effective_date:
        effective_date = date.today()

    if from_c == base_currency:
        return {
            "amount_base": amount,
            "exchange_rate": Decimal("1"),
            "rate_date": effective_date,
            "base_currency_at_save": base_currency,
        }

    amount_base, rate = convert(amount, from_c, base_currency, effective_date)
    if amount_base is not None:
        return {
            "amount_base": amount_base,
            "exchange_rate": rate,
            "rate_date": effective_date,
            "base_currency_at_save": base_currency,
        }

    return {
        "amount_base": None,
        "exchange_rate": None,
        "rate_date": effective_date,
        "base_currency_at_save": base_currency,
    }
