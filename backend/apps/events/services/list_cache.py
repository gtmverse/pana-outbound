"""Cache helpers for workspace active-events list (dashboard dropdown)."""

from common.cache_utils import cache_enabled, get_or_set
from django.core.cache import cache

ACTIVE_EVENTS_CACHE_TTL = 60
_VERSION_TTL = 86400 * 7


def _version_key(workspace_id) -> str:
    return f"events:active:ver:{workspace_id}"


def active_events_list_cacheable(request) -> bool:
    """Only cache the simple segment=active list used by the dashboard."""
    if request.query_params.get("segment") != "active":
        return False
    if request.query_params.get("search"):
        return False
    for param in ("category", "event_type", "team_id", "status", "objective", "participation"):
        value = request.query_params.get(param)
        if value and value not in ("all", ""):
            return False
    return True


def active_events_cache_key(workspace_id, request) -> str:
    page = request.query_params.get("page", "1")
    page_size = request.query_params.get("page_size", "20")
    version = cache.get(_version_key(workspace_id)) or 0
    return f"events:active:{workspace_id}:v{version}:p{page}:s{page_size}"


def get_cached_active_events_list(view, request, workspace_id):
    key = active_events_cache_key(workspace_id, request)

    def _build():
        queryset = view.filter_queryset(view.get_queryset())
        page = view.paginate_queryset(queryset)
        if page is not None:
            serializer = view.get_serializer(page, many=True)
            return view.get_paginated_response(serializer.data).data
        serializer = view.get_serializer(queryset, many=True)
        return serializer.data

    return get_or_set(key, ACTIVE_EVENTS_CACHE_TTL, _build)


def invalidate_workspace_active_events_cache(workspace_id) -> None:
    """Bump version so new list requests miss stale paginated payloads."""
    if not cache_enabled():
        return
    version_key = _version_key(workspace_id)
    try:
        cache.incr(version_key)
    except ValueError:
        cache.set(version_key, 1, timeout=_VERSION_TTL)
