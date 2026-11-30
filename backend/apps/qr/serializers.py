from rest_framework import serializers

from .models import QRCode, QRScan, QRType


class QRScanSerializer(serializers.ModelSerializer):
    class Meta:
        model = QRScan
        fields = [
            "id",
            "scanned_at",
            "ip_address",
            "city",
            "country",
            "device_type",
            "browser",
            "os",
            "lead_id",
            "is_unique",
            "metadata",
        ]


def derive_scan_status(scan: QRScan, qr_type: str) -> str:
    if not scan.is_unique:
        return "repeat"
    if scan.lead_id:
        tier = (scan.lead.custom_fields_data or {}).get("tier")
        if tier and str(tier).upper() == "VIP":
            return "vip_alert"
        if qr_type == "NETWORKING":
            return "contact_saved"
        return "lead_saved"
    return "unidentified"


class QRCodeSerializer(serializers.ModelSerializer):
    scan_count = serializers.SerializerMethodField()
    unique_scan_count = serializers.SerializerMethodField()
    event_id = serializers.UUIDField(source="event.id", read_only=True)
    activation_name = serializers.CharField(
        source="activation.name", read_only=True, allow_null=True
    )
    type_label = serializers.SerializerMethodField()

    class Meta:
        model = QRCode
        fields = [
            "id",
            "event_id",
            "activation",
            "activation_name",
            "type",
            "custom_type",
            "type_label",
            "label",
            "slug",
            "destination",
            "is_enabled",
            "gated",
            "max_scans",
            "expires_at",
            "design_config",
            "created_at",
            "updated_at",
            "scan_count",
            "unique_scan_count",
        ]
        read_only_fields = ["id", "slug", "created_at", "updated_at", "type_label"]

    def get_type_label(self, obj):
        if obj.type == QRType.CUSTOM and obj.custom_type:
            return obj.custom_type.strip()
        try:
            return QRType(obj.type).label
        except ValueError:
            return obj.type

    def get_scan_count(self, obj):
        return obj.scans.count()

    def get_unique_scan_count(self, obj):
        return obj.scans.filter(is_unique=True).count()


class QRCodeUpdateSerializer(serializers.ModelSerializer):
    """Allow label, destination, design, and enable/disable updates after creation."""

    class Meta:
        model = QRCode
        fields = ["is_enabled", "label", "destination", "design_config", "activation"]

    def validate_activation(self, activation):
        if activation is None:
            return activation
        event = getattr(self.instance, "event", None)
        if event is not None and str(activation.event_id) != str(event.id):
            raise serializers.ValidationError(
                "Activation must belong to this event."
            )
        return activation


class QRCodeCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = QRCode
        fields = [
            "type",
            "custom_type",
            "label",
            "destination",
            "gated",
            "max_scans",
            "expires_at",
            "design_config",
            "activation",
        ]

    def validate(self, attrs):
        qr_type = attrs.get("type")
        custom_type = (attrs.get("custom_type") or "").strip()
        if qr_type == QRType.CUSTOM:
            if not custom_type:
                raise serializers.ValidationError(
                    {"custom_type": "Enter a name for your custom type."}
                )
            attrs["custom_type"] = custom_type
        else:
            attrs["custom_type"] = None

        activation = attrs.get("activation")
        event = self.context.get("event")
        if activation is not None and event is not None:
            if str(activation.event_id) != str(event.id):
                raise serializers.ValidationError(
                    {"activation": "Activation must belong to this event."}
                )
        return attrs
