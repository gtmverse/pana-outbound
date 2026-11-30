from rest_framework import serializers
from apps.categories.models import Category
from apps.workspaces.serializers.workspace_serializers import WorkspaceSerializer
from django.db.models import Q


class CategorySerializer(serializers.ModelSerializer):
    workspace_name = serializers.CharField(source="workspace.name", read_only=True)
    workspace = serializers.UUIDField(read_only=True)
    created_by_name = serializers.SerializerMethodField()
    is_system_default = serializers.BooleanField(read_only=True)

    class Meta:
        model = Category
        fields = [
            "category_id",
            "name",
            "description",
            "color",
            "icon",
            "is_system_default",
            "workspace",
            "workspace_name",
            "is_active",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "category_id",
            "workspace",
            "created_by",
            "created_at",
            "updated_at",
        ]

    def validate(self, attrs):
        name = attrs.get("name", getattr(self.instance, "name", None))
        workspace_id = self.context["view"].kwargs.get("workspace_id")

        if name and workspace_id:
            queryset = Category.objects.filter(name=name).filter(
                Q(workspace_id=workspace_id) | Q(is_system_default=True)
            )
            if self.instance:
                queryset = queryset.exclude(pk=self.instance.pk)
            if queryset.exists():
                from rest_framework.exceptions import APIException
                from rest_framework import status

                class Conflict(APIException):
                    status_code = status.HTTP_409_CONFLICT
                    default_detail = (
                        "A category with this name already exists in this workspace."
                    )
                    default_code = "conflict"

                raise Conflict()

        return attrs

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None
