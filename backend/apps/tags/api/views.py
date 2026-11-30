# event-management/backend/apps/tags/api/views.py
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import viewsets, permissions
from rest_framework.filters import SearchFilter         
from rest_framework.pagination import PageNumberPagination
from rest_framework.exceptions import ValidationError
from common.mixins import EventContentPermissionMixin
from apps.tags.models import Tag
from apps.workspaces.models import Workspace, WorkspaceMembership
from .serializers import TagSerializer

class TagPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 200

class TagViewSet(EventContentPermissionMixin, viewsets.ModelViewSet):
    serializer_class = TagSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = TagPagination         
    filter_backends = [SearchFilter]          
    search_fields = [                        
        "title",
        "description",
        "team__name",
        "created_by__name",
        "created_by__email",
    ]


    def get_queryset(self):
        workspace_id = self.kwargs.get("workspace_id")

        qs = (
            Tag.objects.filter(
                Q(workspace_id=workspace_id) |
                Q(is_system_default=True, workspace__isnull=True)
            )
            .order_by('-is_system_default', '-created_at')
            .select_related("workspace", "team", "created_by")
        )

        team_id = self.request.query_params.get("team_id")

        if team_id and team_id != "all":
            qs = qs.filter(
                Q(team_id=team_id) |
                Q(is_system_default=True)
            )

        return qs.distinct()

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get("workspace_id")

        workspace = get_object_or_404(Workspace, id=workspace_id)

        membership = WorkspaceMembership.objects.filter(
            user=self.request.user,
            workspace=workspace,
            is_active=True,
        ).first()

        if not membership:
            raise ValidationError({
                "workspace_id": "You are not a member of this workspace"
            })

        serializer.save(
            workspace=workspace,
            created_by=self.request.user
        )

    def update(self, request, *args, **kwargs):
        instance = self.get_object()

        if instance.is_system_default:
            raise ValidationError("Default tag cannot be edited")

        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()

        if instance.is_system_default:
            raise ValidationError("Default tag cannot be deleted")

        return super().destroy(request, *args, **kwargs)