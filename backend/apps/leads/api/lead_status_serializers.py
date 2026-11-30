from rest_framework import serializers

from apps.leads.models.lead_status import LeadStatus
from apps.leads.services.lead_status_service import count_leads_with_status


class LeadStatusSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    lead_count = serializers.SerializerMethodField()

    class Meta:
        model = LeadStatus
        fields = [
            "id",
            "name",
            "slug",
            "color",
            "order",
            "is_default",
            "is_active",
            "is_system",
            "created_by",
            "created_by_name",
            "lead_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "created_by",
            "created_at",
            "updated_at",
            "lead_count",
        ]

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None

    def get_lead_count(self, obj):
        counts = self.context.get("lead_counts_by_status")
        if counts is not None:
            return counts.get(obj.slug, 0)
        return count_leads_with_status(obj.workspace_id, obj.slug)

    def validate_slug(self, value):
        instance = getattr(self, "instance", None)
        if instance and instance.is_system:
            if value and value != instance.slug:
                raise serializers.ValidationError(
                    "System status slug cannot be changed."
                )
            return instance.slug
        slug = (value or "").strip().lower()
        if not slug:
            name = self.initial_data.get("name") or (
                instance.name if instance else ""
            )
            slug = LeadStatus.slug_from_name(name)
        workspace_id = self.context["view"].kwargs.get("workspace_id")
        qs = LeadStatus.objects.filter(workspace_id=workspace_id, slug=slug)
        if instance:
            qs = qs.exclude(pk=instance.pk)
        if qs.exists():
            raise serializers.ValidationError(
                "A status with this slug already exists."
            )
        return slug

    def validate(self, attrs):
        if attrs.get("is_default") and self.instance:
            pass
        return attrs

    def create(self, validated_data):
        if not validated_data.get("slug"):
            validated_data["slug"] = LeadStatus.slug_from_name(
                validated_data.get("name", "")
            )
        view = self.context.get("view")
        workspace_id = view.kwargs.get("workspace_id")
        if validated_data.get("is_default"):
            from apps.leads.services.lead_status_service import set_default_status

            status = super().create(validated_data)
            set_default_status(workspace_id, status.id)
            status.refresh_from_db()
            return status
        return super().create(validated_data)

    def update(self, instance, validated_data):
        workspace_id = instance.workspace_id
        if validated_data.get("is_default"):
            from apps.leads.services.lead_status_service import set_default_status

            instance = super().update(instance, validated_data)
            set_default_status(workspace_id, instance.id)
            instance.refresh_from_db()
            return instance
        return super().update(instance, validated_data)
