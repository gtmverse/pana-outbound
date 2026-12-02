"""Resolve the ICP used for rule-based lead scoring.

Order: the workspace's default ICP profile (Settings), else the first active
outbound ICP (Apollo targeting), else the legacy WorkspaceICPConfig.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from apps.workspaces.models import WorkspaceICPConfig, WorkspaceICPProfile




@dataclass
class EffectiveICP:
    """Merged ICP profile (or legacy config) used for rule-based scoring."""

    target_job_titles: list[str] = field(default_factory=list)
    target_industry_verticals: list[str] = field(default_factory=list)
    primary_industry: str = ""
    company_size_range: dict = field(default_factory=dict)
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


def resolve_icp_profile(workspace) -> WorkspaceICPProfile | None:
    """The workspace's default ICP profile (None if there is none)."""
    workspace_id = getattr(workspace, "pk", workspace)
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


def _employee_range_from_apollo(ranges) -> dict:
    """["51,200", "201,500"] -> {"min": 51, "max": 500}."""
    lows, highs = [], []
    for item in ranges or []:
        parts = str(item).split(",")
        if len(parts) != 2:
            continue
        try:
            lows.append(int(parts[0]))
        except ValueError:
            pass
        try:
            highs.append(int(parts[1]))
        except ValueError:
            pass
    return _range(min(lows) if lows else None, max(highs) if highs else None)


def _apply_outbound_icp(effective: EffectiveICP, icp) -> None:
    filters = icp.filters or {}
    industries = _dedupe(filters.get("organization_industries"))
    effective.icp_profile_id = str(icp.pk)
    effective.icp_profile_name = icp.name
    effective.target_job_titles.extend(filters.get("person_titles") or [])
    effective.target_industry_verticals.extend(industries)
    effective.primary_industry = industries[0] if industries else ""
    effective.company_size_range = _employee_range_from_apollo(
        filters.get("organization_num_employees_ranges")
    )
    effective.target_seniority = _dedupe(filters.get("person_seniorities"))
    effective.target_locations = _dedupe(
        filters.get("organization_locations") or filters.get("person_locations")
    )
    effective.target_technologies = _dedupe(filters.get("technologies"))
    effective.uses_workspace_config = any(
        [
            effective.target_job_titles,
            industries,
            effective.company_size_range,
            effective.target_seniority,
            effective.target_locations,
            effective.target_technologies,
        ]
    )


def resolve_effective_icp(workspace) -> EffectiveICP:
    effective = EffectiveICP()
    profile = resolve_icp_profile(workspace)
    if profile is not None:
        _apply_profile(effective, profile)
    else:
        from apps.outbound.models import ICP

        workspace_id = getattr(workspace, "pk", workspace)
        outbound_icp = (
            ICP.objects.filter(workspace_id=workspace_id, is_active=True)
            .order_by("created_at")
            .first()
        )
        if outbound_icp is not None:
            _apply_outbound_icp(effective, outbound_icp)
        else:
            icp = WorkspaceICPConfig.objects.filter(workspace=workspace).first()
            if icp is not None:
                _apply_legacy_config(effective, icp)

    effective.target_job_titles = _dedupe(effective.target_job_titles)
    return effective
