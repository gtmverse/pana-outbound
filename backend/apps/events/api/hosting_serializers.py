from rest_framework import serializers

from apps.events.models.hosting import EventHostingSettings, EventParticipant


class EventHostingSettingsSerializer(serializers.ModelSerializer):
    # The door-staff link is the credential, so it is only ever shown to organisers
    # (this serializer is never used on public endpoints) and changed via
    # POST hosting/checkin-code/.
    staff_checkin_url = serializers.SerializerMethodField()

    class Meta:
        model = EventHostingSettings
        fields = (
            "registration_mode",
            "registration_open",
            "capacity",
            "waitlist_enabled",
            "access_code",
            "allow_transfers",
            "allow_self_cancel",
            "currency",
            "fee_mode",
            "consent",
            "allow_refund_requests",
            "tax_enabled",
            "tax_name",
            "tax_rate",
            "tax_inclusive",
            "invoice_business_name",
            "invoice_tax_id",
            "invoice_address",
            "checkin_code",
            "staff_checkin_url",
            "updated_at",
        )
        read_only_fields = ("updated_at", "checkin_code")

    def get_staff_checkin_url(self, obj):
        if not obj.checkin_code:
            return ""
        from apps.events.services.hosting import _share_base

        return f"{_share_base(obj.event)}/staff/{obj.checkin_code}"

    def validate_tax_rate(self, value):
        if value is None or value < 0 or value > 50:
            raise serializers.ValidationError("Use a rate between 0 and 50%.")
        return value

    def validate(self, attrs):
        enabled = attrs.get("tax_enabled", getattr(self.instance, "tax_enabled", False))
        rate = attrs.get("tax_rate", getattr(self.instance, "tax_rate", 0))
        if enabled and not rate:
            raise serializers.ValidationError({"tax_rate": "Enter the tax rate, or turn tax off."})
        return attrs

    def validate_currency(self, value):
        value = (value or "").strip().upper()
        if len(value) != 3 or not value.isalpha():
            raise serializers.ValidationError("Use a 3-letter currency code, for example USD.")
        event = getattr(self.instance, "event", None)
        if event is not None:
            from apps.events.services import payments
            from apps.events.services.ticketing import payout_account_for

            account = payout_account_for(event)
            allowed = payments.supported_currencies(account.gateway) if account else None
            if allowed and value not in allowed:
                raise serializers.ValidationError(
                    f"{account.get_gateway_display()} only accepts {', '.join(sorted(allowed))}."
                )
        return value

    def validate_consent(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Consent must be an object.")
        allowed = {"terms_text", "terms_url", "terms_required", "marketing_text"}
        return {k: v for k, v in value.items() if k in allowed}


class EventParticipantSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    portal_url = serializers.SerializerMethodField()
    # The attendee pass code: what the badge QR encodes and the scanner reads.
    pass_code = serializers.SerializerMethodField()
    lead_id = serializers.UUIDField(read_only=True)
    ticket_type_name = serializers.CharField(source="ticket_type.name", read_only=True, default="")

    class Meta:
        model = EventParticipant
        fields = (
            "id",
            "display_name",
            "first_name",
            "last_name",
            "email",
            "phone",
            "company",
            "job_title",
            "role",
            "status",
            "source",
            "ticket_code",
            "ticket_type_name",
            "answers",
            "consents",
            "notes",
            "lead_id",
            "portal_url",
            "pass_code",
            "registered_at",
            "approved_at",
            "cancelled_at",
            "checked_in_at",
            "created_at",
        )
        read_only_fields = (
            "id",
            "status",
            "source",
            "ticket_code",
            "answers",
            "consents",
            "lead_id",
            "registered_at",
            "approved_at",
            "cancelled_at",
            "checked_in_at",
            "created_at",
        )

    def get_portal_url(self, obj):
        from apps.events.services.hosting import portal_url

        return portal_url(obj)

    def get_pass_code(self, obj):
        lead = obj.lead if obj.lead_id else None
        return (getattr(lead, "slug", "") or "") if lead else ""


class ParticipantCreateSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    phone = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    company = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    job_title = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    role = serializers.ChoiceField(
        choices=EventParticipant.Role.choices,
        default=EventParticipant.Role.ATTENDEE,
    )
    status = serializers.ChoiceField(
        choices=[
            EventParticipant.Status.REGISTERED,
            EventParticipant.Status.INVITED,
            EventParticipant.Status.PENDING,
        ],
        default=EventParticipant.Status.REGISTERED,
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")


BULK_ACTIONS = (
    "approve",
    "decline",
    "check_in",
    "undo_check_in",
    "cancel",
    "set_role",
    "set_status",
    "remove",
    "send_invite",
)


class ParticipantBulkSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.UUIDField(), min_length=1, max_length=500)
    action = serializers.ChoiceField(choices=BULK_ACTIONS)
    role = serializers.ChoiceField(choices=EventParticipant.Role.choices, required=False)
    status = serializers.ChoiceField(choices=EventParticipant.Status.choices, required=False)

    def validate(self, attrs):
        if attrs["action"] == "set_role" and not attrs.get("role"):
            raise serializers.ValidationError({"role": "Choose a role."})
        if attrs["action"] == "set_status" and not attrs.get("status"):
            raise serializers.ValidationError({"status": "Choose a status."})
        return attrs
