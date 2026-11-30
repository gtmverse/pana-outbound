"""Per-event target ICP helpers (event ICP profile, workspace default, event notes)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from apps.workspaces.models import WorkspaceICPConfig, WorkspaceICPProfile


def normalize_target_icp(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def target_icp_title_hints(text: str) -> list[str]:
    """Extract likely job-title phrases from free-text event ICP."""
    normalized = normalize_target_icp(text)
    if not normalized:
        return []
    parts = re.split(r"[\n,;]+", normalized)
    hints: list[str] = []
    for part in parts:
        cleaned = part.strip()
        if len(cleaned) < 3:
            continue
        hints.append(cleaned)
    return hints[:20]


@dataclass
class EffectiveICP:
    """Merged ICP profile (or legacy config) + event notes used for rule-based scoring."""

    target_job_titles: list[str] = field(default_factory=list)
    target_industry_verticals: list[str] = field(default_factory=list)
    primary_industry: str = ""
    company_size_range: dict = field(default_factory=dict)
    event_target_icp: str = ""
    uses_event_override: bool = False
    uses_workspace_config: bool = False

    # Only filled from an account-level ICP profile.
    icp_profile_id: str = ""
    icp_profile_name: str = ""
    company_types: list[str] = field(default_factory=list)
    target_functions: list[str] = field(default_factory=list)
    target_seniority: list[str] = field(default_factory=list)
    target_locations: list[str] = field(default_factory=list)
    target_technologies: list[str] = field(default_factory=list)
    revenue_range_musd: dict = field(default_factory=dict)


def _dedupe(values) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for value in values or []:
        s = str(value or "").strip()
        if not s or s.lower() in seen:
            continue
        seen.add(s.lower())
        out.append(s)
    return out


def _range(lo, hi) -> dict:
    out = {}
    if lo is not None:
        out["min"] = lo
    if hi is not None:
        out["max"] = hi
    return out


def resolve_icp_profile(workspace, event=None) -> WorkspaceICPProfile | None:
    """The event's chosen ICP profile, else the workspace default (None if neither)."""
    workspace_id = getattr(workspace, "pk", workspace)
    if workspace_id is None and event is not None:
        workspace_id = event.workspace_id
    profile_id = getattr(event, "icp_profile_id", None)
    if profile_id:
        profile = WorkspaceICPProfile.objects.filter(
            pk=profile_id, workspace_id=workspace_id
        ).first()
        if profile:
            return profile
    if workspace_id is None:
        return None
    return WorkspaceICPProfile.objects.filter(
        workspace_id=workspace_id, is_default=True
    ).first()


def _apply_profile(effective: EffectiveICP, profile: WorkspaceICPProfile) -> None:
    industries = _dedupe(profile.industries)
    effective.icp_profile_id = str(profile.pk)
    effective.icp_profile_name = profile.name
    effective.target_job_titles.extend(profile.job_titles or [])
    effective.target_industry_verticals.extend(industries)
    effective.primary_industry = industries[0] if industries else ""
    effective.company_size_range = _range(profile.employees_min, profile.employees_max)
    effective.company_types = _dedupe(profile.company_types)
    effective.target_functions = _dedupe(profile.functions)
    effective.target_seniority = _dedupe(profile.seniority)
    # Where the companies operate; headquarters only when no target locations are set.
    effective.target_locations = _dedupe(
        profile.operating_markets or profile.headquarters
    )
    effective.target_technologies = _dedupe(profile.technologies)
    effective.revenue_range_musd = _range(
        float(profile.revenue_min_musd) if profile.revenue_min_musd is not None else None,
        float(profile.revenue_max_musd) if profile.revenue_max_musd is not None else None,
    )
    # A profile with nothing filled in ("Not defined") scores like no ICP at all.
    effective.uses_workspace_config = any(
        [
            effective.target_job_titles,
            industries,
            effective.company_size_range,
            effective.company_types,
            effective.target_functions,
            effective.target_seniority,
            effective.target_locations,
            effective.target_technologies,
            effective.revenue_range_musd,
        ]
    )


def _apply_legacy_config(effective: EffectiveICP, icp: WorkspaceICPConfig) -> None:
    effective.uses_workspace_config = True
    effective.target_job_titles.extend(list(icp.target_job_titles or []))
    effective.target_industry_verticals.extend(list(icp.target_industry_verticals or []))
    effective.primary_industry = icp.primary_industry or ""
    effective.company_size_range = dict(icp.company_size_range or {})


def resolve_effective_icp(workspace, event=None) -> EffectiveICP:
    effective = EffectiveICP()
    event_text = normalize_target_icp(getattr(event, "target_icp", None))
    if event_text:
        effective.event_target_icp = event_text
        effective.uses_event_override = True
        effective.target_job_titles.extend(target_icp_title_hints(event_text))

    profile = resolve_icp_profile(workspace, event)
    if profile is not None:
        _apply_profile(effective, profile)
    else:
        # Workspaces that never opened ICP profiles (e.g. Olai) keep the legacy config.
        icp = WorkspaceICPConfig.objects.filter(workspace=workspace).first()
        if icp is not None:
            _apply_legacy_config(effective, icp)

    effective.target_job_titles = _dedupe(effective.target_job_titles)
    return effective
