"""
Phone number normalization, shared by every channel that sends or syncs a number.

A number typed at an event desk arrives in whatever form the person wrote it —
"98765 43210", "098765 43210", "+91 98765 43210" are all the same phone. Each
destination wants its own shape, so normalizing happens once, here, and callers
add the formatting their API asks for.
"""

import re

from django.conf import settings


def default_country_code() -> str:
    """The country code a bare national number is assumed to belong to."""
    return str(getattr(settings, "WHATSAPP_DEFAULT_COUNTRY_CODE", "91")).lstrip("+")


def normalize_phone_digits(phone: str | None) -> str | None:
    """
    Digits of an international number, with country code and without the '+'.

    Returns None when the input cannot be a dialable number, so callers can
    leave the field out instead of sending something a provider will reject.
    A bare national number takes the default country code; a number that
    already carries one is never second-guessed.
    """
    if not phone:
        return None

    # Strip all non-numeric characters except leading +
    cleaned = re.sub(r"[^\d+]", "", str(phone))

    # A leading '+' means the caller already gave an international number —
    # never second-guess its country code.
    is_international = cleaned.startswith("+")

    # If there's a +, strip it. We just want the digits.
    digits_only = cleaned.lstrip("+")

    if not is_international:
        # National trunk prefix ("0" before an STD/mobile number) is not dialable
        # internationally — drop it before the length check.
        if len(digits_only) == 11 and digits_only.startswith("0"):
            digits_only = digits_only[1:]

    # Check if it has at least 10 digits (minimum for country code + number)
    if len(digits_only) < 10:
        return None

    # A bare 10-digit number carries no country code — assume the default one.
    if not is_international and len(digits_only) == 10:
        digits_only = default_country_code() + digits_only

    return digits_only


def to_e164(phone: str | None) -> str | None:
    """`normalize_phone_digits` in the '+<country><number>' form most APIs want."""
    digits = normalize_phone_digits(phone)
    return f"+{digits}" if digits else None
