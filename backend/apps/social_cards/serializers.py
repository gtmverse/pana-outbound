from rest_framework import serializers

from .models import EventSocialCard


class EventSocialCardSerializer(serializers.ModelSerializer):
    event_id = serializers.UUIDField(source="event.id", read_only=True)

    class Meta:
        model = EventSocialCard
        fields = [
            "id",
            "event_id",
            "composition",
            "status",
            "error_message",
            "template_id",
            "variant",
            "content",
            "branding",
            "export_size",
            "prompt",
            "ai_provider",
            "ai_chat_history",
            "preview_image_url",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "event_id",
            "ai_chat_history",
            "created_at",
            "updated_at",
        ]


class SocialCardGenerateSerializer(serializers.Serializer):
    prompt = serializers.CharField(min_length=3, max_length=2000)
    provider = serializers.ChoiceField(
        choices=["openai", "anthropic"],
        required=False,
        allow_blank=True,
    )
    export_size = serializers.ChoiceField(
        choices=["1080x1080", "1080x1920", "1920x1080", "1200x628"],
        required=False,
        default="1080x1080",
    )


class SocialCardRefineSerializer(serializers.Serializer):
    prompt = serializers.CharField(min_length=3, max_length=2000)
    provider = serializers.ChoiceField(
        choices=["openai", "anthropic"],
        required=False,
        allow_blank=True,
    )
