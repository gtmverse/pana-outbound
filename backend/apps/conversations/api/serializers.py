from django.utils import timezone
from rest_framework import serializers

from apps.conversations.models import Conversation, ConversationSegment
from apps.conversations.services import card_image, voice_notes
from apps.conversations.services.analysis import field_entries
from apps.conversations.services.demo_prefill import demo_prefill, upcoming_demo
from apps.conversations.services.lead_link import event_mismatch, may_link_lead
from apps.conversations.services.recording_time import valid_timezone
from apps.events.services.event_activity import serialize_activity_actor
from apps.leads.models import Lead


class ConversationSegmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = ConversationSegment
        fields = ["id", "order", "speaker", "speaker_label", "text", "start_ms", "end_ms", "source"]
        read_only_fields = fields


# analysis.lead_fields as the API returns it: every key, always, in this order (Lead field names).
API_LEAD_FIELDS = (
    "first_name", "last_name", "company", "email", "phone", "notes", "job_title", "linkedin_url",
    "event_interest_level", "interested_in", "decision_role", "deal_budget_range", "purchase_timeline",
    "next_follow_up_date", "next_action", "detailed_next_action", "preferred_contact_method",
    "follow_up_reminder", "status", "consent_given", "tags",
    "whatsapp_phone", "website", "city", "state", "country", "industry", "department", "employee_count",
    "meeting_intent", "customer_type", "tech_stack",
)
API_LIST_FIELDS = ("email", "phone", "tags")  # a list of entries, one per address / number / tag
NOTES_SAID_BY = "from_conversation"


def _api_entry(value, said_by="", confidence=None):
    return {"value": value, "said_by": said_by or "", "confidence": confidence}


def _blank(field):
    if field == "consent_given":
        return False
    return None if field in ("employee_count", "next_follow_up_date") else ""


def _first_string(value):
    if isinstance(value, list):
        return next((str(item) for item in value if item not in (None, "")), "")
    return "" if value is None else str(value)


def api_lead_fields(analysis):
    """
    Every API_LEAD_FIELDS key: what the AI heard as {"value", "said_by", "confidence"}, a blank
    entry when nothing was heard; email / phone / tags as lists. notes is the summary and
    event_interest_level the analysis's interest level; status is never the AI's (always blank).
    interested_in is returned as a single string (the first value when multiple were captured).
    """
    analysis = analysis or {}
    stored = analysis.get("lead_fields") or {}
    summary = "" if analysis.get("nothing_to_summarise") else str(analysis.get("summary") or "")
    level = (analysis.get("interest_level") or {}).get("level") or ""
    fields = {}
    for field in API_LEAD_FIELDS:
        entries = [_api_entry(entry.get("value"), entry.get("said_by"), entry.get("confidence"))
                   for entry in field_entries(stored, field)]
        if field in API_LIST_FIELDS:
            fields[field] = entries
        elif field == "notes":
            fields[field] = _api_entry(summary, NOTES_SAID_BY if summary else "")
        elif field == "event_interest_level":
            fields[field] = _api_entry(level)
        elif field == "interested_in":
            chosen = next(
                (_api_entry(first, entry["said_by"], entry["confidence"])
                 for entry in entries if (first := _first_string(entry["value"]))),
                None,
            )
            fields[field] = chosen or _api_entry("")
        elif entries and field != "status":
            fields[field] = entries[0]
        else:
            fields[field] = _api_entry(_blank(field))
    return fields


def captured_value(analysis, *lead_field_keys, contact_key):
    """What the AI heard the visitor say: lead_fields first (joined), then contact_details; "" when nothing."""
    analysis = analysis or {}
    fields = analysis.get("lead_fields") or {}
    parts = [str(next(iter(field_entries(fields, key)), {}).get("value") or "").strip() for key in lead_field_keys]
    joined = " ".join(part for part in parts if part)
    return joined or str((analysis.get("contact_details") or {}).get(contact_key) or "").strip()


class ConversationListSerializer(serializers.ModelSerializer):
    """context["workspace_role"]: the requesting user's workspace role, for can_link_lead."""

    created_by_id = serializers.UUIDField(source="created_by.id", read_only=True, allow_null=True)
    created_by_name = serializers.SerializerMethodField()
    summary = serializers.SerializerMethodField()
    interest_level = serializers.SerializerMethodField()
    event_name = serializers.SerializerMethodField()
    lead_name = serializers.SerializerMethodField()
    lead_company = serializers.SerializerMethodField()
    contact_name = serializers.SerializerMethodField()
    contact_company = serializers.SerializerMethodField()
    event_mismatch = serializers.SerializerMethodField()
    can_link_lead = serializers.SerializerMethodField()
    # The mobile app's names: "" (never null) without a lead / event.
    lead_id = serializers.SerializerMethodField()
    event_id = serializers.SerializerMethodField()
    is_lead_linked = serializers.SerializerMethodField()
    recorded_by = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = [
            "id",
            "lead_id",
            "event_id",
            "is_lead_linked",
            "recorded_by",
            "mode",
            "client_uuid",
            "workspace",
            "event",
            "event_name",
            "lead",
            "lead_name",
            "lead_company",
            "contact_name",
            "contact_company",
            "event_mismatch",
            "can_link_lead",
            "title",
            "status",
            "recorded_at",
            "started_at",
            "ended_at",
            "duration_seconds",
            "speaker_names",
            "speaker_meta",
            "transcript_source",
            "language_code",
            "timezone",
            "summary",
            "interest_level",
            "error_message",
            "created_by_id",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_created_by_name(self, obj):
        return serialize_activity_actor(obj.created_by)["name"]

    def get_lead_id(self, obj):
        return str(obj.lead_id) if obj.lead_id else ""

    def get_event_id(self, obj):
        return str(obj.event_id) if obj.event_id else ""

    def get_is_lead_linked(self, obj):
        return bool(obj.lead_id)

    def get_recorded_by(self, obj):
        """Who recorded it, by name ("" when unknown)."""
        return self.get_created_by_name(obj) or ""

    def get_summary(self, obj):
        return (obj.analysis or {}).get("summary") or ""

    def get_interest_level(self, obj):
        return ((obj.analysis or {}).get("interest_level") or {}).get("level")

    def get_event_name(self, obj):
        return obj.event.name if obj.event_id else None

    def get_lead_name(self, obj):
        if not obj.lead_id:
            return None
        lead = obj.lead
        return lead.display_name or f"{lead.first_name} {lead.last_name}".strip()

    def get_lead_company(self, obj):
        return obj.lead.company if obj.lead_id else None

    def get_contact_name(self, obj):
        """Who the conversation was with, for History: the linked lead, else the name the visitor said."""
        return self.get_lead_name(obj) or captured_value(obj.analysis, "first_name", "last_name", contact_key="name")

    def get_contact_company(self, obj):
        return (self.get_lead_company(obj) or "") or captured_value(obj.analysis, "company", contact_key="company")

    def get_event_mismatch(self, obj):
        return event_mismatch(obj)

    def get_can_link_lead(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return bool(
            not obj.lead_id and user and user.is_authenticated
            and may_link_lead(user, obj, self.context.get("workspace_role"))
        )


class ConversationDetailSerializer(ConversationListSerializer):
    """Adds what the "Book demo" button needs: the lead as the demo form takes it, the pre-fill, an upcoming demo."""

    segments = ConversationSegmentSerializer(many=True, read_only=True)
    analysis = serializers.SerializerMethodField()
    lead_details = serializers.SerializerMethodField()
    demo_prefill = serializers.SerializerMethodField()
    upcoming_demo = serializers.SerializerMethodField()
    card_image = serializers.SerializerMethodField()

    class Meta(ConversationListSerializer.Meta):
        fields = ConversationListSerializer.Meta.fields + [
            "analysis", "segments", "live_segments", "audio_settings", "lead_details", "demo_prefill", "upcoming_demo",
            "card_image",
        ]
        read_only_fields = fields

    def get_card_image(self, obj):
        """{uploaded, scanned, attached}: where the card photo has got to (no link: GET .../card-image/ signs one)."""
        return card_image.summary(obj)

    def get_analysis(self, obj):
        """The stored analysis, with lead_fields in the API's shape (api_lead_fields); null before one exists."""
        if not obj.analysis:
            return obj.analysis
        return {**obj.analysis, "lead_fields": api_lead_fields(obj.analysis)}

    def get_lead_details(self, obj):
        if not obj.lead_id:
            return None
        lead = obj.lead
        event = lead.event if lead.event_id else None
        return {
            "id": str(lead.id),
            "person": str(lead.person_id) if lead.person_id else None,
            "first_name": lead.first_name,
            "last_name": lead.last_name,
            "display_name": lead.display_name,
            "email": lead.email or "",
            "company": lead.company,
            "event": {"id": str(event.id), "name": event.name} if event else None,
        }

    def get_demo_prefill(self, obj):
        return demo_prefill(obj)

    def get_upcoming_demo(self, obj):
        return upcoming_demo(obj.lead_id)


class ConversationSpeakersSerializer(serializers.Serializer):
    """PATCH body: {"speaker_names": {"A": "Person 2", "B": "Person 1"}} — rename or swap speakers."""

    speaker_names = serializers.DictField(
        child=serializers.CharField(max_length=64, trim_whitespace=True),
        allow_empty=False,
    )

    def validate_speaker_names(self, value):
        known = set((self.context["conversation"].speaker_names or {}).keys())
        unknown = sorted(set(value) - known)
        if unknown:
            raise serializers.ValidationError(f"Unknown speaker labels: {', '.join(unknown)}.")
        merged = {**self.context["conversation"].speaker_names, **value}
        names = [name.lower() for name in merged.values()]
        if len(names) != len(set(names)):
            raise serializers.ValidationError("Each speaker needs a different name.")
        return merged


class ConversationLeadSerializer(serializers.Serializer):
    """PATCH body of conversations/<id>/lead/: {"lead_id": "<uuid>"}. Needs context["workspace_id"]."""

    lead_id = serializers.UUIDField()

    def validate_lead_id(self, value):
        lead = Lead.objects.filter(id=value, workspace_id=self.context["workspace_id"]).first()
        if lead is None:
            raise serializers.ValidationError("Lead not found in this workspace.")
        return lead


class CardImagePresignSerializer(serializers.Serializer):
    """POST card-image/presign/ body. The type is checked in card_image.presign_upload."""

    content_type = serializers.CharField(max_length=50)
    filename = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class CardImageConfirmSerializer(serializers.Serializer):
    """POST card-image/confirm/ body: the s3_key the presign returned."""

    s3_key = serializers.CharField(max_length=500)


class CardScanSerializer(serializers.Serializer):
    """POST card-scan/ body: refresh=true reads the card again (and is charged again)."""

    refresh = serializers.BooleanField(required=False, default=False)


MAX_NOTE_MIB = voice_notes.MAX_BYTES // (1024 * 1024)


class VoiceNoteUploadSerializer(serializers.Serializer):
    """Multipart body of voice-notes/upload/ (docs/ai-notetaker.md (A3)). Needs context["workspace_id"]."""

    client_uuid = serializers.UUIDField()
    lead_id = serializers.UUIDField()
    recorded_at = serializers.DateTimeField()
    duration_seconds = serializers.FloatField(
        min_value=0.1,
        max_value=voice_notes.MAX_DURATION_SECONDS + voice_notes.DURATION_SLACK_SECONDS,
        error_messages={"max_value": f"A voice note can be at most {voice_notes.MAX_DURATION_SECONDS} seconds."},
    )
    audio = serializers.FileField(allow_empty_file=False)
    timezone = serializers.CharField(
        required=False, allow_blank=True, max_length=64,
        help_text="IANA timezone of the phone, e.g. Asia/Kolkata; dates said in the note are read in it.",
    )

    def validate_timezone(self, value):
        if value and not valid_timezone(value):
            raise serializers.ValidationError("Unknown timezone. Send an IANA name such as Asia/Kolkata.")
        return valid_timezone(value)

    def validate_audio(self, value):
        if value.size > voice_notes.MAX_BYTES:
            raise serializers.ValidationError(
                f"The file can be at most {MAX_NOTE_MIB} MiB ({voice_notes.MAX_BYTES} bytes)."
            )
        return value

    def validate_recorded_at(self, value):
        if value > timezone.now() + voice_notes.FUTURE_SLACK:
            raise serializers.ValidationError("recorded_at is in the future.")
        return value

    def validate_lead_id(self, value):
        lead = Lead.objects.select_related("event").filter(id=value, workspace_id=self.context["workspace_id"]).first()
        if lead is None:
            raise serializers.ValidationError("Lead not found in this workspace.")
        return lead
