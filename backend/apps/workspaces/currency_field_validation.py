"""Shared validation for workspace currency symbol and name fields."""

from __future__ import annotations

import re

from rest_framework import serializers

CURRENCY_SYMBOL_MAX_LENGTH = 16
CURRENCY_NAME_MAX_LENGTH = 128

_INVALID_TEXT_CHAR_RE = re.compile(r"[\x00-\x1f\|<>`\"\\]")
_CURRENCY_SYMBOL_RE = re.compile(
    r"^[\w$\u00A2-\u00A5\u20A0-\u20CF.,'\-+/&]{1,16}$",
    re.UNICODE,
)


def normalize_currency_symbol(value: str) -> str:
    return (value or "").strip()


def normalize_currency_name(value: str) -> str:
    return (value or "").strip()


def validate_currency_symbol(value: str) -> str:
    symbol = normalize_currency_symbol(value)
    if not symbol:
        raise serializers.ValidationError("Currency symbol is required.")
    if len(symbol) > CURRENCY_SYMBOL_MAX_LENGTH:
        raise serializers.ValidationError(
            f"Currency symbol must be {CURRENCY_SYMBOL_MAX_LENGTH} characters or fewer."
        )
    if _INVALID_TEXT_CHAR_RE.search(symbol):
        raise serializers.ValidationError("Currency symbol contains invalid characters.")
    if not _CURRENCY_SYMBOL_RE.match(symbol):
        raise serializers.ValidationError(
            "Use letters, numbers, or common currency symbols (max 16 characters)."
        )
    return symbol


def validate_currency_name(value: str) -> str:
    name = normalize_currency_name(value)
    if not name:
        raise serializers.ValidationError("Currency name is required.")
    if len(name) > CURRENCY_NAME_MAX_LENGTH:
        raise serializers.ValidationError(
            f"Currency name must be {CURRENCY_NAME_MAX_LENGTH} characters or fewer."
        )
    if _INVALID_TEXT_CHAR_RE.search(name):
        raise serializers.ValidationError("Currency name contains invalid characters.")
    return name
