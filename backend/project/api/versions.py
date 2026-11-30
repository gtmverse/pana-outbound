"""
API version constants and path helpers.

Versioning is URL-prefix based: /api/v1/..., /api/v2/...
Public share URLs (/api/public/...) are intentionally unversioned.
"""

from __future__ import annotations

from django.conf import settings

DEFAULT_SUPPORTED_VERSIONS = ('v1',)
DEFAULT_API_VERSION = 'v1'
PUBLIC_API_PREFIX = '/api/public/'
VERSIONED_API_PREFIX = '/api/'
NON_LEGACY_API_PREFIXES = (
    '/api/v1/',
    '/api/v2/',
    PUBLIC_API_PREFIX,
    '/api/schema',
    '/api/docs',
)


def get_versioning_config() -> dict:
    return getattr(settings, 'API_VERSIONING', {})


def supported_versions() -> tuple[str, ...]:
    cfg = get_versioning_config()
    versions = cfg.get('SUPPORTED_VERSIONS', DEFAULT_SUPPORTED_VERSIONS)
    return tuple(versions)


def default_api_version() -> str:
    cfg = get_versioning_config()
    return cfg.get('DEFAULT_VERSION', DEFAULT_API_VERSION)


def normalize_path(path: str) -> str:
    if not path:
        return '/'
    return path if path.startswith('/') else f'/{path}'


def resolve_api_version(path: str) -> str | None:
    """
    Return 'v1' / 'v2' when path is under a versioned API prefix, else None.
    """
    normalized = normalize_path(path)
    for version in supported_versions():
        prefix = f'/api/{version}/'
        if normalized.startswith(prefix) or normalized == f'/api/{version}':
            return version
    return None


def is_public_api_path(path: str) -> bool:
    return normalize_path(path).startswith(PUBLIC_API_PREFIX)


def is_legacy_unversioned_api_path(path: str) -> bool:
    """
    True for /api/auth/..., /api/users/... (legacy web aliases without /v1/).
    """
    normalized = normalize_path(path)
    if not normalized.startswith(VERSIONED_API_PREFIX):
        return False
    for prefix in NON_LEGACY_API_PREFIXES:
        if normalized.startswith(prefix):
            return False
    return True


def legacy_successor_link(request) -> str:
    """Link header pointing legacy clients at the v1 auth surface."""
    cfg = get_versioning_config()
    successor = cfg.get(
        'LEGACY_SUCCESSOR',
        '/api/v1/users/',
    )
    if successor.startswith('http'):
        return f'<{successor}>; rel="successor-version"'
    base = request.build_absolute_uri('/').rstrip('/')
    return f'<{base}{successor}>; rel="successor-version"'
