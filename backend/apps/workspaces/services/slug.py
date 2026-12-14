"""Workspace slug generation (a stable, unique, human-readable identifier)."""

from __future__ import annotations

from django.utils.text import slugify

from apps.workspaces.models import Workspace


def normalize_slug_candidate(value: str) -> str:
    raw = slugify((value or "").strip())[:48]
    return raw.strip("-")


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
    qs = Workspace.objects.filter(slug=slug)
    if exclude_workspace_id:
        qs = qs.exclude(pk=exclude_workspace_id)
    return qs.exists()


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
