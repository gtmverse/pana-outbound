from rest_framework import serializers
from apps.roles.models import Role
from apps.roles.permissions_defaults import ROLES, ROLE_LABELS, get_default_permissions_for_role
from apps.roles.models import Role
import re

ROLE_NAME_REGEX = re.compile(r"^[A-Za-z][A-Za-z\s'-]{1,49}$")

class RoleSerializer(serializers.ModelSerializer):
    workspace_name = serializers.CharField(source='workspace.name', read_only=True)
    workspace = serializers.UUIDField(read_only=True)
    created_by_name = serializers.SerializerMethodField()
    created_by_email = serializers.SerializerMethodField()
    created_by_avatar = serializers.SerializerMethodField()
    label = serializers.SerializerMethodField()
    order = serializers.SerializerMethodField()
    
    class Meta:
        model = Role
        fields = [
            'role_id', 'name', 'label', 'order', 'description', 'workspace', 'workspace_name',
            'permissions', 'is_system_role', 'is_active',
            'created_by', 'created_by_name', 'created_by_email', 'created_by_avatar',
            'created_at', 'updated_at'
        ]
        read_only_fields = ['role_id', 'workspace', 'created_by', 'created_at', 'updated_at']
    
    def get_label(self, obj):
        return ROLE_LABELS.get(obj.name, obj.name.replace('_', ' ').title())

    def get_order(self, obj):
        return ROLES.index(obj.name) if obj.name in ROLES else len(ROLES)

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None

    def get_created_by_email(self, obj):
        if obj.created_by:
            return obj.created_by.email
        return None

    def get_created_by_avatar(self, obj):
        if not obj.created_by:
            return None
        user = obj.created_by
        profile_pic = (user.metadata or {}).get('profile_picture')
        if profile_pic:
            return profile_pic
        return (user.metadata or {}).get('google_picture')

    def create(self, validated_data):
        permissions = validated_data.get('permissions')
        if not isinstance(permissions, dict) or len(permissions.keys()) == 0:
            validated_data['permissions'] = get_default_permissions_for_role(
                validated_data.get('name', '')
            )
        return super().create(validated_data)

    def validate_name(self, value):
        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                "Role name is required."
            )

        if not ROLE_NAME_REGEX.fullmatch(value):
            raise serializers.ValidationError(
                "Role name can contain only letters, spaces, hyphens and apostrophes."
            )

        workspace = self.context.get('workspace')

        queryset = Role.objects.filter(
            workspace=workspace,
            name__iexact=value,
            is_active=True
        )

        if self.instance:
            queryset = queryset.exclude(
                role_id=self.instance.role_id
            )

        if queryset.exists():
            raise serializers.ValidationError(
                f'Role "{value}" already exists'
            )

        return value

