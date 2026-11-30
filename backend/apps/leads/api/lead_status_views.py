from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.leads.models.lead_status import LeadStatus
from apps.leads.services.lead_status_service import (
    count_leads_with_status,
    ensure_workspace_lead_statuses,
    lead_counts_by_status,
    next_order,
    seed_workspace_lead_statuses,
)
from apps.workspaces.models import Workspace
from common.mixins import WorkspaceAdminWriteMixin

from .lead_status_serializers import LeadStatusSerializer


class LeadStatusViewSet(WorkspaceAdminWriteMixin, viewsets.ModelViewSet):
    serializer_class = LeadStatusSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        workspace_id = self.kwargs.get("workspace_id")
        ensure_workspace_lead_statuses(workspace_id)
        qs = LeadStatus.objects.filter(workspace_id=workspace_id)
        if self.action == "list":
            if self.request.query_params.get("include_inactive") != "1":
                qs = qs.filter(is_active=True)
        return qs.select_related("created_by")

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        workspace_id = self.kwargs.get("workspace_id")
        serializer = self.get_serializer(
            queryset,
            many=True,
            context={
                **self.get_serializer_context(),
                "lead_counts_by_status": lead_counts_by_status(workspace_id),
            },
        )
        return Response({"results": serializer.data})

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get("workspace_id")
        workspace = get_object_or_404(Workspace, id=workspace_id)
        extra = {}
        if serializer.validated_data.get("order") is None:
            extra["order"] = next_order(workspace_id)
        serializer.save(
            workspace=workspace,
            created_by=self.request.user,
            **extra,
        )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.is_system:
            raise ValidationError("System statuses cannot be deleted.")
        if instance.is_default:
            raise ValidationError("Cannot delete the default status.")
        count = count_leads_with_status(instance.workspace_id, instance.slug)
        if count > 0:
            raise ValidationError(
                f"Cannot delete: {count} lead(s) use this status. "
                "Deactivate it instead or reassign leads first."
            )
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=["post"], url_path="deactivate")
    def deactivate(self, request, workspace_id=None, pk=None):
        instance = self.get_object()
        if instance.is_default:
            raise ValidationError("Cannot deactivate the default status.")
        instance.is_active = False
        instance.save(update_fields=["is_active", "updated_at"])
        return Response(self.get_serializer(instance).data)
    
    @action(detail=True, methods=["post"], url_path="activate")
    def activate(self, request, workspace_id=None, pk=None):
        instance = self.get_object()
        instance.is_active = True
        instance.save(update_fields=["is_active", "updated_at"])
        return Response(self.get_serializer(instance).data)

    @action(detail=False, methods=["post"], url_path="seed")
    def seed(self, request, workspace_id=None):
        seed_workspace_lead_statuses(
            workspace_id, created_by=request.user
        )
        queryset = self.get_queryset()
        serializer = self.get_serializer(queryset, many=True)
        return Response({"results": serializer.data})
