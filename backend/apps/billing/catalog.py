"""Pana Outbound Stripe catalog (mirrors docs/billing/stripe-product-catalog.csv)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import csv


@dataclass(frozen=True)
class CatalogPrice:
    lookup_key: str
    product_name: str
    product_description: str
    plan_tier: str
    segment: str
    ai_credits: int | None
    users: int | None
    contacts: int | None
    emails_month: int | None
    events: int | None
    currency: str
    unit_amount: int
    interval: str | None  # month | None for one_time
    price_type: str  # recurring | one_time
    popular: bool
    # Free-trial days for this price at checkout (None = use STRIPE_TRIAL_DAYS).
    trial_days: int | None = None
    # Extra INR amount (paise) on the same multi-currency Stripe Price.
    inr_unit_amount: int | None = None


def _int_or_none(value: str) -> int | None:
    value = (value or '').strip()
    if not value:
        return None
    return int(value)


def _bool(value: str) -> bool:
    return (value or '').strip().lower() in {'1', 'true', 'yes', 'y'}


def catalog_csv_path() -> Path:
    packaged = Path(__file__).resolve().parent / 'data' / 'stripe-product-catalog.csv'
    if packaged.is_file():
        return packaged
    # Dev checkout: repo docs/billing/...
    return (
        Path(__file__).resolve().parents[3]
        / 'docs'
        / 'billing'
        / 'stripe-product-catalog.csv'
    )


def load_catalog(*, path: Path | None = None) -> list[CatalogPrice]:
    csv_path = path or catalog_csv_path()
    rows: list[CatalogPrice] = []
    with csv_path.open(newline='', encoding='utf-8') as fh:
        reader = csv.DictReader(fh)
        for raw in reader:
            interval = (raw.get('interval') or '').strip() or None
            rows.append(
                CatalogPrice(
                    lookup_key=(raw.get('lookup_key') or '').strip(),
                    product_name=(raw.get('product_name') or '').strip(),
                    product_description=(raw.get('product_description') or '').strip(),
                    plan_tier=(raw.get('plan_tier') or '').strip(),
                    segment=(raw.get('segment') or '').strip(),
                    ai_credits=_int_or_none(raw.get('ai_credits') or ''),
                    users=_int_or_none(raw.get('users') or ''),
                    contacts=_int_or_none(raw.get('contacts') or ''),
                    emails_month=_int_or_none(raw.get('emails_month') or ''),
                    events=_int_or_none(raw.get('events') or ''),
                    currency=(raw.get('currency') or '').strip().upper(),
                    unit_amount=int((raw.get('unit_amount') or '0').strip()),
                    interval=interval,
                    price_type=(raw.get('price_type') or 'recurring').strip(),
                    popular=_bool(raw.get('popular') or ''),
                    trial_days=_int_or_none(raw.get('trial_days') or ''),
                    inr_unit_amount=_int_or_none(raw.get('inr_unit_amount') or ''),
                )
            )
    return [r for r in rows if r.lookup_key]


def catalog_by_lookup_key() -> dict[str, CatalogPrice]:
    return {row.lookup_key: row for row in load_catalog()}


def is_credit_pack_lookup_key(key: str) -> bool:
    """True for one-time AI credit top-up catalog rows."""
    key = (key or '').strip()
    if not key:
        return False
    row = catalog_by_lookup_key().get(key)
    if not row:
        return False
    return (
        row.segment == 'addon'
        and row.price_type == 'one_time'
        and row.plan_tier.startswith('addon_credits_')
        and row.ai_credits is not None
        and row.ai_credits > 0
    )


def credit_pack_rows(*, currency: str = 'USD') -> list[CatalogPrice]:
    cur = (currency or 'USD').strip().upper() or 'USD'
    rows = [
        row
        for row in load_catalog()
        if is_credit_pack_lookup_key(row.lookup_key) and row.currency == cur
    ]
    return sorted(rows, key=lambda r: (r.ai_credits or 0, r.lookup_key))


def credit_packs_for_api(*, currency: str = 'USD') -> list[dict]:
    packs = []
    for row in credit_pack_rows(currency=currency):
        packs.append(
            {
                'lookup_key': row.lookup_key,
                'name': row.product_name,
                'description': row.product_description,
                'credits': row.ai_credits,
                'currency': row.currency,
                'unit_amount': row.unit_amount,
                'popular': row.popular,
            }
        )
    return packs


def credits_for_pack_lookup_key(key: str) -> int | None:
    row = catalog_by_lookup_key().get((key or '').strip())
    if not row or not is_credit_pack_lookup_key(row.lookup_key):
        return None
    return int(row.ai_credits) if row.ai_credits else None
