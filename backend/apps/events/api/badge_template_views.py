"""My badges: reusable attendee-badge designs for a workspace."""

from rest_framework import permissions, serializers, viewsets

from common.mixins import WorkspaceModulePermissionMixin

from ..models import BadgeTemplate
from ..services.badge_design import sanitize_badge_design


class BadgeTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = BadgeTemplate
        fields = ("id", "name", "design", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_name(self, value):
        name = " ".join(str(value or "").split())[:80]
        if not name:
            raise serializers.ValidationError("Give the badge a name.")
        return name

    def validate_design(self, value):
        if value not in (None, "") and not isinstance(value, dict):
            raise serializers.ValidationError("Badge design must be an object.")
        return sanitize_badge_design(value)


class BadgeTemplateViewSet(WorkspaceModulePermissionMixin, viewsets.ModelViewSet):
    permission_module = "event"
    serializer_class = BadgeTemplateSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        return BadgeTemplate.objects.filter(workspace_id=self.kwargs.get("workspace_id"))

    def perform_create(self, serializer):
        serializer.save(workspace_id=self.kwargs.get("workspace_id"), created_by=self.request.user)
