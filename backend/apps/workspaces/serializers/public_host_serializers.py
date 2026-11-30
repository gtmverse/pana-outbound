from rest_framework import serializers

from apps.workspaces.models.workspace_public_host import (
    PublicHostServiceType,
    PublicHostStatus,
    WorkspacePublicHost,
)
from apps.workspaces.services.public_host import (
    dns_instructions_for_host,
    normalize_hostname,
)


class WorkspacePublicHostSerializer(serializers.ModelSerializer):
    dns = serializers.SerializerMethodField()
    service_type_label = serializers.CharField(
        source="get_service_type_display",
        read_only=True,
    )
    status_label = serializers.CharField(
        source="get_status_display",
        read_only=True,
    )

    class Meta:
        model = WorkspacePublicHost
        fields = [
            "id",
            "hostname",
            "service_type",
            "service_type_label",
            "is_primary",
            "status",
            "status_label",
            "verified_at",
            "provider",
            "last_error",
            "dns",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "status",
            "verified_at",
            "provider",
            "last_error",
            "created_at",
            "updated_at",
        ]

    def get_dns(self, obj):
        if obj.status == PublicHostStatus.ACTIVE:
            return None
        return dns_instructions_for_host(obj)


class WorkspacePublicHostCreateSerializer(serializers.Serializer):
    hostname = serializers.CharField(max_length=253)
    service_type = serializers.ChoiceField(
        choices=PublicHostServiceType.choices,
        default=PublicHostServiceType.SHARE,
    )
    is_primary = serializers.BooleanField(default=True)

    def validate_hostname(self, value):
        return normalize_hostname(value)

    def validate(self, attrs):
        hostname = attrs["hostname"]
        if WorkspacePublicHost.objects.filter(hostname=hostname).exists():
            raise serializers.ValidationError(
                {"hostname": "This hostname is already registered."}
            )
        return attrs
