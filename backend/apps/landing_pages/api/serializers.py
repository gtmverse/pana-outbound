from rest_framework import serializers

from apps.landing_pages.models import LandingPage


class LandingGenerateFromPromptSerializer(serializers.Serializer):
    prompt = serializers.CharField(min_length=10, max_length=2000)
    is_default = serializers.BooleanField(required=False, default=False)


class LandingRefineFromPromptSerializer(serializers.Serializer):
    prompt = serializers.CharField(min_length=3, max_length=2000)


class LandingPageSerializer(serializers.ModelSerializer):
    template_key = serializers.CharField(required=False, write_only=True, allow_blank=True)
    event_name = serializers.SerializerMethodField()

    class Meta:
        model = LandingPage
        fields = (
            "id",
            "workspace",
            "event",
            "event_name",
            "name",
            "description",
            "is_default",
            "status",
            "schema",
            "template_key",
            "created_by",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "workspace",
            "event",
            "created_by",
            "created_at",
            "updated_at",
        )

    def validate_template_key(self, value):
        if not value or not str(value).strip():
            return ""
        from apps.landing_pages.services.landing_templates import BUILTIN_LANDING_TEMPLATES

        key = str(value).strip()
        if key not in BUILTIN_LANDING_TEMPLATES:
            raise serializers.ValidationError(f"Unknown template key: {key}")
        return key

    def get_event_name(self, obj):
        event = getattr(obj, "event", None)
        return getattr(event, "name", None) if event is not None else None

    def validate_is_default(self, value):
        instance = getattr(self, "instance", None)
        if value and instance is not None and getattr(instance, "event_id", None):
            raise serializers.ValidationError(
                "An event landing page cannot be the workspace default template."
            )
        return value

    def validate_schema(self, value):
        if value is None:
            return {}
        if not isinstance(value, dict):
            raise serializers.ValidationError("schema must be an object.")
        return value

    def create(self, validated_data):
        template_key = validated_data.pop("template_key", "") or ""
        schema = validated_data.get("schema")
        if not schema:
            if template_key:
                from apps.landing_pages.services.landing_templates import builtin_landing_schema

                validated_data["schema"] = builtin_landing_schema(template_key)
            else:
                from apps.landing_pages.services import default_landing_schema

                validated_data["schema"] = default_landing_schema()
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop("template_key", None)
        if getattr(instance, "event_id", None):
            validated_data["is_default"] = False
        is_default = validated_data.get("is_default", instance.is_default)
        if is_default:
            LandingPage.objects.filter(
                workspace_id=instance.workspace_id,
                is_default=True,
                event__isnull=True,
            ).exclude(pk=instance.pk).update(is_default=False)
        updated = super().update(instance, validated_data)
        from apps.landing_pages.models import LandingPageStatus
        from apps.landing_pages.services import sync_published_landing_template_to_events

        if getattr(updated, "event_id", None):
            event = updated.event
            if event is not None:
                import copy

                event.landing_document = copy.deepcopy(updated.schema or {})
                event.save(update_fields=["landing_document", "updated_at"])
            return updated

        if updated.status == LandingPageStatus.PUBLISHED:
            sync_published_landing_template_to_events(updated)
        return updated
