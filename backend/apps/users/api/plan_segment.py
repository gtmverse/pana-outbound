# event-management/backend/apps/users/api/plan_segment.py
"""Allow syncing plan_segment during incomplete onboarding (e.g. Google + ?plan=team)."""

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.onboarding.models import OnboardingSession
from apps.users.api.profile import serialize_me
from apps.users.services.plan_segment import (
    PLAN_SEGMENT_INDIVIDUAL,
    ensure_plan_segment,
    get_plan_segment_from_metadata,
    normalize_plan_segment,
    resolve_plan_segment_from_signup,
)
from apps.workspaces.models import WorkspaceMembership


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def plan_segment_sync_view(request):
    """
    Persist plan_segment from signup intent when onboarding is still open.

    Body: { plan_segment?: "individual"|"team", plan?: "team", sales_allow?: bool }

    Idempotent: if onboarding is already complete, returns current me when the
    segment already matches (or is missing and can be backfilled). Only rejects
    attempts to *change* segment after onboarding.
    """
    user = request.user
    session = OnboardingSession.objects.filter(user=user).first()
    onboarding_open = not (session and session.is_completed) and not bool(
        (user.metadata or {}).get("workspace_onboarding_exempt")
    )

    sales_allow = str(request.data.get("sales_allow") or "").lower() in (
        "1",
        "true",
        "yes",
    )
    segment = resolve_plan_segment_from_signup(
        plan=request.data.get("plan"),
        plan_segment=request.data.get("plan_segment"),
        sales_allow=sales_allow,
    )
    # Default to individual when no explicit plan was provided
    if (
        normalize_plan_segment(request.data.get("plan_segment")) is None
        and normalize_plan_segment(request.data.get("plan")) is None
        and not sales_allow
    ):
        segment = PLAN_SEGMENT_INDIVIDUAL

    membership = (
        WorkspaceMembership.objects.filter(user=user, is_active=True)
        .select_related("workspace")
        .first()
    )
    workspace = membership.workspace if membership else None
    workspace_id = request.query_params.get("workspace_id")
    existing = get_plan_segment_from_metadata(user.metadata)

    if not onboarding_open:
        # Locked: no-op / backfill if same or missing; reject only real changes.
        if existing == segment or existing is None:
            ensure_plan_segment(
                user, segment, workspace=workspace, force=existing is None
            )
            return Response(
                serialize_me(user, workspace_id), status=status.HTTP_200_OK
            )
        return Response(
            {
                "error": "Plan segment can only be set during onboarding.",
                "code": "PLAN_SEGMENT_LOCKED",
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    ensure_plan_segment(user, segment, workspace=workspace, force=True)
    return Response(serialize_me(user, workspace_id), status=status.HTTP_200_OK)
