# event-management/backend/apps/leads/validators.py
import re

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from rest_framework import serializers

_URL_VALIDATOR = URLValidator()
_OCR_WEBSITE_LEADING_JUNK = re.compile(r"^[\s•·▪◦*\-–—|]+")


def normalize_lead_website(value) -> str:
    """
    Normalize an optional lead website for storage.

    OCR often returns scheme-less or slightly dirty URLs. Invalid values are
    cleared (empty string) so optional website never blocks lead create/update.
    """
    if value is None:
        return ""
    url = str(value).strip()
    if not url:
        return ""

    url = _OCR_WEBSITE_LEADING_JUNK.sub("", url).strip()
    url = url.rstrip(".,;:)]}>|\"'")
    if not url:
        return ""

    # Emails and multi-token OCR garbage are not websites.
    if "@" in url or any(ch.isspace() for ch in url):
        return ""

    if not url.startswith(("http://", "https://")):
        url = f"https://{url}"

    url = url[:500]
    try:
        _URL_VALIDATOR(url)
    except DjangoValidationError:
        return ""
    return url


def validate_name(value: str, field_name: str):
    """
    Validate first_name and last_name.
    """

    if not value:
        return value

    value = value.strip()

    if not re.search(r"[A-Za-z]", value):
        raise serializers.ValidationError(
            f"{field_name} must contain at least one alphabet."
        )

    return value


def validate_company(value: str):
    """
    Validate company name.
    """

    if not value:
        return value

    value = value.strip()

    if not re.search(r"[A-Za-z]", value):
        raise serializers.ValidationError(
            "Company must contain at least one alphabet."
        )

    return value


def validate_job_title(value: str):
    """
    Validate job title.
    """

    if not value:
        return value

    value = value.strip()

    if not re.search(r"[A-Za-z]", value):
        raise serializers.ValidationError(
            "Job title must contain at least one alphabet."
        )

    return value