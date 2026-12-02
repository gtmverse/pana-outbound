from django.core.validators import validate_email
from django.utils.text import slugify
from rest_framework import serializers

from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.users.models import User


class PlatformMeSerializer(serializers.Serializer):
    has_access = serializers.BooleanField()
    role = serializers.CharField(allow_null=True)
    portal_enabled = serializers.BooleanField()
    from_env_bootstrap = serializers.BooleanField(required=False)


class PlatformAdminUserSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="user.email", read_only=True)
    name = serializers.CharField(source="user.name", read_only=True)
    user_id = serializers.UUIDField(source="user.id", read_only=True)
    granted_by_email = serializers.EmailField(
        source="granted_by.email",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = PlatformAdmin
        fields = (
            "id",
            "user_id",
            "email",
            "name",
            "role",
            "is_active",
            "granted_by_email",
            "granted_at",
            "updated_at",
        )
        read_only_fields = fields


class PlatformAdminCreateSerializer(serializers.Serializer):
    email = serializers.EmailField()
    role = serializers.ChoiceField(choices=PlatformAdminRole.choices)

    def validate_email(self, value):
        email = value.strip().lower()
        if not User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError(
                "No user account exists with this email. They must sign up first."
            )
        return email


class PlatformAdminUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformAdmin
        fields = ("role", "is_active")


class PlatformProvisionWorkspaceSerializer(serializers.Serializer):
    workspace_name = serializers.CharField(max_length=255)
    owner_email = serializers.CharField(
        max_length=254,
        required=False,
        allow_blank=True,
        default="",
    )
    plan_segment = serializers.ChoiceField(
        choices=["team", "individual"],
        required=False,
    )

    def validate_workspace_name(self, value):
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Workspace name is required.")
        return name

    def validate_owner_email(self, value):
        email = (value or "").strip().lower()
        if not email:
            return ""
        validate_email(email)
        return email
