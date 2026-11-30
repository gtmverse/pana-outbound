from rest_framework import serializers

from apps.events.services.event_activity import serialize_activity_actor
from apps.leads.models.note import LeadNote
from common.note_mentions import (
    LEAD_NOTE_ATTACHMENT_MODULE,
    normalize_mentioned_user_ids,
    serialize_mentioned_users,
    serialize_note_attachments,
)


class LeadNoteSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    created_by_email = serializers.SerializerMethodField()
    created_by_avatar_url = serializers.SerializerMethodField()
    created_by_id = serializers.UUIDField(
        source="created_by.id",
        read_only=True,
        allow_null=True,
    )
    mentioned_user_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        allow_empty=True,
    )
    mentioned_users = serializers.SerializerMethodField()
    attachments = serializers.SerializerMethodField()

    class Meta:
        model = LeadNote
        fields = [
            "id",
            "lead",
            "body",
            "mentioned_user_ids",
            "mentioned_users",
            "attachments",
            "created_by_id",
            "created_by_name",
            "created_by_email",
            "created_by_avatar_url",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "lead",
            "mentioned_users",
            "attachments",
            "created_by_id",
            "created_by_name",
            "created_by_email",
            "created_by_avatar_url",
            "created_at",
            "updated_at",
        ]

    def _actor(self, obj):
        cached = getattr(obj, "_actor_cache", None)
        if cached is not None:
            return cached
        actor = serialize_activity_actor(obj.created_by)
        obj._actor_cache = actor
        return actor

    def get_created_by_name(self, obj):
        return self._actor(obj)["name"]

    def get_created_by_email(self, obj):
        return self._actor(obj)["email"]

    def get_created_by_avatar_url(self, obj):
        return self._actor(obj)["avatar_url"]

    def get_mentioned_users(self, obj):
        return serialize_mentioned_users(obj.mentioned_user_ids or [])

    def get_attachments(self, obj):
        return serialize_note_attachments(
            module=LEAD_NOTE_ATTACHMENT_MODULE,
            note_id=obj.id,
        )

    def validate_body(self, value):
        return (value or "").strip()

    def validate_mentioned_user_ids(self, value):
        workspace_id = self.context.get("workspace_id")
        if not workspace_id:
            return [str(v) for v in (value or [])]
        try:
            return normalize_mentioned_user_ids(value, workspace_id=workspace_id)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate(self, attrs):
        body = attrs.get("body", "")
        # Allow empty body when client will attach files immediately after create.
        if self.instance is None and not body and not self.initial_data.get("allow_empty"):
            # Still allow empty if mentioned-only? No — require body or allow_empty flag.
            if not attrs.get("mentioned_user_ids") and not self.initial_data.get("has_attachments"):
                raise serializers.ValidationError(
                    {"body": "Note cannot be empty."}
                )
        return attrs
