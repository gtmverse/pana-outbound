from rest_framework import serializers

from apps.events.models.agenda import (
    EventAgendaDay,
    EventAgendaSession,
    EventSessionSpeaker,
    EventSpeaker,
)


class EventSpeakerSerializer(serializers.ModelSerializer):
    class Meta:
        model = EventSpeaker
        fields = (
            "id",
            "name",
            "company",
            "position",
            "image_url",
            "bio",
            "sort_order",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class EventSessionSpeakerSerializer(serializers.ModelSerializer):
    speaker_id = serializers.UUIDField(source="speaker.id", read_only=True)
    speaker_name = serializers.CharField(source="speaker.name", read_only=True)
    speaker_company = serializers.CharField(source="speaker.company", read_only=True)
    speaker_position = serializers.CharField(source="speaker.position", read_only=True)
    speaker_image_url = serializers.URLField(source="speaker.image_url", read_only=True)
    speaker_bio = serializers.CharField(source="speaker.bio", read_only=True)

    class Meta:
        model = EventSessionSpeaker
        fields = (
            "id",
            "speaker_id",
            "speaker_name",
            "speaker_company",
            "speaker_position",
            "speaker_image_url",
            "speaker_bio",
            "talk_title",
            "sort_order",
        )
        read_only_fields = ("id",)


class EventSessionSpeakerWriteSerializer(serializers.ModelSerializer):
    speaker = serializers.PrimaryKeyRelatedField(
        queryset=EventSpeaker.objects.all(),
    )

    class Meta:
        model = EventSessionSpeaker
        fields = ("speaker", "talk_title", "sort_order")

    def validate_speaker(self, speaker):
        event = self.context.get("event")
        if event and speaker.event_id != event.id:
            raise serializers.ValidationError(
                "Speaker must belong to the same event as the session."
            )
        return speaker


class EventAgendaSessionSerializer(serializers.ModelSerializer):
    speakers = EventSessionSpeakerSerializer(
        source="session_speakers",
        many=True,
        read_only=True,
    )

    class Meta:
        model = EventAgendaSession
        fields = (
            "id",
            "day",
            "title",
            "description",
            "start_time",
            "end_time",
            "location",
            "sort_order",
            "speakers",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def validate(self, attrs):
        event = self.context.get("event")
        day = attrs.get("day", getattr(self.instance, "day", None))
        if event and day and day.event_id != event.id:
            raise serializers.ValidationError(
                {"day": "Day must belong to the same event."}
            )
        start = attrs.get("start_time", getattr(self.instance, "start_time", None))
        end = attrs.get("end_time", getattr(self.instance, "end_time", None))
        if start and end and end <= start:
            raise serializers.ValidationError(
                {"end_time": "End time must be after start time."}
            )
        return attrs


class EventAgendaDaySerializer(serializers.ModelSerializer):
    sessions = EventAgendaSessionSerializer(many=True, read_only=True)

    class Meta:
        model = EventAgendaDay
        fields = (
            "id",
            "label",
            "date",
            "sort_order",
            "sessions",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class EventAgendaOverviewSerializer(serializers.Serializer):
    speakers = EventSpeakerSerializer(many=True)
    days = EventAgendaDaySerializer(many=True)
    unassigned_sessions = EventAgendaSessionSerializer(many=True)
