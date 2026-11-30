from rest_framework import serializers

from apps.developers.constants import WEBHOOK_EVENT_TYPES
from apps.developers.models import WorkspaceAccessToken, WorkspaceWebhook
from apps.developers.services.webhook_delivery import validate_event_types


class WorkspaceAccessTokenSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    created_by_email = serializers.SerializerMethodField()
    created_by_avatar = serializers.SerializerMethodField()

    class Meta:
        model = WorkspaceAccessToken
        fields = [
            'id',
            'name',
            'token_prefix',
            'is_active',
            'last_used_at',
            'created_at',
            'created_by_name',
            'created_by_email',
            'created_by_avatar',
        ]
        read_only_fields = fields

    def get_created_by_name(self, obj):
        user = obj.created_by
        if not user:
            return ''
        return getattr(user, 'name', None) or user.email or str(user.id)

    def get_created_by_email(self, obj):
        user = obj.created_by
        if not user:
            return None
        return user.email

    def get_created_by_avatar(self, obj):
        user = obj.created_by
        if not user:
            return None
        metadata = getattr(user, 'metadata', None) or {}
        for key in ('profile_picture', 'google_picture'):
            url = metadata.get(key)
            if url:
                return str(url).strip()
        return None


class WorkspaceAccessTokenCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)


class WorkspaceAccessTokenCreateResponseSerializer(WorkspaceAccessTokenSerializer):
    token = serializers.CharField(read_only=True)


class WorkspaceWebhookSerializer(serializers.ModelSerializer):
    events = serializers.SerializerMethodField()

    class Meta:
        model = WorkspaceWebhook
        fields = [
            'id',
            'target_url',
            'events',
            'is_active',
            'created_at',
        ]
        read_only_fields = ['id', 'events', 'is_active', 'created_at']

    def get_events(self, obj):
        return list(
            obj.events.order_by('event_type').values_list('event_type', flat=True),
        )


class WorkspaceWebhookWriteSerializer(serializers.Serializer):
    target_url = serializers.URLField(max_length=2048)
    events = serializers.ListField(
        child=serializers.CharField(max_length=64),
        allow_empty=False,
    )

    def validate_events(self, value):
        try:
            return validate_event_types(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc


class WebhookEventTypeSerializer(serializers.Serializer):
    id = serializers.CharField()
    label = serializers.CharField()


def serialize_event_types():
    return [{'id': code, 'label': label} for code, label in WEBHOOK_EVENT_TYPES]
