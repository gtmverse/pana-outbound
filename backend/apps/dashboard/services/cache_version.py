"""Per-workspace version key so lead changes bust cached dashboard payloads."""

from common.cache_utils import cache_enabled
from django.core.cache import cache

_VERSION_TTL = 86400 * 7


def _version_key(workspace_id) -> str:
    return f"dashboard:ver:{workspace_id}"


def dashboard_cache_version(workspace_id) -> int:
    if not cache_enabled():
        return 0
    return cache.get(_version_key(workspace_id)) or 0


def invalidate_workspace_dashboard_cache(workspace_id) -> None:
    if not cache_enabled():
        return
    version_key = _version_key(workspace_id)
    try:
        cache.incr(version_key)
    except ValueError:
        cache.set(version_key, 1, timeout=_VERSION_TTL)
