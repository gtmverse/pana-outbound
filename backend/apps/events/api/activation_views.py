"""API for touchpoint types and event activations."""

from django.db import IntegrityError
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models import Event
from apps.events.models.activation import EventActivation
from apps.events.models.touchpoint_type import TouchpointType
from apps.events.services.activation_metrics import annotate_activation_list_queryset
from apps.events.services.default_touchpoint_types import ensure_default_touchpoint_types
from apps.workspaces.models import Workspace
from common.mixins import WorkspaceMemberMixin, WorkspaceModulePermissionMixin

from .activation_serializers import EventActivationSerializer, TouchpointTypeSerializer


class TouchpointTypeListCreateView(
    WorkspaceModulePermissionMixin, generics.ListCreateAPIView
):
    """GET/POST /v1/{workspace_id}/touchpoint-types/"""

    permission_module = "event"
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = TouchpointTypeSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["workspace_id"] = self.kwargs.get("workspace_id")
        return context

    def get_queryset(self):
        workspace_id = self.kwargs["workspace_id"]
        ensure_default_touchpoint_types(
            get_object_or_404(Workspace, id=workspace_id)
        )
        qs = TouchpointType.objects.filter(workspace_id=workspace_id)
        active = self.request.query_params.get("is_active")
        if active is not None:
            qs = qs.filter(is_active=active.lower() in ("1", "true", "yes"))
        return qs

    def perform_create(self, serializer):
        workspace = get_object_or_404(Workspace, id=self.kwargs["workspace_id"])
        serializer.save(workspace=workspace, is_default=False)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            self.perform_create(serializer)
        except IntegrityError:
            raise ValidationError(
                {
                    "name": [
                        "A touchpoint type with this name already exists in this workspace."
                    ]
                }
            )
        headers = self.get_success_headers(serializer.data)
        return Response(
            serializer.data, status=status.HTTP_201_CREATED, headers=headers
        )


class TouchpointTypeDetailView(
    WorkspaceModulePermissionMixin, generics.RetrieveUpdateDestroyAPIView
):
    """GET/PATCH/DELETE /v1/{workspace_id}/touchpoint-types/{pk}/"""

    permission_module = "event"
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = TouchpointTypeSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["workspace_id"] = self.kwargs.get("workspace_id")
        return context

    def get_queryset(self):
        return TouchpointType.objects.filter(
            workspace_id=self.kwargs["workspace_id"]
        )

    def perform_destroy(self, instance):
        if instance.is_default:
            raise ValidationError(
                {"detail": "Default touchpoint types cannot be deleted. Deactivate instead."}
            )
        if instance.activations.exists():
            raise ValidationError(
                {
                    "detail": "This type is used by activations. Deactivate it instead of deleting."
                }
            )
        instance.delete()


class EventActivationListCreateView(
    WorkspaceModulePermissionMixin, generics.ListCreateAPIView
):
    """GET/POST /v1/{workspace_id}/events/{event_id}/activations/"""

    permission_module = "event"
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventActivationSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["workspace_id"] = self.kwargs.get("workspace_id")
        return context

    def _get_event(self):
        return get_object_or_404(
            Event,
            id=self.kwargs["event_id"],
            workspace_id=self.kwargs["workspace_id"],
        )

    def get_queryset(self):
        ensure_default_touchpoint_types(
            get_object_or_404(Workspace, id=self.kwargs["workspace_id"])
        )
        qs = EventActivation.objects.filter(
            event_id=self.kwargs["event_id"],
            event__workspace_id=self.kwargs["workspace_id"],
        ).select_related("touchpoint_type")
        status_filter = (self.request.query_params.get("status") or "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)
        type_id = (self.request.query_params.get("touchpoint_type") or "").strip()
        if type_id:
            qs = qs.filter(touchpoint_type_id=type_id)
        return annotate_activation_list_queryset(qs)

    def perform_create(self, serializer):
        event = self._get_event()
        ensure_default_touchpoint_types(event.workspace)
        serializer.save(event=event)


class EventActivationDetailView(
    WorkspaceModulePermissionMixin, generics.RetrieveUpdateDestroyAPIView
):
    """GET/PATCH/DELETE /v1/{workspace_id}/events/{event_id}/activations/{pk}/"""

    permission_module = "event"
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventActivationSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["workspace_id"] = self.kwargs.get("workspace_id")
        return context

    def get_queryset(self):
        return (
            EventActivation.objects.filter(
                event_id=self.kwargs["event_id"],
                event__workspace_id=self.kwargs["workspace_id"],
            )
            .select_related("touchpoint_type")
        )


class EventActivationEnsureDefaultsView(WorkspaceMemberMixin, APIView):
    """POST — seed default touchpoint types for the workspace (idempotent)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        self.check_workspace_membership(request)
        workspace = get_object_or_404(Workspace, id=workspace_id)
        rows = ensure_default_touchpoint_types(workspace)
        return Response(
            {
                "count": len(rows),
                "results": TouchpointTypeSerializer(rows, many=True).data,
            }
        )


class EventActivationAttendeesView(WorkspaceModulePermissionMixin, APIView):
    """GET — leads who attended / visited this activity."""

    permission_module = "event"
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id, pk):
        activation = get_object_or_404(
            EventActivation,
            id=pk,
            event_id=event_id,
            event__workspace_id=workspace_id,
        )
        from apps.events.services.activation_attendance import (
            list_activation_attendee_leads,
        )

        try:
            limit = min(int(request.query_params.get("limit", 100)), 200)
        except (TypeError, ValueError):
            limit = 100

        leads = list_activation_attendee_leads(activation.id, limit=limit)
        results = [
            {
                "id": str(lead.id),
                "display_name": lead.display_name
                or f"{lead.first_name} {lead.last_name}".strip(),
                "email": lead.email or "",
                "company": lead.company or "",
                "source": lead.source,
                "slug": lead.slug or "",
                "captured_at": (
                    lead.captured_at.isoformat() if lead.captured_at else None
                ),
            }
            for lead in leads
        ]
        return Response({"count": len(results), "results": results})


class EventActivationLeadStatsView(WorkspaceModulePermissionMixin, APIView):
    """GET — overview chart: activities vs lead counts + multi-activity repeats."""

    permission_module = "event"
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        get_object_or_404(Event, id=event_id, workspace_id=workspace_id)
        from apps.events.services.activation_attendance import (
            event_activation_lead_chart_stats,
        )

        return Response(event_activation_lead_chart_stats(event_id))
