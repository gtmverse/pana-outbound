import re

from rest_framework import serializers
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.iso4217 import is_valid_iso4217, normalize_currency_code
from apps.workspaces.services.slug import validate_workspace_slug, slug_is_taken

_ACCENT_HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


class WorkspaceSerializer(serializers.ModelSerializer):
    created_by_email = serializers.EmailField(source='owner.email', read_only=True)
    logo_url = serializers.SerializerMethodField()
    plan_segment = serializers.SerializerMethodField()
    has_active_subscription = serializers.SerializerMethodField()
    individual_requires_subscription = serializers.SerializerMethodField()

    class Meta:
        model = Workspace
        fields = [
            'id', 'name', 'domain', 'slug', 'subdomain_enabled', 'currency', 'accent_color',
            'logo', 'logo_url', 'owner', 'created_by_email', 'metadata',
            'auto_approve_domain_access_requests', 'domain_access_notify_scope',
            'apollo_reveal_personal_emails', 'apollo_reveal_phone_number',
            # Master switch for WhatsApp sending. It silently blocks every
            # enrolment and send, and used to be changeable only in the database.
            'is_whatsapp_enabled',
            'deletion_scheduled_at',
            'plan_segment',
            'subscription_status',
            'has_active_subscription',
            'individual_requires_subscription',
            'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id',
            'slug',
            'subdomain_enabled',
            'created_at',
            'updated_at',
            'deletion_scheduled_at',
            'plan_segment',
            'subscription_status',
            'has_active_subscription',
            'individual_requires_subscription',
        ]

    def get_plan_segment(self, obj):
        from apps.billing.services.subscription_access import workspace_plan_segment

        return workspace_plan_segment(obj)

    def get_has_active_subscription(self, obj):
        from apps.billing.services.subscription_access import has_active_subscription

        return has_active_subscription(obj)

    def get_individual_requires_subscription(self, obj):
        from apps.billing.services.subscription_access import (
            individual_requires_subscription,
        )

        return individual_requires_subscription(obj)

    def validate_slug(self, value):
        if value in (None, ''):
            return value
        try:
            return validate_workspace_slug(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate(self, attrs):
        slug = attrs.get('slug')
        if slug is None and self.partial:
            return attrs
        if slug:
            ws_id = self.instance.pk if self.instance else None
            if slug_is_taken(slug, exclude_workspace_id=ws_id):
                raise serializers.ValidationError(
                    {'slug': 'This subdomain is already in use.'}
                )
        return attrs

    def update(self, instance, validated_data):
        # Workspace subdomains are not configurable yet — keep disabled.
        validated_data.pop('slug', None)
        validated_data.pop('subdomain_enabled', None)
        return super().update(instance, validated_data)

    def validate_currency(self, value):
        c = normalize_currency_code(value)
        if not is_valid_iso4217(c):
            raise serializers.ValidationError('Invalid ISO 4217 currency code.')
        return c

    def validate_accent_color(self, value):
        if value in (None, ''):
            return None
        if not isinstance(value, str) or not _ACCENT_HEX.match(value.strip()):
            raise serializers.ValidationError(
                'Accent color must be a 7-character hex string like #2563EB.'
            )
        return value.strip()

    def get_logo_url(self, obj):
        if obj.logo:
            return obj.logo.preview_url
        return None


class WorkspaceMembershipSerializer(serializers.ModelSerializer):
    user_email = serializers.SerializerMethodField()
    user_name = serializers.SerializerMethodField()
    user_first_name = serializers.SerializerMethodField()
    user_last_name = serializers.SerializerMethodField()
    user_phone = serializers.SerializerMethodField()
    user_avatar_url = serializers.SerializerMethodField(method_name='get_user_avatar_url')
    workspace_name = serializers.CharField(source='workspace.name', read_only=True)
    workspace_deletion_scheduled_at = serializers.SerializerMethodField()
    invited_by_name = serializers.SerializerMethodField()
    is_pending = serializers.SerializerMethodField()

    class Meta:
        model = WorkspaceMembership
        fields = [
            'id', 'user', 'user_email', 'user_name', 'user_first_name', 'user_last_name',
            'user_phone', 'user_avatar_url', 'workspace', 'workspace_name',
            'workspace_deletion_scheduled_at',
            'role', 'invited_by', 'invited_by_name', 'invite_token', 'invited_email',
            'is_active', 'is_pending', 'joined_at', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_workspace_deletion_scheduled_at(self, obj):
        if obj.workspace.deletion_scheduled_at:
            return obj.workspace.deletion_scheduled_at.isoformat()
        return None
    
    def get_user_email(self, obj):
        """Get email from user or invited_email field."""
        if obj.user:
            return obj.user.email
        return obj.invited_email
    
    def get_user_name(self, obj):
        """Get name from user or derive from email."""
        if obj.user:
            return obj.user.name or obj.user.email.split('@')[0]
        if obj.invited_email:
            return obj.invited_email.split('@')[0]
        return None

    def get_user_first_name(self, obj):
        if not obj.user:
            return ""
        return (obj.user.metadata or {}).get("first_name", "") or ""

    def get_user_last_name(self, obj):
        if not obj.user:
            return ""
        return (obj.user.metadata or {}).get("last_name", "") or ""

    def get_user_phone(self, obj):
        if not obj.user:
            return ""
        return obj.user.phone or ""

    def get_user_avatar_url(self, obj):
        """Get user avatar URL for business card profile round."""
        if not obj.user:
            return None
        metadata = getattr(obj.user, 'metadata', None) or {}
        profile_pic = metadata.get('profile_picture')
        if profile_pic:
            return profile_pic
        google_pic = metadata.get('google_picture')
        if google_pic:
            return google_pic
        return None
    
    def get_invited_by_name(self, obj):
        if obj.invited_by:
            return obj.invited_by.name or obj.invited_by.email
        return None
    
    def get_is_pending(self, obj):
        """Check if this is a pending invitation."""
        return obj.invite_token is not None and not obj.is_active


def _validate_workspace_role(value):
    from apps.roles.permissions_defaults import ROLES

    role = (value or "").strip().lower()
    if role not in ROLES:
        raise serializers.ValidationError("Role must be admin, member or viewer.")
    return role


class WorkspaceMembershipRoleUpdateSerializer(serializers.Serializer):
    """PATCH body for updating a member's workspace role."""

    role = serializers.CharField()

    def validate_role(self, value):
        return _validate_workspace_role(value)


class WorkspaceMembershipAdminUpdateSerializer(serializers.Serializer):
    """PATCH body: role and/or profile fields (admin updating another member)."""

    role = serializers.CharField(required=False)
    first_name = serializers.CharField(required=False, allow_blank=True)

    def validate_role(self, value):
        return _validate_workspace_role(value)

    last_name = serializers.CharField(required=False, allow_blank=True)
    phone = serializers.CharField(required=False, allow_blank=True)
    profile_picture = serializers.URLField(required=False, allow_blank=True)

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError(
                "At least one of role, first_name, last_name, phone, or profile_picture is required."
            )
        return attrs


class InviteSerializer(serializers.Serializer):
    email = serializers.EmailField()
    role = serializers.CharField(default='member')
    workspace_id = serializers.UUIDField()

    def validate_role(self, value):
        return _validate_workspace_role(value)

    def validate_workspace_id(self, value):
        try:
            workspace = Workspace.objects.get(id=value)
            self.context['workspace'] = workspace
        except Workspace.DoesNotExist:
            raise serializers.ValidationError('Workspace not found.')
        return value