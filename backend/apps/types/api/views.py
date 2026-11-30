# event-management/backend/apps/types/api/views.py
from rest_framework import viewsets, permissions
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.filters import SearchFilter
from rest_framework.pagination import PageNumberPagination
from rest_framework.exceptions import ValidationError
from common.mixins import EventContentPermissionMixin
from apps.types.models import EventType, EventSubType
from apps.workspaces.models import WorkspaceMembership, Workspace
from .serializers import EventTypeSerializer, EventSubTypeSerializer
from django.shortcuts import get_object_or_404
from django.db.models import Q, Count

class TypePagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 200

class EventTypeViewSet(EventContentPermissionMixin, viewsets.ModelViewSet):
    serializer_class = EventTypeSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = TypePagination
    filter_backends = [SearchFilter]
    search_fields = [
        "name",
        "description",
        "created_by__name",
        "created_by__email",
    ]

    def get_queryset(self):
        """Filter types by workspace_id from URL."""
        workspace_id = self.kwargs.get("workspace_id")
        return (
            EventType.objects.filter(is_active=True).filter(
                Q(workspace_id=workspace_id) | Q(is_system_default=True, workspace__isnull=True)
            )
            .select_related("workspace")
            .prefetch_related("subtypes")
            .annotate(event_count=Count("events", distinct=True))
        )

    def perform_create(self, serializer):
        """Set workspace from URL parameter."""
        workspace_id = self.kwargs.get("workspace_id")

        workspace = get_object_or_404(Workspace, id=workspace_id)

        # Verify user is a member of this workspace
        membership = WorkspaceMembership.objects.filter(
            user=self.request.user, workspace=workspace, is_active=True
        ).first()

        if not membership:
            raise ValidationError("You are not a member of this workspace")

        serializer.save(workspace=workspace, created_by=self.request.user)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()

        if instance.is_system_default:
            raise ValidationError("Default type cannot be edited")

        return super().update(request, *args, **kwargs)


    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()

        if instance.is_system_default:
            raise ValidationError("Default type cannot be deleted")

        event_count = instance.events.count()
        if event_count > 0:
            raise ValidationError(
                f"Cannot delete: {event_count} event(s) use this type. "
                "Reassign or remove those events first."
            )

        return super().destroy(request, *args, **kwargs)

class EventSubTypeViewSet(EventContentPermissionMixin, viewsets.ModelViewSet):
    serializer_class = EventSubTypeSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = TypePagination
    filter_backends = [SearchFilter]
    search_fields = [
        "name",
        "description",
        "created_by__name",
        "created_by__email",
    ]

    def get_queryset(self):

        workspace_id = self.kwargs.get(
            'workspace_id'
        )

        return EventSubType.objects.filter(is_active=True).filter(
            Q(workspace_id=workspace_id) | Q(is_system_default=True, workspace__isnull=True)
        ).select_related(
            'workspace'
        ).annotate(event_count=Count("events", distinct=True))

    def perform_create(self, serializer):

        workspace_id = self.kwargs.get(
            'workspace_id'
        )

        workspace = get_object_or_404(
            Workspace,
            id=workspace_id
        )

        membership = WorkspaceMembership.objects.filter(
            user=self.request.user,
            workspace=workspace,
            is_active=True
        ).first()

        if not membership:
            raise ValidationError(
                "You are not a member of this workspace"
            )

        serializer.save(
            workspace=workspace,
            created_by=self.request.user
        )

    def update(self, request, *args, **kwargs):
        instance = self.get_object()

        if instance.is_system_default:
            raise ValidationError("Default subtype cannot be edited")

        return super().update(request, *args, **kwargs)


    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()

        if instance.is_system_default:
            raise ValidationError("Default subtype cannot be deleted")

        event_count = instance.events.count()
        if event_count > 0:
            raise ValidationError(
                f"Cannot delete: {event_count} event(s) use this sub-type. "
                "Reassign or remove those events first."
            )

        return super().destroy(request, *args, **kwargs)
