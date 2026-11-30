"""Create and update workspaces during signup and onboarding."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation

from django.utils import timezone

from apps.onboarding.models import OnboardingSession
from apps.workspaces.models import Workspace, WorkspaceICPConfig, WorkspaceMembership


def _workspace_metadata_from_session(session: OnboardingSession | None) -> dict:
    if not session:
        return {}
    metadata = {}
    if session.company_industry:
        metadata["industry"] = session.company_industry
    if session.company_website:
        metadata["website"] = session.company_website
    if session.company_logo:
        metadata["logo"] = session.company_logo
    return metadata


def _icp_defaults_from_session(session: OnboardingSession | None) -> dict:
    if not session:
        return {}
    from apps.onboarding.services.onboarding_service import OnboardingService

    annual_budget = None
    expected_revenue = None

    try:
        if session.event_budget:
            annual_budget = Decimal(
                str(session.event_budget).replace("$", "").replace(",", "").strip()
            )
    except (InvalidOperation, ValueError):
        annual_budget = None

    try:
        if session.average_deal_size:
            expected_revenue = Decimal(
                str(session.average_deal_size)
                .replace("$", "")
                .replace(",", "")
                .strip()
            )
    except (InvalidOperation, ValueError):
        expected_revenue = None

    return {
        "primary_industry": session.company_industry or "",
        "target_job_titles": session.target_roles or [],
        "company_size_range": OnboardingService.build_company_size_range(
            session.target_company_sizes
        ),
        "preferred_regions": [session.target_region] if session.target_region else [],
        "annual_event_budget": annual_budget,
        "expected_revenue_per_lead": expected_revenue,
    }


def sync_icp_from_session(workspace: Workspace, session: OnboardingSession | None) -> None:
    """Apply onboarding session ICP/goals fields to workspace ICP config."""
    defaults = _icp_defaults_from_session(session)
    if not defaults:
        return
    WorkspaceICPConfig.objects.update_or_create(
        workspace=workspace,
        defaults=defaults,
    )


def provision_workspace_for_user(
    user,
    company_name: str,
    *,
    session: OnboardingSession | None = None,
    assign_domain_claim: bool = True,
) -> tuple[Workspace | None, bool]:
    """
    Ensure the user has a workspace named ``company_name``.

    Returns ``(workspace, created)``. If the user already has an active
    membership, returns that workspace with ``created=False``.
    """
    company_name = (company_name or "").strip()
    if not company_name:
        return None, False

    existing = (
        WorkspaceMembership.objects.filter(user=user, is_active=True)
        .select_related("workspace")
        .first()
    )
    if existing:
        workspace = existing.workspace
        if session:
            sync_icp_from_session(workspace, session)
        return workspace, False

    metadata = _workspace_metadata_from_session(session)
    workspace = Workspace.objects.create(
        name=company_name,
        owner=user,
        metadata=metadata,
    )
    WorkspaceMembership.objects.create(
        user=user,
        workspace=workspace,
        role="admin",
        is_active=True,
        joined_at=timezone.now(),
    )

    if session:
        sync_icp_from_session(workspace, session)

    if assign_domain_claim:
        from apps.workspaces.services.domain_claim import assign_workspace_domain_claim

        assign_workspace_domain_claim(workspace, user)

    return workspace, True


def resolve_company_name_for_user(user, session: OnboardingSession | None = None) -> str:
    """Company name for provisioning: session → metadata → email suggestion."""
    if session and (session.company_name or "").strip():
        return session.company_name.strip()

    metadata = user.metadata if isinstance(user.metadata, dict) else {}
    company = (metadata.get("company") or "").strip()
    if company:
        return company

    from common.email_domain import suggest_company_name_from_email

    suggested = suggest_company_name_from_email(user.email)
    if suggested:
        return suggested

    base = (user.name or user.email.split("@")[0] or "My").strip()
    return f"{base}'s Workspace"
