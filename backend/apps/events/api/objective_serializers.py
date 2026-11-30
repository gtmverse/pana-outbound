from rest_framework import serializers

from apps.events.models.objective import EventKeyResult, EventObjective


class EventKeyResultSerializer(serializers.ModelSerializer):
    key = serializers.SerializerMethodField()

    class Meta:
        model = EventKeyResult
        fields = (
            "id",
            "key",
            "slug",
            "name",
            "is_system_default",
            "is_active",
            "sort_order",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "is_system_default", "created_at", "updated_at")

    def get_key(self, obj):
        return obj.goal_key


class EventKeyResultWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = EventKeyResult
        fields = ("name", "sort_order")


class EventObjectiveSerializer(serializers.ModelSerializer):
    key = serializers.SerializerMethodField()
    key_results = EventKeyResultSerializer(many=True, read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = EventObjective
        fields = (
            "id",
            "key",
            "slug",
            "name",
            "description",
            "color",
            "icon",
            "is_system_default",
            "is_active",
            "sort_order",
            "key_results",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "is_system_default",
            "slug",
            "created_at",
            "updated_at",
            "created_by",
            "created_by_name",
        )

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None

    def get_key(self, obj):
        return obj.goal_key


class EventObjectiveWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = EventObjective
        fields = ("name", "description", "color", "icon", "sort_order")

    def validate_name(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Name is required.")

        view = self.context.get("view")
        workspace_id = view.kwargs.get("workspace_id") if view else None
        if workspace_id:
            queryset = EventObjective.objects.filter(
                workspace_id=workspace_id,
                name__iexact=value,
            )
            if self.instance:
                queryset = queryset.exclude(pk=self.instance.pk)
            if queryset.exists():
                raise serializers.ValidationError(
                    "An objective with this name already exists in this workspace."
                )
        return value


class EventObjectiveDetailSerializer(EventObjectiveSerializer):
    key_results = EventKeyResultSerializer(many=True, read_only=True)

    class Meta(EventObjectiveSerializer.Meta):
        pass
