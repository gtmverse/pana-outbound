from rest_framework import serializers
from apps.notifications.models import Notification


class NotificationActorSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    email = serializers.EmailField()


class NotificationSerializer(serializers.ModelSerializer):
    actor = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = [
            'id', 'category', 'verb', 'title', 'description',
            'target_type', 'target_id', 'target_url',
            'is_read', 'read_at', 'is_archived', 'archived_at',
            'group_key', 'group_count',
            'actor', 'created_at', 'updated_at',
        ]
        read_only_fields = fields

    def get_actor(self, obj):
        if obj.actor:
            return {
                'id': str(obj.actor.id),
                'name': obj.actor.name or obj.actor.email,
                'email': obj.actor.email,
            }
        return None
