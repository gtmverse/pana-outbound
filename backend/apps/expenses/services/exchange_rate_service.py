"""Fetch, cache, and store FX rates (Frankfurter + open.er-api fallback)."""

import logging
from datetime import date, timedelta
from decimal import Decimal

import requests
from django.core.cache import cache

from apps.expenses.models.exchange_rate import ExchangeRate

logger = logging.getLogger(__name__)

FRANKFURTER_URL = "https://api.frankfurter.app"
FALLBACK_URL = "https://open.er-api.com/v6/latest"


def fetch_rate_from_api(from_currency: str, to_currency: str) -> tuple[Decimal | None, str]:
    """Try Frankfurter first, fall back to open.er-api. Returns (rate, source)."""
    from_c = from_currency.upper()
    to_c = to_currency.upper()

    try:
        url = f"{FRANKFURTER_URL}/latest?from={from_c}&to={to_c}"
        response = requests.get(url, timeout=5)
        response.raise_for_status()
        rate = response.json().get("rates", {}).get(to_c)
        if rate is not None:
            return Decimal(str(rate)), "frankfurter"
    except Exception as exc:
        logger.warning("Frankfurter failed for %s/%s: %s", from_c, to_c, exc)

    try:
        url = f"{FALLBACK_URL}/{from_c}"
        response = requests.get(url, timeout=5)
        response.raise_for_status()
        rate = response.json().get("rates", {}).get(to_c)
        if rate is not None:
            return Decimal(str(rate)), "open_er_api"
    except Exception as exc:
        logger.warning("open.er-api fallback failed for %s/%s: %s", from_c, to_c, exc)

    return None, ""


def store_rate(
    from_currency: str,
    to_currency: str,
    rate: Decimal,
    effective_date: date,
    source: str = "frankfurter",
) -> ExchangeRate:
    obj, _ = ExchangeRate.objects.update_or_create(
        from_currency=from_currency.upper(),
        to_currency=to_currency.upper(),
        effective_date=effective_date,
        defaults={"rate": rate, "source": source},
    )
    return obj


def get_rate(
    from_currency: str,
    to_currency: str,
    for_date: date | None = None,
) -> Decimal | None:
    from_c = from_currency.upper()
    to_c = to_currency.upper()

    if from_c == to_c:
        return Decimal("1")

    target_date = for_date or date.today()
    cache_key = f"fx:{from_c}:{to_c}:{target_date.isoformat()}"

    cached = cache.get(cache_key)
    if cached is not None:
        return Decimal(str(cached))

    rate_obj = (
        ExchangeRate.objects.filter(
            from_currency=from_c,
            to_currency=to_c,
            effective_date__gte=target_date - timedelta(days=30),
            effective_date__lte=target_date,
        )
        .order_by("-effective_date")
        .first()
    )

    if rate_obj:
        cache.set(cache_key, float(rate_obj.rate), timeout=86400)
        return rate_obj.rate

    rate, source = fetch_rate_from_api(from_c, to_c)
    if rate is not None:
        store_rate(from_c, to_c, rate, target_date, source=source or "frankfurter")
        cache.set(cache_key, float(rate), timeout=86400)
        return rate

    return None


def convert(
    amount: Decimal,
    from_currency: str,
    to_currency: str,
    for_date: date | None = None,
) -> tuple[Decimal | None, Decimal | None]:
    """Returns (amount_base, rate_used) or (None, None) if rate unavailable."""
    from_c = from_currency.upper()
    to_c = to_currency.upper()

    if from_c == to_c:
        return amount, Decimal("1")

    rate = get_rate(from_c, to_c, for_date)
    if rate is None:
        return None, None

    return (amount * rate).quantize(Decimal("0.01")), rate
