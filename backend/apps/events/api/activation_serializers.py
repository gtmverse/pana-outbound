"""Serializers for touchpoint types and event activations."""

from rest_framework import serializers

from apps.events.models.activation import EventActivation
from apps.events.models.touchpoint_type import TouchpointType
from apps.events.services.activation_metrics import serialize_activation_metrics


class TouchpointTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = TouchpointType
        fields = (
            "id",
            "workspace",
            "name",
            "slug",
            "description",
            "color",
            "sort_order",
            "is_active",
            "is_default",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "workspace",
            "is_default",
            "created_at",
            "updated_at",
        )

    def validate_name(self, value):
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Name is required.")

        workspace_id = self.context.get("workspace_id")
        if not workspace_id and self.instance is not None:
            workspace_id = self.instance.workspace_id

        if workspace_id:
            qs = TouchpointType.objects.filter(
                workspace_id=workspace_id,
                name__iexact=name,
            )
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    f'A touchpoint type named "{name}" already exists in this workspace.'
                )
        return name


class EventActivationSerializer(serializers.ModelSerializer):
    touchpoint_type_name = serializers.CharField(
        source="touchpoint_type.name", read_only=True
    )
    touchpoint_type_color = serializers.CharField(
        source="touchpoint_type.color", read_only=True
    )
    metrics = serializers.SerializerMethodField()

    class Meta:
        model = EventActivation
        fields = (
            "id",
            "event",
            "touchpoint_type",
            "touchpoint_type_name",
            "touchpoint_type_color",
            "name",
            "description",
            "location",
            "status",
            "allocated_budget",
            "allocated_budget_currency",
            "sort_order",
            "metrics",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "event", "created_at", "updated_at")

    def get_metrics(self, obj):
        from apps.events.services.activation_attendance import activation_attendee_count

        # Prefer annotations on list queryset when present (lead count is exact)
        if all(
            hasattr(obj, field)
            for field in ("qr_count", "expense_count", "scan_count")
        ):
            from apps.events.services.activation_metrics import activation_spend

            spend = activation_spend(obj)
            allocated = obj.allocated_budget
            remaining = None
            if allocated is not None:
                remaining = float(allocated) - float(spend)
            return {
                "allocated_budget": float(allocated) if allocated is not None else None,
                "total_spent": float(spend),
                "remaining_budget": remaining,
                "qr_count": obj.qr_count or 0,
                "expense_count": obj.expense_count or 0,
                "scan_count": obj.scan_count or 0,
                "unique_scan_count": None,
                "lead_scan_count": activation_attendee_count(obj.id),
            }
        return serialize_activation_metrics(obj)

    def validate_touchpoint_type(self, value):
        workspace_id = self.context.get("workspace_id")
        if workspace_id and str(value.workspace_id) != str(workspace_id):
            raise serializers.ValidationError(
                "Touchpoint type must belong to this workspace."
            )
        if not value.is_active:
            raise serializers.ValidationError("Touchpoint type is inactive.")
        return value

    def validate_name(self, value):
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Name is required.")
        return name
