"""Shared hostname helpers (safe to import from Django settings)."""

from __future__ import annotations

from urllib.parse import urlparse


def normalize_public_base_domain(value: str | None) -> str:
    """Return hostname[:port] only — no scheme, path, or trailing slash."""
    s = (value or "").strip()
    if not s:
        return ""

    if "://" in s:
        parsed = urlparse(s)
        host = parsed.hostname or ""
        if parsed.port:
            return f"{host}:{parsed.port}".rstrip(".")
        return host.rstrip(".")

    host = s.split("/")[0]
    return host.rstrip(".")


def app_subdomain_on_base(app_domain: str | None, base_domain: str | None) -> str | None:
    """First label of APP_DOMAIN on PUBLIC_BASE_DOMAIN (e.g. mathiverse)."""
    base = normalize_public_base_domain(base_domain)
    app_host = normalize_public_base_domain(app_domain)
    if not base or not app_host:
        return None

    suffix = f'.{base}'
    if not app_host.endswith(suffix):
        return None

    label = app_host[: -len(suffix)]
    if not label or '.' in label:
        return None
    return label
