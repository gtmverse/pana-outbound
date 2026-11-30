from rest_framework import serializers

from apps.workspaces.currency_field_validation import (
    validate_currency_name,
    validate_currency_symbol,
)
from apps.workspaces.iso4217 import is_valid_iso4217, normalize_currency_code
from apps.workspaces.models import WorkspaceCurrency


class WorkspaceCurrencySerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkspaceCurrency
        fields = [
            "id",
            "code",
            "symbol",
            "name",
            "decimal_places",
            "format",
            "is_base",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "is_base", "created_at", "updated_at"]

    def validate_code(self, value):
        c = normalize_currency_code(value)
        if not is_valid_iso4217(c):
            raise serializers.ValidationError("Invalid ISO 4217 currency code.")
        return c

    def validate_symbol(self, value):
        return validate_currency_symbol(value)

    def validate_name(self, value):
        return validate_currency_name(value)

    def validate_decimal_places(self, value):
        if value is None:
            return value
        if value > 8:
            raise serializers.ValidationError("Decimal places must be 8 or fewer.")
        return value


class WorkspaceCurrencyCreateSerializer(WorkspaceCurrencySerializer):
    """Create: code required; is_base not accepted (use set-base endpoint)."""

    class Meta(WorkspaceCurrencySerializer.Meta):
        read_only_fields = ["id", "is_base", "created_at", "updated_at"]


class WorkspaceCurrencyUpdateSerializer(serializers.ModelSerializer):
    """Update symbol, name, decimal_places, format — not code (delete + add to change)."""

    decimal_places = serializers.IntegerField(
        required=False, allow_null=True, min_value=0, max_value=8
    )

    class Meta:
        model = WorkspaceCurrency
        fields = ["symbol", "name", "decimal_places", "format"]

    def validate_symbol(self, value):
        return validate_currency_symbol(value)

    def validate_name(self, value):
        return validate_currency_name(value)

    def validate_decimal_places(self, value):
        if value is None:
            return value
        if value > 8:
            raise serializers.ValidationError("Decimal places must be 8 or fewer.")
        return value
