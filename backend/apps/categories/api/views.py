from rest_framework import viewsets, permissions
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from rest_framework.filters import SearchFilter         
from rest_framework.pagination import PageNumberPagination
from django.shortcuts import get_object_or_404
from common.mixins import EventContentPermissionMixin
from apps.categories.models import Category
from apps.workspaces.models import Workspace
from apps.workspaces.models import WorkspaceMembership
from .serializers import CategorySerializer
from django.db.models import Q

class CategoryPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 200

class CategoryViewSet(EventContentPermissionMixin, viewsets.ModelViewSet):
    serializer_class = CategorySerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = CategoryPagination         
    filter_backends = [SearchFilter]          
    search_fields = [                        
        "name",
        "description",
        "created_by__name",
        "created_by__email",
    ]

    def get_queryset(self):
        """Filter categories by workspace_id from URL."""
        workspace_id = self.kwargs.get("workspace_id")
        return (
            Category.objects.filter(is_active=True)
            .filter(Q(workspace_id=workspace_id) | Q(is_system_default=True, workspace__isnull=True))
            .order_by('-is_system_default', 'name')
            .select_related("workspace")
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
            raise ValidationError(
                {"workspace_id": "You are not a member of this workspace"}
            )

        serializer.save(workspace=workspace, created_by=self.request.user)
        from apps.events.services.goals_sync import ensure_objective_for_category

        ensure_objective_for_category(serializer.instance, created_by=self.request.user)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()

        if instance.is_system_default:
            raise ValidationError("Default category cannot be edited")

        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()

        if instance.is_system_default:
            raise ValidationError("Default category cannot be deleted")

        return super().destroy(request, *args, **kwargs)
