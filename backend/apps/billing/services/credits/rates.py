from __future__ import annotations

from decimal import ROUND_CEILING, Decimal

from django.conf import settings

CREDIT_QUANTUM = Decimal('0.0001')

# Ledger `source` values that share a CREDIT_RATES key under a different name.
SOURCE_RATE_KEYS = {
    'openai': 'openai_tokens',
    'anthropic': 'anthropic_tokens',
    'apify': 'apify_compute_unit',
}


def get_credit_rates() -> dict:
    return getattr(settings, 'CREDIT_RATES', None) or {}


def rate_key_for_source(source: str) -> str:
    return SOURCE_RATE_KEYS.get(source, source)


def calculate_credits(source: str, raw_quantity) -> tuple[Decimal, Decimal, str]:
    """
    Convert raw usage into workspace credits.

    credits = ceil(raw_quantity × multiplier) to 4 decimal places.
    Multiplier is returned so callers can snapshot it on the ledger row.
    """
    rates = get_credit_rates()
    rate = rates.get(rate_key_for_source(source)) or rates.get(source)
    if not rate:
        raise ValueError(f'Unknown credit source: {source}')

    multiplier = Decimal(str(rate.get('multiplier', '0')))
    unit = str(rate.get('unit') or '')
    raw = Decimal(str(raw_quantity or 0))
    credits = (raw * multiplier).quantize(CREDIT_QUANTUM, rounding=ROUND_CEILING)
    return credits, multiplier, unit
