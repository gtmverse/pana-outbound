# event-management/backend/apps/leads/serializers/lead_serializer.py
from django.utils import timezone
from rest_framework import serializers
from ..models.lead import Lead
from ..models.person import Person
from ..models.booking import DemoBooking
from ..models.asset_group import LeadAssetGroup
from ..models.workspace_contact import WorkspaceContact
from ..models.card_scan import LeadCardScanBatch, LeadCardScanItem
from apps.events.models import Event
from django.contrib.auth import get_user_model
from apps.leads.services.lead_assignee import (
    ASSIGNEE_VALIDATION_MESSAGE,
    active_workspace_member_queryset,
    resolve_workspace_assignee_user_id,
)
from apps.leads.services.lead_status_service import (
    get_default_status_slug,
    validate_lead_status_slug,
)
from apps.leads.validators import (
    normalize_lead_website,
    validate_company,
    validate_job_title,
    validate_name,
)
from apps.leads.services.lead_photo_fields import (
    apply_incoming_photo_url,
    resolve_incoming_photo_url,
)
from apps.leads.services.lead_qualification import (
    apply_decision_role_attrs,
    coerce_incoming_choice_fields,
    normalize_decision_role,
    normalize_interested_in,
)
from apps.leads.qualification_choices import DECISION_ROLE_CHOICES
from apps.leads.follow_up_choices import (
    DETAILED_NEXT_ACTION_MAX_LENGTH,
    FOLLOW_UP_REMINDER_CHOICES,
    NEXT_ACTION_CHOICES,
)
from apps.leads.services.lead_follow_up import (
    normalize_detailed_next_action,
    normalize_follow_up_reminder,
    normalize_next_action,
)
from apps.leads.lifecycle_choices import (
    PANA_LIFECYCLE_ORDER,
    normalize_pana_lifecycle_stage,
)

User = get_user_model()

class InterestedInField(serializers.Field):
    """Accept list or legacy single-string interested_in values."""

    def to_representation(self, value):
        return normalize_interested_in(value)

    def to_internal_value(self, data):
        return normalize_interested_in(data)


class EventMinimalSerializer(serializers.ModelSerializer):
    """Minimal event serializer for embedding in leads"""
    class Meta:
        model = Event
        fields = [
            'id', 'name', 'start_date', 'end_date', 'venue_name', 'address',
            'city', 'state', 'country', 'category', 'team',
        ]

class UserMinimalSerializer(serializers.ModelSerializer):
    """Minimal user serializer for assigned_to / captured_by fields."""
    avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'email', 'name', 'avatar_url']

    def get_avatar_url(self, obj):
        from apps.events.services.event_activity import user_avatar_url
        if not obj:
            return None
        return user_avatar_url(obj)

class PersonSerializer(serializers.ModelSerializer):
    class Meta:
        model = Person
        fields = '__all__'


class WorkspaceContactSerializer(serializers.ModelSerializer):
    owner = UserMinimalSerializer(read_only=True)

    class Meta:
        model = WorkspaceContact
        fields = [
            "id",
            "contact_origin",
            "acquisition_source",
            "pana_lifecycle_stage",
            "crm_lifecycle_stage",
            "lifecycle_updated_source",
            "lifecycle_updated_at",
            "owner",
            "demo_booked_date",
            "demo_attended_date",
            "deal_created_date",
            "closed_won_date",
            "pipeline_value",
            "closed_revenue",
            "deal_stage",
            "deal_outcome",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class WorkspaceMemberAssigneeField(serializers.PrimaryKeyRelatedField):
    """Accept workspace member user id or membership id (mobile compatibility)."""

    def __init__(self, **kwargs):
        kwargs.setdefault("source", "assigned_to")
        kwargs.setdefault("required", False)
        kwargs.setdefault("allow_null", True)
        super().__init__(queryset=User.objects.none(), **kwargs)

    def bind(self, field_name, parent):
        super().bind(field_name, parent)
        workspace_id = parent.context.get("workspace_id")
        if workspace_id:
            member_ids = active_workspace_member_queryset(workspace_id).values_list(
                "user_id", flat=True
            )
            self.queryset = User.objects.filter(id__in=member_ids)

    def to_internal_value(self, data):
        if data in (None, ""):
            return None
        workspace_id = self.parent.context.get("workspace_id") if self.parent else None
        if workspace_id:
            resolved = resolve_workspace_assignee_user_id(workspace_id, data)
            if resolved:
                data = resolved
        try:
            return super().to_internal_value(data)
        except serializers.ValidationError as exc:
            raise serializers.ValidationError(
                ASSIGNEE_VALIDATION_MESSAGE
            ) from exc


class LeadChoiceFieldMixin:
    """Coerce empty mobile choice values before DRF field validation."""

    def to_internal_value(self, data):
        return super().to_internal_value(coerce_incoming_choice_fields(data))


def _stamp_consent_at(attrs, instance):
    """Keep `consent_at` in step with `consent_given` when only the flag is sent.

    The lead form and the list's consent toggle send just the flag, so without
    this a manually recorded consent would have no date.
    """
    if 'consent_given' not in attrs or 'consent_at' in attrs:
        return
    given = bool(attrs['consent_given'])
    was_given = bool(instance.consent_given) if instance else False
    if given and not was_given:
        attrs['consent_at'] = timezone.now()
    elif was_given and not given:
        attrs['consent_at'] = None


def _normalize_follow_up_attrs(attrs):
    """
    Keep the follow-up's time flag and zone in step with its date.

    A date sent without `follow_up_has_time` is date-only (mobile and older
    clients send dates only). A cleared follow-up clears both. An unknown zone
    name is dropped, so reminders fall back to the event or default zone.
    """
    from apps.leads.services.lead_follow_up_schedule import is_valid_timezone

    if 'follow_up_timezone' in attrs:
        name = (attrs.get('follow_up_timezone') or '').strip()
        attrs['follow_up_timezone'] = name if is_valid_timezone(name) else ''
    if 'next_follow_up_date' not in attrs:
        return
    if attrs['next_follow_up_date'] is None:
        attrs['follow_up_has_time'] = False
        attrs['follow_up_timezone'] = ''
        return
    attrs.setdefault('follow_up_has_time', False)
    attrs.setdefault('follow_up_timezone', '')


def _validate_lead_identity_update(attrs, instance):
    """
    Name (Display Name, else First + Last) + Company identify a lead: an edit
    may not clear a company the lead has, nor rename it onto another lead's
    identity.
    """
    identity_fields = ('display_name', 'first_name', 'last_name', 'company')
    if not instance or not any(field in attrs for field in identity_fields):
        return
    from apps.leads.services.lead_dedup import (
        clean_identity_value,
        find_lead_by_identity,
        identity_name_of,
        lead_identity_key,
        lead_identity_name,
    )

    if 'company' in attrs:
        attrs['company'] = clean_identity_value(attrs['company'])
        if not attrs['company'] and (instance.company or '').strip():
            raise serializers.ValidationError({'company': 'Company is required.'})
    for field in ('display_name', 'first_name'):
        if field in attrs:
            attrs[field] = clean_identity_value(attrs[field])

    name = lead_identity_name(
        attrs.get('display_name', instance.display_name),
        attrs.get('first_name', instance.first_name),
        attrs.get('last_name', instance.last_name),
    )
    company = attrs.get('company', instance.company)
    new_key = lead_identity_key(name, company)
    if not new_key or new_key == lead_identity_key(identity_name_of(instance), instance.company):
        return
    other = find_lead_by_identity(
        instance.workspace_id,
        name,
        company,
        exclude_lead_id=instance.id,
    )
    if other:
        raise serializers.ValidationError({
            'company': (
                'Another lead already has this name and company '
                f'({other.display_name or other.first_name}).'
            ),
            'code': 'duplicate_lead',
            'existing_lead_id': str(other.id),
        })


def _validate_lead_team_workspace(attrs, instance, workspace_id):
    if not workspace_id:
        return
    team = attrs.get('team')
    if team is None and instance:
        team = instance.team
    event = attrs.get('event')
    if event is None and instance:
        event = instance.event
    if team:
        if str(team.workspace_id) != str(workspace_id):
            raise serializers.ValidationError(
                {'team': 'Sub-team must belong to this workspace.'}
            )
        if event and str(event.workspace_id) != str(team.workspace_id):
            raise serializers.ValidationError(
                {'team': 'Sub-team must match the event workspace.'}
            )


class LeadSerializer(LeadChoiceFieldMixin, serializers.ModelSerializer):
    team_name = serializers.CharField(
        source='team.name', read_only=True, allow_null=True
    )
    event = EventMinimalSerializer(read_only=True, allow_null=True)
    assigned_to = UserMinimalSerializer(read_only=True)
    captured_by = UserMinimalSerializer(read_only=True)
    activations_attended = serializers.SerializerMethodField()
    contact = serializers.SerializerMethodField()
    notes_count = serializers.SerializerMethodField()
    latest_note = serializers.SerializerMethodField()
    # WorkspaceContact field — writable on lead PATCH for manual lifecycle edits.
    # CharField so legacy "pipeline" can be accepted and normalized to "opportunity".
    pana_lifecycle_stage = serializers.CharField(
        required=False,
        allow_null=True,
        allow_blank=True,
        write_only=True,
    )
    # CharField so OCR/mobile can send scheme-less or dirty URLs; we normalize.
    website = serializers.CharField(
        required=False, allow_blank=True, max_length=500
    )
    photo_url = serializers.URLField(
        required=False,
        allow_blank=True,
        write_only=True,
        help_text="Same key as POST /leads/enrich/; maps to stored profile image.",
    )
    assigned_to_id = WorkspaceMemberAssigneeField(write_only=True)
    event_id = serializers.PrimaryKeyRelatedField(
        queryset=Event.objects.all(),
        source='event',
        write_only=True,
        required=False,
        allow_null=True
    )
    interested_in = InterestedInField(required=False)
    decision_role = serializers.ChoiceField(
        choices=DECISION_ROLE_CHOICES,
        required=False,
        allow_blank=True,
    )
    next_action = serializers.ChoiceField(
        choices=NEXT_ACTION_CHOICES,
        required=False,
        allow_blank=True,
    )
    follow_up_reminder = serializers.ChoiceField(
        choices=FOLLOW_UP_REMINDER_CHOICES,
        required=False,
        allow_blank=True,
    )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        workspace_id = self.context.get('workspace_id')
        if workspace_id:
            if 'event_id' in self.fields:
                self.fields['event_id'].queryset = Event.objects.filter(workspace_id=workspace_id)

    class Meta:
        model = Lead
        fields = '__all__'
        extra_kwargs = {
            'workspace': {'read_only': True},
            'workspace_assignment_source': {'read_only': True},
            'icp_match_score': {'read_only': True},
            'icp_match_breakdown': {'read_only': True},
            'ai_lead_score': {'read_only': True},
            'ai_lead_breakdown': {'read_only': True},
            'event_lead_source': {'read_only': True},
            'first_capture_method': {'read_only': True},
            'first_activity_source': {'read_only': True},
            'first_source_channel': {'read_only': True},
            'first_source_medium': {'read_only': True},
            'first_source_platform': {'read_only': True},
            'first_campaign': {'read_only': True},
            'first_event_phase': {'read_only': True},
            'first_touch_at': {'read_only': True},
            'follow_up_scheduled_at': {'read_only': True},
        }

    def validate_first_name(self, value):
        return validate_name(value, "First name")

    def validate_last_name(self, value):
        return validate_name(value, "Last name")

    def validate_company(self, value):
        return validate_company(value)

    def validate_job_title(self, value):
        return validate_job_title(value)

    def validate_website(self, value):
        return normalize_lead_website(value)

    def validate_lead_score(self, value):
        if value is not None and (value < 0 or value > 100):
            raise serializers.ValidationError(
                "Lead score must be between 0 and 100."
            )
        return value

    def validate_interested_in(self, value):
        return normalize_interested_in(value)

    def validate_decision_role(self, value):
        return normalize_decision_role(value)

    def validate_next_action(self, value):
        return normalize_next_action(value)

    def validate_follow_up_reminder(self, value):
        return normalize_follow_up_reminder(value)

    def validate_detailed_next_action(self, value):
        text = normalize_detailed_next_action(value)
        if len(text) > DETAILED_NEXT_ACTION_MAX_LENGTH:
            raise serializers.ValidationError(
                f"Detailed next action must be at most {DETAILED_NEXT_ACTION_MAX_LENGTH} characters."
            )
        return text

    def validate(self, attrs):
        self._incoming_photo_url = resolve_incoming_photo_url(self.initial_data, attrs)
        if "interested_in" in self.initial_data:
            attrs["interested_in"] = normalize_interested_in(
                self.initial_data.get("interested_in")
            )
        apply_decision_role_attrs(attrs)
        if attrs.get("decision_role") is None:
            attrs["decision_role"] = ""
        _validate_lead_team_workspace(
            attrs, self.instance, self.context.get('workspace_id'),
        )
        workspace_id = self.context.get('workspace_id')
        if workspace_id and 'status' in attrs:
            try:
                attrs['status'] = validate_lead_status_slug(
                    workspace_id, attrs.get('status')
                )
            except ValueError as exc:
                raise serializers.ValidationError({'status': str(exc)}) from exc
        if 'pana_lifecycle_stage' in attrs:
            stage = normalize_pana_lifecycle_stage(attrs.get('pana_lifecycle_stage'))
            if stage and stage not in PANA_LIFECYCLE_ORDER:
                raise serializers.ValidationError(
                    {'pana_lifecycle_stage': 'Invalid lifecycle stage.'}
                )
            attrs['pana_lifecycle_stage'] = stage or None
        _validate_lead_identity_update(attrs, self.instance)
        _stamp_consent_at(attrs, self.instance)
        _normalize_follow_up_attrs(attrs)
        return attrs

    def update(self, instance, validated_data):
        lifecycle_stage = validated_data.pop('pana_lifecycle_stage', serializers.empty)
        incoming_photo = getattr(self, "_incoming_photo_url", "")
        instance = super().update(instance, validated_data)
        if incoming_photo:
            apply_incoming_photo_url(instance, incoming_photo)
        if lifecycle_stage is not serializers.empty and lifecycle_stage:
            self._apply_manual_lifecycle(instance, lifecycle_stage)
        return instance

    def _apply_manual_lifecycle(self, lead, stage: str) -> None:
        if not lead.workspace_id or not lead.person_id:
            return
        from apps.leads.services.lifecycle import promote_pana_lifecycle
        from apps.leads.services.workspace_contact import get_or_create_workspace_contact

        contact, _ = get_or_create_workspace_contact(
            workspace_id=lead.workspace_id,
            person=lead.person,
            lead_source=getattr(lead, 'source', None),
            owner=getattr(lead, 'assigned_to', None),
        )
        promote_pana_lifecycle(
            contact,
            stage,
            source='manual',
            allow_downgrade=True,
        )
        # Drop stale prefetch so get_contact() reloads after the write.
        ctx = self.context.get('workspace_contacts_by_person')
        if isinstance(ctx, dict):
            ctx.pop(str(lead.person_id), None)

    def get_activations_attended(self, obj):
        prefetched = self.context.get("activations_attended_by_lead")
        if isinstance(prefetched, dict):
            return prefetched.get(str(obj.id), [])
        from apps.events.services.activation_attendance import (
            activations_attended_for_lead,
        )

        return activations_attended_for_lead(obj)

    def get_notes_count(self, obj):
        if hasattr(obj, "_notes_count"):
            return int(obj._notes_count or 0)
        return obj.lead_notes.count()

    def get_latest_note(self, obj):
        from apps.leads.services.lead_notes import serialize_latest_note

        if hasattr(obj, "_latest_note"):
            return serialize_latest_note(obj._latest_note)
        note = obj.lead_notes.order_by("-created_at").only(
            "id", "body", "created_at", "updated_at"
        ).first()
        return serialize_latest_note(note)

    def get_contact(self, obj):
        if not obj.workspace_id or not obj.person_id:
            return None
        prefetched = self.context.get("workspace_contacts_by_person")
        contact = None
        if isinstance(prefetched, dict):
            contact = prefetched.get(str(obj.person_id))
        if contact is None:
            from apps.leads.models.workspace_contact import WorkspaceContact

            contact = (
                WorkspaceContact.objects.filter(
                    workspace_id=obj.workspace_id,
                    person_id=obj.person_id,
                )
                .select_related("owner")
                .first()
            )
        if not contact:
            return None
        return WorkspaceContactSerializer(contact).data

    def to_representation(self, instance):
        data = super().to_representation(instance)
        url = (instance.profile_image_url or "").strip()
        data["avatar_url"] = url or None
        data["interested_in"] = normalize_interested_in(
            getattr(instance, "interested_in", None)
        )
        from apps.leads.services.attendee_pass import (
            build_attendee_pass_payload,
            lead_should_expose_attendee_pass,
        )

        if lead_should_expose_attendee_pass(instance):
            payload = build_attendee_pass_payload(instance)
            data["attendee_pass"] = payload if payload else None
        else:
            data["attendee_pass"] = None
        return data

class LeadCreateSerializer(LeadChoiceFieldMixin, serializers.ModelSerializer):
    """Serializer for creating leads - accepts event ID (optional for demo_booking source)"""
    team_name = serializers.CharField(
        source='team.name', read_only=True, allow_null=True
    )
    # CharField so OCR/mobile can send scheme-less or dirty URLs; we normalize.
    website = serializers.CharField(
        required=False, allow_blank=True, max_length=500
    )
    photo_url = serializers.URLField(
        required=False,
        allow_blank=True,
        write_only=True,
        help_text="Same key as POST /leads/enrich/; maps to stored profile image.",
    )
    event = serializers.PrimaryKeyRelatedField(queryset=Event.objects.all(), allow_null=True, required=False)
    assigned_to_id = WorkspaceMemberAssigneeField()
    interested_in = InterestedInField(required=False)
    decision_role = serializers.ChoiceField(
        choices=DECISION_ROLE_CHOICES,
        required=False,
        allow_blank=True,
    )
    next_action = serializers.ChoiceField(
        choices=NEXT_ACTION_CHOICES,
        required=False,
        allow_blank=True,
    )
    follow_up_reminder = serializers.ChoiceField(
        choices=FOLLOW_UP_REMINDER_CHOICES,
        required=False,
        allow_blank=True,
    )

    class Meta:
        model = Lead
        fields = '__all__'
        extra_kwargs = {
            'workspace': {'read_only': True},
            'workspace_assignment_source': {'read_only': True},
            'assigned_to': {'read_only': True},
            'follow_up_scheduled_at': {'read_only': True},
        }

    def validate_first_name(self, value):
        return validate_name(value, "First name")

    def validate_last_name(self, value):
        return validate_name(value, "Last name")

    def validate_company(self, value):
        return validate_company(value)

    def validate_job_title(self, value):
        return validate_job_title(value)

    def validate_website(self, value):
        return normalize_lead_website(value)

    def validate_lead_score(self, value):
        if value is not None and (value < 0 or value > 100):
            raise serializers.ValidationError(
                "Lead score must be between 0 and 100."
            )
        return value

    def validate_interested_in(self, value):
        return normalize_interested_in(value)

    def validate_decision_role(self, value):
        return normalize_decision_role(value)

    def validate_next_action(self, value):
        return normalize_next_action(value)

    def validate_follow_up_reminder(self, value):
        return normalize_follow_up_reminder(value)

    def validate_detailed_next_action(self, value):
        text = normalize_detailed_next_action(value)
        if len(text) > DETAILED_NEXT_ACTION_MAX_LENGTH:
            raise serializers.ValidationError(
                f"Detailed next action must be at most {DETAILED_NEXT_ACTION_MAX_LENGTH} characters."
            )
        return text

    def validate(self, attrs):
        self._incoming_photo_url = resolve_incoming_photo_url(self.initial_data, attrs)
        if "interested_in" in self.initial_data:
            attrs["interested_in"] = normalize_interested_in(
                self.initial_data.get("interested_in")
            )
        apply_decision_role_attrs(attrs)
        if attrs.get("decision_role") is None:
            attrs["decision_role"] = ""
        _validate_lead_team_workspace(
            attrs, self.instance, self.context.get('workspace_id'),
        )
        workspace_id = self.context.get('workspace_id')
        if workspace_id:
            status_val = attrs.get('status')
            if status_val is None and not self.instance:
                attrs['status'] = get_default_status_slug(workspace_id)
            elif status_val is not None:
                try:
                    attrs['status'] = validate_lead_status_slug(
                        workspace_id, status_val
                    )
                except ValueError as exc:
                    raise serializers.ValidationError({'status': str(exc)}) from exc
        _stamp_consent_at(attrs, self.instance)
        _normalize_follow_up_attrs(attrs)
        return attrs

class DemoBookingSerializer(serializers.ModelSerializer):
    class Meta:
        model = DemoBooking
        fields = '__all__'


class PersonEventHistoryEntrySerializer(serializers.ModelSerializer):
    """Lightweight lead row for cross-event person history."""

    lead_id = serializers.UUIDField(source="id", read_only=True)
    event = EventMinimalSerializer(read_only=True, allow_null=True)
    is_current = serializers.SerializerMethodField()

    class Meta:
        model = Lead
        fields = [
            "lead_id",
            "event",
            "event_name",
            "event_date",
            "captured_at",
            "status",
            "is_current",
        ]

    def get_is_current(self, obj):
        current_lead_id = self.context.get("current_lead_id")
        if not current_lead_id:
            return False
        return str(obj.id) == str(current_lead_id)


class LeadAssetGroupSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(
        source="created_by.name", read_only=True, allow_null=True
    )

    class Meta:
        model = LeadAssetGroup
        fields = "__all__"
        read_only_fields = ("id", "lead", "created_by", "created_at", "updated_at")


class LeadCardScanItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = LeadCardScanItem
        fields = [
            "id",
            "status",
            "outcome",
            "original_filename",
            "content_type",
            "file_size",
            "notes",
            "event_interest_level",
            "capture_fields",
            "confidence",
            "ocr_method",
            "extracted",
            "lead",
            "attachment",
            "error_message",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class LeadCardScanBatchSerializer(serializers.ModelSerializer):
    items = LeadCardScanItemSerializer(many=True, read_only=True)

    class Meta:
        model = LeadCardScanBatch
        fields = [
            "id",
            "status",
            "enrich",
            "event",
            "stats",
            "error_message",
            "created_at",
            "updated_at",
            "completed_at",
            "items",
        ]
        read_only_fields = fields
