import logging
from functools import wraps

from django.conf import settings
from django.core.cache import cache
from django.core.cache.backends.base import InvalidCacheBackendError
from django_ratelimit.decorators import ratelimit
from django_ratelimit.exceptions import Ratelimited

logger = logging.getLogger(__name__)

# Detect working cache for rate limiting (check at import time)
HAS_WORKING_CACHE = False
try:
    cache.set('ratelimit_test', '1', 1)
    cache.get('ratelimit_test')
    HAS_WORKING_CACHE = True
except Exception:
    HAS_WORKING_CACHE = False

_RATE_LIMIT_CACHE_ERRORS: tuple[type[BaseException], ...] = (
    ConnectionError,
    TimeoutError,
    OSError,
    InvalidCacheBackendError,
)
try:
    import redis

    _RATE_LIMIT_CACHE_ERRORS = _RATE_LIMIT_CACHE_ERRORS + (
        redis.exceptions.ConnectionError,
        redis.exceptions.TimeoutError,
    )
except ImportError:
    pass


def _rate_limit_unavailable_response():
    from rest_framework import status as drf_status
    from rest_framework.response import Response

    return Response(
        {'error': 'Service temporarily unavailable'},
        status=drf_status.HTTP_503_SERVICE_UNAVAILABLE,
    )


RATE_LIMITED_MESSAGE = 'Too many attempts. Please wait a few minutes and try again.'


def _rate_limited_response():
    # A plain JsonResponse, not a DRF Response: this may run outside DRF's
    # dispatch (method_decorator on ``dispatch``), where nothing would render it.
    # Without this, django_ratelimit's Ratelimited (a PermissionDenied) became an
    # HTML 403 page, or DRF's "You do not have permission" — neither tells the
    # person they only need to wait.
    from django.http import JsonResponse

    return JsonResponse(
        {'detail': RATE_LIMITED_MESSAGE, 'code': 'rate_limited'},
        status=429,
    )


def safe_ratelimit(*args, **kwargs):
    """Rate limit decorator; fail closed in production when cache is unavailable."""

    def _reject_when_no_cache(func):
        @wraps(func)
        def inner(*func_args, **func_kwargs):
            if not settings.DEBUG:
                logger.error('Rate limiting unavailable (no cache at startup)')
                return _rate_limit_unavailable_response()
            return func(*func_args, **func_kwargs)

        return inner

    if not HAS_WORKING_CACHE:
        return _reject_when_no_cache

    ratelimit_decorator = ratelimit(*args, **kwargs)

    def wrapper(func):
        decorated_func = ratelimit_decorator(func)

        @wraps(func)
        def inner(*func_args, **func_kwargs):
            try:
                return decorated_func(*func_args, **func_kwargs)
            except Ratelimited:
                return _rate_limited_response()
            except _RATE_LIMIT_CACHE_ERRORS as exc:
                if not settings.DEBUG:
                    logger.error(
                        'Rate limiting unavailable (%s), rejecting request',
                        type(exc).__name__,
                    )
                    return _rate_limit_unavailable_response()
                logger.warning(
                    'Rate limiting unavailable (%s), allowing request: %s',
                    type(exc).__name__,
                    str(exc)[:100],
                )
                return func(*func_args, **func_kwargs)

        return inner

    return wrapper


def workspace_member_required(view_func):
    """Require active workspace membership for DRF function views with workspace_id."""
    @wraps(view_func)
    def wrapped(request, workspace_id, *args, **kwargs):
        from apps.workspaces.models import WorkspaceMembership
        from rest_framework.response import Response
        from rest_framework import status

        if not request.user or not request.user.is_authenticated:
            return Response({"detail": "Authentication required."}, status=status.HTTP_401_UNAUTHORIZED)
        if not WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        ).exists():
            return Response(
                {"detail": "You do not have access to this workspace."},
                status=status.HTTP_403_FORBIDDEN,
            )
        return view_func(request, workspace_id, *args, **kwargs)

    return wrapped
