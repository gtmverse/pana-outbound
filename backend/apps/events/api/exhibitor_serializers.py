from rest_framework import serializers

from apps.events.models.exhibitors import (
    EventExhibitor,
    ExhibitorLead,
    ExhibitorMembership,
)


class EventExhibitorSerializer(serializers.ModelSerializer):
    lead_count = serializers.IntegerField(read_only=True, default=0)
    team_count = serializers.IntegerField(read_only=True, default=0)
    invited_count = serializers.IntegerField(read_only=True, default=0)
    portal_url = serializers.SerializerMethodField()

    class Meta:
        model = EventExhibitor
        fields = (
            "id",
            "company_name",
            "tier",
            "booth_number",
            "description",
            "logo_url",
            "website",
            "contact_email",
            "lead_capture_enabled",
            "internal_notes",
            "booth_code",
            "portal_url",
            "lead_count",
            "team_count",
            "invited_count",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "booth_code", "created_at", "updated_at")

    def get_portal_url(self, obj):
        from apps.events.services.exhibitors import portal_url

        return portal_url(obj)


class ExhibitorMembershipSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="account.email", read_only=True)
    name = serializers.CharField(source="account.name", read_only=True)

    class Meta:
        model = ExhibitorMembership
        fields = ("id", "email", "name", "role", "status", "invited_at", "accepted_at")
        read_only_fields = ("id", "email", "name", "status", "invited_at", "accepted_at")


class InviteMemberSerializer(serializers.Serializer):
    email = serializers.EmailField()
    name = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    role = serializers.ChoiceField(
        choices=ExhibitorMembership.Role.choices,
        default=ExhibitorMembership.Role.STAFF,
    )


class ExhibitorLeadSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    captured_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ExhibitorLead
        fields = (
            "id",
            "display_name",
            "first_name",
            "last_name",
            "email",
            "phone",
            "company",
            "job_title",
            "source",
            "rating",
            "status",
            "notes",
            "captured_by_name",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "source", "captured_by_name", "created_at", "updated_at")

    def get_captured_by_name(self, obj):
        account = obj.captured_by
        if account is None:
            return ""
        return account.name or account.email
