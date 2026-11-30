"""Account-level ICP profiles: defaults, legacy config sync, and domain helpers."""

from __future__ import annotations

import copy
import re
import uuid
from urllib.parse import urlparse

from django.db import transaction

from apps.workspaces.models import WorkspaceICPConfig, WorkspaceICPProfile

DEFAULT_PROFILE_NAME = "Default ICP"

_DOMAIN_RE = re.compile(r"^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$")


def normalize_domain(value) -> str:
    """Return a bare lowercase hostname (no scheme / www / path), or "" if invalid."""
    raw = str(value or "").strip()
    if not raw:
        return ""
    if not re.match(r"^[a-z]+://", raw, re.I):
        raw = f"https://{raw}"
    try:
        host = (urlparse(raw).hostname or "").lower()
    except ValueError:
        return ""
    if host.startswith("www."):
        host = host[4:]
    return host if _DOMAIN_RE.match(host) else ""


def _dedupe(values) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for v in values or []:
        s = str(v or "").strip()
        if not s or s.lower() in seen:
            continue
        seen.add(s.lower())
        out.append(s)
    return out


def profile_fields_from_legacy(config: WorkspaceICPConfig | None) -> dict:
    if config is None:
        return {}
    size = dict(config.company_size_range or {})
    return {
        "industries": _dedupe(
            [config.primary_industry, *(config.target_industry_verticals or [])]
        ),
        "job_titles": _dedupe(config.target_job_titles),
        "employees_min": size.get("min"),
        "employees_max": size.get("max"),
    }


def legacy_fields_from_profile(profile: WorkspaceICPProfile) -> dict:
    size = {}
    if profile.employees_min is not None:
        size["min"] = profile.employees_min
    if profile.employees_max is not None:
        size["max"] = profile.employees_max
    industries = _dedupe(profile.industries)
    return {
        "primary_industry": industries[0] if industries else "",
        "target_industry_verticals": industries,
        "target_job_titles": _dedupe(profile.job_titles),
        "company_size_range": size,
    }


def ensure_default_profile(workspace) -> WorkspaceICPProfile:
    """Return the workspace default profile, creating one from legacy ICP if none exist."""
    with transaction.atomic():
        profiles = WorkspaceICPProfile.objects.select_for_update().filter(
            workspace=workspace
        )
        default = profiles.filter(is_default=True).first()
        if default:
            return default
        first = profiles.order_by("created_at").first()
        if first:
            first.is_default = True
            first.save(update_fields=["is_default", "updated_at"])
            return first
        legacy = WorkspaceICPConfig.objects.filter(workspace=workspace).first()
        return WorkspaceICPProfile.objects.create(
            workspace=workspace,
            is_default=True,
            name=DEFAULT_PROFILE_NAME,
            **profile_fields_from_legacy(legacy),
        )


def get_workspace_profile(workspace_id, profile_id) -> WorkspaceICPProfile | None:
    """The workspace's profile with this id; None for blank, malformed or foreign ids."""
    try:
        pk = uuid.UUID(str(profile_id))
    except (TypeError, ValueError, AttributeError):
        return None
    return WorkspaceICPProfile.objects.filter(workspace_id=workspace_id, pk=pk).first()


def discovery_icp_config(workspace_id, profile: WorkspaceICPProfile | None = None):
    """
    ICP config for Discover ranking and AI search.

    Without a profile this is the workspace config, which already mirrors the
    default ICP. With one, that profile's ICP fields are laid over the workspace
    event preferences (regions, budgets, categories) in an unsaved copy.
    """
    config = WorkspaceICPConfig.objects.filter(workspace_id=workspace_id).first()
    if profile is None or profile.is_default:
        return config
    view = copy.copy(config) if config else WorkspaceICPConfig(workspace_id=workspace_id)
    for key, value in legacy_fields_from_profile(profile).items():
        setattr(view, key, value)
    return view


def sync_legacy_config_from_profile(profile: WorkspaceICPProfile) -> None:
    """Mirror the default profile into WorkspaceICPConfig (used by discovery & scoring)."""
    if not profile.is_default:
        return
    WorkspaceICPConfig.objects.update_or_create(
        workspace_id=profile.workspace_id,
        defaults=legacy_fields_from_profile(profile),
    )


def sync_default_profile_from_legacy(config: WorkspaceICPConfig) -> None:
    """Reflect edits made through the legacy ICP config endpoint onto the default profile."""
    profile = WorkspaceICPProfile.objects.filter(
        workspace_id=config.workspace_id, is_default=True
    ).first()
    if not profile:
        return
    # Event preferences also save through the legacy endpoint; only touch the
    # profile (and its "Last saved" time) when a mirrored ICP field changed.
    changed = []
    for key, value in profile_fields_from_legacy(config).items():
        if getattr(profile, key) != value:
            setattr(profile, key, value)
            changed.append(key)
    if changed:
        profile.save(update_fields=[*changed, "updated_at"])


def set_default_profile(profile: WorkspaceICPProfile) -> WorkspaceICPProfile:
    with transaction.atomic():
        WorkspaceICPProfile.objects.filter(
            workspace_id=profile.workspace_id, is_default=True
        ).exclude(pk=profile.pk).update(is_default=False)
        if not profile.is_default:
            profile.is_default = True
            profile.save(update_fields=["is_default", "updated_at"])
    sync_legacy_config_from_profile(profile)
    return profile


def delete_profile(profile: WorkspaceICPProfile) -> None:
    """Delete a profile; promotes the oldest remaining one if it was the default."""
    with transaction.atomic():
        was_default = profile.is_default
        workspace_id = profile.workspace_id
        profile.delete()
        if was_default:
            nxt = (
                WorkspaceICPProfile.objects.filter(workspace_id=workspace_id)
                .order_by("created_at")
                .first()
            )
            if nxt:
                set_default_profile(nxt)
