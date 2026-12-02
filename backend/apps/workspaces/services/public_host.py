"""Custom public hostname helpers for workspace share surfaces."""

from __future__ import annotations

import re
import secrets
from typing import TYPE_CHECKING
from urllib.parse import urlparse

from django.conf import settings
from django.utils import timezone

from project.domain_utils import normalize_public_base_domain

if TYPE_CHECKING:
    from apps.workspaces.models import Workspace
    from apps.workspaces.models.workspace_public_host import WorkspacePublicHost

_HOSTNAME_RE = re.compile(
    r"^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z]{2,63}$"
)



def origin_for_public_host(host: str) -> str:
    """Build an origin from hostname[:port] or a full URL."""
    raw = (host or "").strip().rstrip("/")
    if not raw:
        return ""
    if raw.startswith(("http://", "https://")):
        return raw
    if raw.startswith("localhost") or raw.startswith("127.0.0.1"):
        return f"http://{raw}"
    return f"https://{raw}"


def get_public_share_base_url() -> str:
    """Global share origin from SHARE_DOMAIN / PUBLIC_BASE_DOMAIN, else the local share app."""
    share = (getattr(settings, "SHARE_DOMAIN", None) or "").strip()
    if share:
        return origin_for_public_host(share)
    public = (getattr(settings, "PUBLIC_BASE_DOMAIN", None) or "").strip()
    if public:
        return origin_for_public_host(public)
    return "http://localhost:3001"

def normalize_hostname(raw: str) -> str:
    value = (raw or "").strip().lower()
    if not value:
        raise ValueError("Hostname is required.")

    if "://" in value:
        parsed = urlparse(value)
        value = (parsed.hostname or "").lower()

    value = value.rstrip(".")
    if value.startswith("www."):
        value = value[4:]

    if not _HOSTNAME_RE.match(value):
        raise ValueError(
            "Enter a valid hostname like forms.yourcompany.com (no https:// or paths)."
        )

    return value


def get_share_platform_domain() -> str:
    """Platform share domain (e.g. share.mathiverse.gridapps.in)."""
    share = normalize_public_base_domain(
        getattr(settings, "SHARE_DOMAIN", None) or ""
    )
    if share:
        return share
    return normalize_public_base_domain(
        getattr(settings, "PUBLIC_BASE_DOMAIN", None) or ""
    )


def get_share_cname_target() -> str:
    configured = normalize_public_base_domain(
        getattr(settings, "SHARE_CNAME_TARGET", None) or ""
    )
    if configured:
        return configured
    return get_share_platform_domain()


def build_platform_subdomain_url(workspace: Workspace, path: str = "") -> str | None:
    base = get_share_platform_domain()
    slug = getattr(workspace, "slug", None)
    enabled = getattr(workspace, "subdomain_enabled", False)
    if not base or not slug or not enabled:
        return None
    origin = f"https://{slug}.{base}"
    return f"{origin}{path}" if path else origin


def get_active_public_host(
    workspace: Workspace,
    service_type: str,
) -> WorkspacePublicHost | None:
    from apps.workspaces.models.workspace_public_host import (
        PublicHostServiceType,
        PublicHostStatus,
        WorkspacePublicHost,
    )

    for st in (service_type, PublicHostServiceType.SHARE):
        host = (
            WorkspacePublicHost.objects.filter(
                workspace=workspace,
                service_type=st,
                status=PublicHostStatus.ACTIVE,
                is_primary=True,
            )
            .order_by("-verified_at", "-updated_at")
            .first()
        )
        if host:
            return host

    return (
        WorkspacePublicHost.objects.filter(
            workspace=workspace,
            service_type=service_type,
            status=PublicHostStatus.ACTIVE,
        )
        .order_by("-is_primary", "-verified_at", "-updated_at")
        .first()
    )


def get_workspace_share_base_url(workspace: Workspace | None) -> str:
    """
    Share app origin for workspace-aware public links.

    Priority: active custom hostname → platform subdomain → global share domain.
    """
    if workspace:
        host = get_active_public_host(workspace, "share")
        if host:
            return f"https://{host.hostname}"
        platform = build_platform_subdomain_url(workspace)
        if platform:
            return platform.rstrip("/")

    return get_public_share_base_url()


def get_workspace_public_origin(
    workspace: Workspace,
    service_type: str = "share",
) -> str:
    host = get_active_public_host(workspace, service_type)
    if host:
        return f"https://{host.hostname}"

    platform = build_platform_subdomain_url(workspace)
    if platform:
        return platform.rstrip("/")

    # Only use the share stack when SHARE_DOMAIN / PUBLIC_BASE_DOMAIN is configured.
    # get_public_share_base_url() may otherwise fall through to API_BASE_URL.
    share_configured = bool(
        (getattr(settings, "SHARE_DOMAIN", None) or "").strip()
        or (getattr(settings, "PUBLIC_BASE_DOMAIN", None) or "").strip()
    )
    if share_configured:
        share_base = get_public_share_base_url()
        if share_base:
            return share_base.rstrip("/")

    app_domain = (getattr(settings, "APP_DOMAIN", None) or "http://localhost:3000").strip()
    return origin_for_public_host(app_domain) or "http://localhost:3000"


def resolve_workspace_by_hostname(hostname: str):
    from apps.workspaces.models.workspace_public_host import (
        PublicHostStatus,
        WorkspacePublicHost,
    )

    normalized = normalize_hostname(hostname)
    return (
        WorkspacePublicHost.objects.select_related("workspace")
        .filter(hostname=normalized, status=PublicHostStatus.ACTIVE)
        .first()
    )


def dns_instructions_for_host(host: WorkspacePublicHost) -> dict:
    cname_target = get_share_cname_target()
    return {
        "hostname": host.hostname,
        "cname_host": host.hostname.split(".")[0]
        if host.hostname.count(".") >= 1
        else host.hostname,
        "cname_target": cname_target,
        "txt_host": f"_mathiverse-verify.{host.hostname}",
        "txt_value": host.verification_token,
        "vercel_note": (
            "Add this domain in your Vercel project (share app) or point a CNAME "
            f"to {cname_target}."
        ),
    }


def mark_host_active(host: WorkspacePublicHost) -> WorkspacePublicHost:
    from apps.workspaces.models.workspace_public_host import PublicHostStatus

    host.status = PublicHostStatus.ACTIVE
    host.verified_at = timezone.now()
    host.last_error = ""
    host.save(
        update_fields=["status", "verified_at", "last_error", "updated_at"],
    )
    return host


def regenerate_verification_token(host: WorkspacePublicHost) -> WorkspacePublicHost:
    host.verification_token = secrets.token_urlsafe(24)[:48]
    host.save(update_fields=["verification_token", "updated_at"])
    return host
