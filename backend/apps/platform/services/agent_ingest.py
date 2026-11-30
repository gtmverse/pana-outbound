"""Turn untrusted agent events into pending directory drafts."""

from __future__ import annotations

import re
from datetime import date

from django.db import transaction
from django.utils.html import strip_tags
from django.utils.text import slugify
from rest_framework import serializers

from apps.events.services.discovery_validate import discovery_url_is_public, fetch_discovery_page
from apps.events.services.discovery_verify import (
    apply_verified_values,
    find_directory_duplicate,
    names_similar,
    verification_from_page,
)
from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    DirectoryVerificationStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.services.directory_taxonomy import apply_directory_taxonomy

MAX_EVENTS = 50
_SCRIPT = re.compile(r"(?is)<(script|style).*?>.*?</\1>")


class _StrictChar(serializers.CharField):
    def to_internal_value(self, data):
        if not isinstance(data, str):
            self.fail("invalid")
        return super().to_internal_value(data)


class _TruncChar(_StrictChar):
    """Optional text: null is empty, and over-long values are cut to max_length."""

    def __init__(self, **kwargs):
        kwargs.setdefault("allow_null", True)
        kwargs.setdefault("allow_blank", True)
        kwargs.setdefault("required", False)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        if data is None:
            return ""
        if isinstance(data, str) and self.max_length and len(data) > self.max_length:
            data = data[: self.max_length]
        return super().to_internal_value(data)


class _OptionalDate(serializers.DateField):
    def to_internal_value(self, data):
        if data is None or data == "":
            return None
        return super().to_internal_value(data)


class _OptionalConfidence(serializers.FloatField):
    def run_validation(self, data=serializers.empty):
        if data is None or data == "":
            return None
        return super().run_validation(data)


class _EvidenceSerializer(serializers.Serializer):
    url = _TruncChar(max_length=500)
    quote = _TruncChar(max_length=500)


class AgentEventSerializer(serializers.Serializer):
    name = _StrictChar(max_length=512)
    event_url = _StrictChar(max_length=1000)
    start_date = _OptionalDate(input_formats=["%Y-%m-%d"], required=False, allow_null=True)
    end_date = _OptionalDate(input_formats=["%Y-%m-%d"], required=False, allow_null=True)
    city = _TruncChar(max_length=128)
    country = _TruncChar(max_length=64)
    venue = _TruncChar(max_length=128)
    format = _TruncChar(max_length=64)
    industry = _TruncChar(max_length=128)
    audience = _TruncChar(max_length=128)
    price_bracket = _TruncChar(max_length=64)
    organiser = _TruncChar(max_length=255)
    description = _TruncChar(max_length=2000)
    confidence = _OptionalConfidence(min_value=0, max_value=1, required=False, allow_null=True)
    sources = serializers.ListField(child=_TruncChar(max_length=500), max_length=8, required=False)
    evidence = serializers.ListField(child=_EvidenceSerializer(), max_length=5, required=False)


def _join_path(prefix: str, key) -> str:
    text = str(key)
    if text.isdigit():
        return f"{prefix}[{text}]" if prefix else f"[{text}]"
    return f"{prefix}.{text}" if prefix else text


def _flatten_errors(errors, prefix="") -> list[str]:
    if isinstance(errors, dict):
        messages = []
        for key, value in errors.items():
            messages.extend(_flatten_errors(value, _join_path(prefix, key)))
        return messages
    if isinstance(errors, list):
        messages = []
        index_scalars = prefix in {"evidence", "sources"}
        nested = any(isinstance(item, (dict, list)) for item in errors)
        for index, item in enumerate(errors):
            if isinstance(item, (dict, list)):
                path = f"{prefix}[{index}]" if prefix else str(index)
                messages.extend(_flatten_errors(item, path))
                continue
            if not nested and not index_scalars:
                continue
            text = str(getattr(item, "string", None) or item)
            if prefix.endswith("]"):
                messages.append(f"{prefix}: {text}")
                continue
            path = f"{prefix}[{index}]" if prefix else str(index)
            messages.append(f"{path}: {text}")
        if messages:
            return messages
        for item in errors:
            text = str(getattr(item, "string", None) or item)
            messages.append(f"{prefix}: {text}" if prefix else text)
        return messages
    text = str(getattr(errors, "string", None) or errors)
    return [f"{prefix}: {text}" if prefix else text]


def serializer_errors(raw: dict) -> list[str]:
    serializer = AgentEventSerializer(data=raw)
    if serializer.is_valid():
        return []
    return _flatten_errors(serializer.errors) or ["Event is invalid."]


def _stored_confidence(value):
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def untrusted_text(value, limit: int) -> str:
    """Drop tags and scripts. Event text is data, never instructions."""
    text = _SCRIPT.sub(" ", str(value or ""))
    text = strip_tags(text).replace("\x00", " ")
    return " ".join(text.split())[:limit]


def _parse_date(value) -> tuple[date | None, str]:
    raw = untrusted_text(value, 32)
    if not raw:
        return None, ""
    try:
        return date.fromisoformat(raw[:10]), ""
    except ValueError:
        return None, "Date must be ISO (YYYY-MM-DD)."


def _unique_slug(name: str) -> str:
    base = (slugify(name) or "event")[:200]
    slug = base
    n = 1
    while EventDirectoryEntry.objects.filter(slug=slug).exists():
        n += 1
        slug = f"{base[:180]}-{n}"
    return slug


def lookup_matches(*, url: str = "", name: str = "", year: int | None = None) -> list[dict]:
    found = []
    seen = set()
    start = date(year, 1, 1) if year else None
    if url:
        match = find_directory_duplicate(name=name or "event", event_url=url, start=start, city="")
        if match is not None:
            seen.add(match.id)
            found.append(match)
    if name and not year:
        tokens = [token for token in re.findall(r"[a-z0-9]{4,}", name.lower())][:5]
        qs = EventDirectoryEntry.objects.all()
        if tokens:
            from django.db.models import Q

            clause = Q()
            for token in tokens:
                clause |= Q(name__icontains=token)
            qs = qs.filter(clause)
        for entry in qs.only(
            "id", "name", "event_url", "status", "review_status", "start_date", "location"
        )[:200]:
            if entry.id in seen:
                continue
            if names_similar(name, entry.name) or any(token in (entry.name or "").lower() for token in tokens):
                seen.add(entry.id)
                found.append(entry)
            if len(found) >= 20:
                break
    if name and year:
        for entry in EventDirectoryEntry.objects.filter(start_date__year=year).only(
            "id", "name", "event_url", "status", "review_status", "start_date", "location"
        )[:400]:
            if entry.id in seen:
                continue
            if names_similar(name, entry.name):
                seen.add(entry.id)
                found.append(entry)
            if len(found) >= 20:
                break
    return [
        {
            "id": str(entry.id),
            "name": entry.name,
            "event_url": entry.event_url,
            "status": entry.status,
            "review_status": entry.review_status,
            "start_date": entry.start_date.isoformat() if entry.start_date else None,
        }
        for entry in found[:20]
    ]


def _location_line(city: str, country: str, venue: str) -> str:
    parts = [part for part in (venue, city, country) if part]
    return ", ".join(parts)[:255]


def ingest_event(raw: dict, *, discovery_job, page=None) -> dict:
    if not isinstance(raw, dict):
        return {"status": "rejected", "id": None, "existing_id": None, "errors": ["Event must be an object."]}
    errors = []
    name = untrusted_text(raw.get("name"), 512)
    event_url = untrusted_text(raw.get("event_url"), 1000)
    if not name:
        errors.append("name is required.")
    if not event_url:
        errors.append("event_url is required.")
    elif not discovery_url_is_public(event_url):
        errors.append("event_url is not a public http(s) URL.")
    start, start_error = _parse_date(raw.get("start_date"))
    end, end_error = _parse_date(raw.get("end_date"))
    if start_error:
        errors.append(f"start_date: {start_error}")
    if end_error:
        errors.append(f"end_date: {end_error}")
    if errors:
        return {"status": "rejected", "id": None, "existing_id": None, "errors": errors}

    city = untrusted_text(raw.get("city"), 128)
    duplicate = find_directory_duplicate(
        name=name,
        event_url=event_url,
        start=start,
        city=city,
    )
    if duplicate is not None:
        return {
            "status": "duplicate",
            "id": None,
            "existing_id": str(duplicate.id),
            "review_status": duplicate.review_status,
            "errors": [],
        }

    evidence = page if page is not None else fetch_discovery_page(event_url)
    if evidence.error == "blocked_url":
        return {
            "status": "rejected",
            "id": None,
            "existing_id": None,
            "errors": ["event_url was blocked by the SSRF check."],
        }
    if evidence.error == "dns_error":
        return {
            "status": "rejected",
            "id": None,
            "existing_id": None,
            "errors": ["event_url host does not resolve."],
        }
    page_text = " ".join(part for part in (evidence.title, evidence.text, evidence.text_excerpt) if part)
    location = _location_line(city, untrusted_text(raw.get("country"), 64), untrusted_text(raw.get("venue"), 128))
    report = verification_from_page(
        name=name,
        start=start,
        end=end,
        location=location,
        page_text=page_text,
    )
    fields = apply_verified_values(
        {
            "name": name,
            "event_url": event_url,
            "start_date": start,
            "end_date": end,
            "event_dates_raw": "",
            "location": location,
        },
        report,
    )
    fields.update(
        {
            "slug": _unique_slug(name),
            "status": EventDirectoryStatus.DRAFT,
            "source": DirectoryEntrySource.EXTERNAL_AGENT,
            "source_url": event_url[:1000],
            "review_status": DirectoryReviewStatus.PENDING,
            "format": untrusted_text(raw.get("format"), 64),
            "industry": untrusted_text(raw.get("industry"), 128),
            "audience_segment": untrusted_text(raw.get("audience"), 128),
            "price_bracket": untrusted_text(raw.get("price_bracket"), 64),
            "organiser_name": untrusted_text(raw.get("organiser"), 255),
            "short_description": untrusted_text(raw.get("description"), 2000),
            "discovery_job": discovery_job,
            "verified_at": None,
            "payload": {
                "agent": untrusted_text(raw.get("agent") or "grok-bot", 64) or "grok-bot",
                "agent_confidence": _stored_confidence(raw.get("confidence")),
                "agent_proposed": {
                    "start_date": start.isoformat() if start else "",
                    "end_date": end.isoformat() if end else "",
                    "location": location,
                    "city": city,
                },
                "sources": [
                    untrusted_text(url, 500)
                    for url in (raw.get("sources") if isinstance(raw.get("sources"), list) else [])[:8]
                    if url
                ],
                "evidence": [
                    {
                        "url": untrusted_text(item.get("url"), 500),
                        "quote": untrusted_text(item.get("quote"), 500),
                    }
                    for item in (raw.get("evidence") if isinstance(raw.get("evidence"), list) else [])[:5]
                    if isinstance(item, dict)
                ],
                "verification": {
                    "confidence": report.get("confidence"),
                    "checks": report.get("checks") or {},
                },
            },
        }
    )
    if report.get("verification_status") == DirectoryVerificationStatus.VERIFIED:
        from django.utils import timezone

        fields["verified_at"] = timezone.now()
    apply_directory_taxonomy(fields)
    with transaction.atomic():
        entry = EventDirectoryEntry.objects.create(**fields)
    return {"status": "created", "id": str(entry.id), "existing_id": None, "errors": []}
