from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import serializers

from apps.workspaces.models import Workspace, WorkspaceMembership, WorkspaceICPConfig
from apps.workspaces.services.icp_profiles import sync_default_profile_from_legacy


class WorkspaceICPConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkspaceICPConfig
        fields = [
            "id",
            "primary_industry",
            "target_job_titles",
            "company_size_range",
            "target_industry_verticals",
            "annual_event_budget",
            "per_event_budget_ceiling",
            "acceptable_booth_tiers",
            "lead_volume_target_year",
            "demo_booking_target_year",
            "expected_revenue_per_lead",
            "preferred_regions",
            "attend_global_flagships",
            "preferred_event_categories",
            "past_performance",
            "signal_weight_overrides",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]


def _membership(request, workspace_id):
    return WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()


@api_view(["GET", "PUT", "PATCH"])
@permission_classes([IsAuthenticated])
def workspace_icp_config_view(request, workspace_id):
    membership = _membership(request, workspace_id)
    if not membership:
        return Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )

    if not Workspace.objects.filter(id=workspace_id).exists():
        return Response(
            {"error": "Workspace not found"},
            status=status.HTTP_404_NOT_FOUND,
        )

    config, _ = WorkspaceICPConfig.objects.get_or_create(
        workspace_id=workspace_id,
        defaults={"primary_industry": ""},
    )

    if request.method == "GET":
        return Response(WorkspaceICPConfigSerializer(config).data)

    if membership.role != "admin":
        return Response(
            {"error": "Only workspace admins can update ICP settings"},
            status=status.HTTP_403_FORBIDDEN,
        )

    ser = WorkspaceICPConfigSerializer(
        config,
        data=request.data,
        partial=(request.method == "PATCH"),
    )
    if ser.is_valid():
        config = ser.save()
        sync_default_profile_from_legacy(config)
        # Preferred regions and the default ICP feed every event's ICP scores.
        from apps.pre_event_signals.services.icp_rescore import (
            event_ids_in_workspace,
            queue_icp_rescore,
        )

        queue_icp_rescore(event_ids_in_workspace(workspace_id))
        return Response(ser.data)
    return Response(ser.errors, status=status.HTTP_400_BAD_REQUEST)
