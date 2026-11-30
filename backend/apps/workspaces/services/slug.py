"""Workspace public subdomain slug generation and validation."""

from __future__ import annotations

import re

from django.conf import settings
from django.utils.text import slugify

from apps.workspaces.models import Workspace
from project.domain_utils import app_subdomain_on_base, normalize_public_base_domain

RESERVED_SLUGS = frozenset(
    {
        "www",
        "app",
        "api",
        "admin",
        "mail",
        "static",
        "assets",
        "help",
        "support",
        "status",
        "blog",
    }
)

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def normalize_slug_candidate(value: str) -> str:
    raw = slugify((value or "").strip())[:48]
    return raw.strip("-")


def validate_workspace_slug(value: str) -> str:
    slug = normalize_slug_candidate(value)
    if len(slug) < 3:
        raise ValueError("Subdomain must be at least 3 characters.")
    if len(slug) > 48:
        raise ValueError("Subdomain must be at most 48 characters.")
    if "--" in slug:
        raise ValueError("Subdomain cannot contain consecutive hyphens.")
    if not SLUG_RE.match(slug):
        raise ValueError(
            "Subdomain may only contain lowercase letters, numbers, and hyphens."
        )
    if slug in RESERVED_SLUGS:
        raise ValueError("This subdomain is reserved.")
    base = normalize_public_base_domain(
        getattr(settings, "PUBLIC_BASE_DOMAIN", None) or ""
    )
    app_sub = app_subdomain_on_base(
        getattr(settings, "APP_DOMAIN", None),
        base,
    )
    if app_sub and slug == app_sub:
        raise ValueError("This subdomain is reserved for the main app.")
    return slug


def generate_unique_workspace_slug(
    name: str,
    *,
    exclude_workspace_id=None,
) -> str:
    base = normalize_slug_candidate(name) or "workspace"
    if len(base) < 3:
        base = f"{base}-ws"[:48]
    candidate = base
    n = 2
    while slug_is_taken(candidate, exclude_workspace_id=exclude_workspace_id):
        suffix = f"-{n}"
        candidate = f"{base[: 48 - len(suffix)]}{suffix}"
        n += 1
    return candidate


def slug_is_taken(slug: str, *, exclude_workspace_id=None) -> bool:
    from apps.workspaces.models import WorkspaceSlugHistory

    qs = Workspace.objects.filter(slug=slug)
    if exclude_workspace_id:
        qs = qs.exclude(pk=exclude_workspace_id)
    if qs.exists():
        return True
    hist = WorkspaceSlugHistory.objects.filter(old_slug=slug)
    if exclude_workspace_id:
        hist = hist.exclude(workspace_id=exclude_workspace_id)
    return hist.exists()


def assign_workspace_slug(workspace: Workspace) -> str:
    if workspace.slug:
        return workspace.slug
    slug = generate_unique_workspace_slug(
        workspace.name,
        exclude_workspace_id=workspace.pk,
    )
    Workspace.objects.filter(pk=workspace.pk).update(slug=slug)
    workspace.slug = slug
    return slug
