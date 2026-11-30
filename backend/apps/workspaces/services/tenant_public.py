"""Tenant isolation helpers for unauthenticated public API views."""

from __future__ import annotations

import re

from django.conf import settings
from django.http import Http404

from project.domain_utils import app_subdomain_on_base, normalize_public_base_domain


def _share_base_domain() -> str:
    share = normalize_public_base_domain(
        getattr(settings, "SHARE_DOMAIN", None) or ""
    )
    if share:
        return share
    return normalize_public_base_domain(
        getattr(settings, "PUBLIC_BASE_DOMAIN", None) or ""
    )


def _slug_from_tenant_origin(origin: str | None) -> str | None:
    if not origin:
        return None
    base = _share_base_domain()
    if not base:
        return None
    pattern = rf"^https://([\w-]+)\.{re.escape(base)}$"
    match = re.match(pattern, origin.rstrip("/"))
    if not match:
        return None

    slug = match.group(1)
    app_sub = app_subdomain_on_base(
        getattr(settings, "APP_DOMAIN", None),
        base,
    )
    if app_sub and slug == app_sub:
        return None
    return slug


def _workspace_from_custom_origin(origin: str | None):
    if not origin:
        return None
    from urllib.parse import urlparse

    from apps.workspaces.services.public_host import resolve_workspace_by_hostname

    parsed = urlparse(origin.rstrip("/"))
    hostname = (parsed.hostname or "").lower()
    if not hostname:
        return None
    try:
        record = resolve_workspace_by_hostname(hostname)
    except ValueError:
        return None
    return record.workspace if record else None


def extract_slug_from_origin(origin: str | None) -> str | None:
    return _slug_from_tenant_origin(origin)


def extract_tenant_slug_from_request(request) -> str | None:
    slug = _slug_from_tenant_origin(request.META.get("HTTP_ORIGIN"))
    if slug:
        return slug
    referer = (request.META.get("HTTP_REFERER") or "").strip()
    if not referer:
        return None
    from urllib.parse import urlparse

    parsed = urlparse(referer)
    if not parsed.scheme or not parsed.netloc:
        return None
    return _slug_from_tenant_origin(f"{parsed.scheme}://{parsed.netloc}")


def assert_public_resource_tenant(request, workspace) -> None:
    """
    When the browser sends a tenant subdomain Origin, ensure the resource
    belongs to that workspace. No-op for main app origin / missing Origin.
    """
    origin = request.META.get("HTTP_ORIGIN")
    custom_ws = _workspace_from_custom_origin(origin)
    if custom_ws and str(custom_ws.id) != str(workspace.id):
        raise Http404

    slug = extract_tenant_slug_from_request(request)
    if not slug:
        return
    ws_slug = getattr(workspace, "slug", None)
    if ws_slug and ws_slug == slug:
        return
    from apps.workspaces.models import WorkspaceSlugHistory

    if WorkspaceSlugHistory.objects.filter(
        workspace=workspace,
        old_slug=slug,
    ).exists():
        return
    raise Http404
