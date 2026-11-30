"""Short-lived Redis cache helpers for read-heavy workspace endpoints."""

from django.conf import settings
from django.core.cache import cache


def cache_enabled() -> bool:
    return bool(getattr(settings, "REDIS_AVAILABLE", False))


def get_or_set(key: str, timeout: int, producer):
    """
    Return cached value when Redis is available; otherwise call producer().
    Values must be JSON-serializable (dict, list, str, int, float, bool, None).
    """
    if not cache_enabled():
        return producer()

    cached = cache.get(key)
    if cached is not None:
        return cached

    value = producer()
    try:
        cache.set(key, value, timeout=timeout)
    except Exception:
        pass
    return value


def delete_cache(key: str) -> None:
    if not cache_enabled():
        return
    try:
        cache.delete(key)
    except Exception:
        pass
