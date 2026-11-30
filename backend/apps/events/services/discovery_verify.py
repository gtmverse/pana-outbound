"""Confirm AI-found events against the official page and spot duplicates.

Invented dates and locations are dropped when the page does not contain them.
"""

from __future__ import annotations

import re
from datetime import date
from urllib.parse import urlparse

from apps.events.services.discovery_validate import fetch_discovery_page
from django.db.models import Q
from django.utils import timezone

from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    DirectoryVerificationStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.services.directory_places import fold_location


def normalize_event_url(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    scheme = raw.split(":", 1)[0].lower() if ":" in raw else ""
    if scheme and scheme not in ("http", "https"):
        return ""
    parsed = urlparse(raw if "://" in raw else f"https://{raw}")
    host = (parsed.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    if "." not in host:
        return ""
    path = (parsed.path or "").rstrip("/").lower()
    return f"{host}{path}"


def editions_agree(left: date | None, right: date | None) -> bool:
    """Same edition when the start years match, or either side has no start date."""
    if left is None or right is None:
        return True
    return left.year == right.year


def _linkable_directory():
    """Published approved listings, or pending AI-discovery drafts in the shared queue."""
    return Q(
        status=EventDirectoryStatus.PUBLISHED,
        review_status=DirectoryReviewStatus.APPROVED,
    ) | Q(
        status=EventDirectoryStatus.DRAFT,
        review_status=DirectoryReviewStatus.PENDING,
        source=DirectoryEntrySource.AI_DISCOVERY,
    )


def find_directory_by_url(event_url: str, *, start: date | None = None, exclude_id=None):
    """Linkable directory row with the same URL and the same edition."""
    norm = normalize_event_url(event_url)
    if not norm:
        return None
    host = norm.split("/", 1)[0]
    qs = (
        EventDirectoryEntry.objects.exclude(event_url="")
        .exclude(status=EventDirectoryStatus.ARCHIVED)
        .exclude(review_status=DirectoryReviewStatus.REJECTED)
        .filter(_linkable_directory())
        .filter(event_url__icontains=host)
        .order_by("-updated_at")
    )
    if exclude_id:
        qs = qs.exclude(id=exclude_id)
    for entry in qs.only(
        "id", "name", "event_url", "status", "review_status", "source", "start_date", "updated_at"
    ):
        if normalize_event_url(entry.event_url) != norm:
            continue
        if not editions_agree(start, entry.start_date):
            continue
        return entry
    return None


def upcoming_published_editions(urls) -> dict[str, list[date | None]]:
    """Upcoming published listings, keyed by normalised URL, with each start date."""
    wanted = {normalize_event_url(url) for url in urls or []}
    wanted.discard("")
    if not wanted:
        return {}
    clause = Q()
    for key in wanted:
        host = key.split("/", 1)[0]
        if "." in host:
            clause |= Q(event_url__icontains=host)
    if not clause:
        return {}
    today = timezone.localdate()
    found: dict[str, list[date | None]] = {}
    rows = (
        EventDirectoryEntry.objects.filter(
            status=EventDirectoryStatus.PUBLISHED,
            review_status=DirectoryReviewStatus.APPROVED,
        )
        .exclude(event_url="")
        .filter(clause)
        .filter(
            Q(end_date__gte=today)
            | Q(end_date__isnull=True, start_date__gte=today)
            | Q(start_date__isnull=True, end_date__isnull=True)
        )
        .values_list("event_url", "start_date")
    )
    for event_url, start in rows:
        key = normalize_event_url(event_url)
        if key in wanted:
            found.setdefault(key, []).append(start)
    return found


def _tokens(text: str) -> set[str]:
    return {part for part in re.findall(r"[a-z0-9]+", fold_location(text)) if len(part) >= 3}


def names_similar(left: str, right: str) -> bool:
    a = _tokens(left)
    b = _tokens(right)
    if not a or not b:
        return False
    overlap = len(a & b) / max(len(a), len(b))
    return overlap >= 0.6


def page_text_for_url(url: str) -> str:
    if not url:
        return ""
    evidence = fetch_discovery_page(url)
    return " ".join(
        part for part in (evidence.title, evidence.text, evidence.text_excerpt) if part
    )


def verification_from_page(
    *,
    name: str,
    start: date | None,
    end: date | None,
    location: str,
    page_text: str,
) -> dict:
    """Score name, date, and location checks. Missing page text fails the checks."""
    folded = fold_location(page_text)
    name_ok = bool(folded) and names_similar(name, page_text)
    if folded and not name_ok:
        tokens = [token for token in _tokens(name) if len(token) >= 4]
        name_ok = bool(tokens) and all(token in folded for token in tokens[:4])

    dates_ok = False
    if folded and (start or end):
        for value in (start, end):
            if not value:
                continue
            iso = value.isoformat()
            month = value.strftime("%B").lower()
            if iso in folded or (month in folded and str(value.year) in folded):
                dates_ok = True
                break
    elif not start and not end:
        dates_ok = False

    location_ok = False
    loc = fold_location(location)
    if folded and loc:
        bits = [bit for bit in loc.split() if len(bit) >= 4]
        location_ok = any(bit in folded for bit in bits) if bits else loc in folded

    checks = {"name": name_ok, "dates": dates_ok, "location": location_ok}
    passed = sum(1 for ok in checks.values() if ok)
    confidence = round(passed / 3, 2)
    if not folded:
        status = DirectoryVerificationStatus.FAILED
    elif confidence >= 0.67:
        status = DirectoryVerificationStatus.VERIFIED
    else:
        status = DirectoryVerificationStatus.UNVERIFIED
    return {
        "confidence": confidence,
        "checks": checks,
        "verification_status": status,
        "page_text_present": bool(folded),
    }


def apply_verified_values(fields: dict, report: dict) -> dict:
    """Record which checks passed. Keep the submitted dates and location for review."""
    fields["confidence"] = report.get("confidence")
    fields["verification_status"] = report.get("verification_status")
    fields["source_url"] = (fields.get("event_url") or "")[:1000]
    return fields


def find_directory_duplicate(
    *,
    name: str,
    event_url: str,
    start: date | None,
    city: str,
    exclude_id=None,
) -> EventDirectoryEntry | None:
    norm = normalize_event_url(event_url)
    qs = EventDirectoryEntry.objects.all()
    if exclude_id:
        qs = qs.exclude(id=exclude_id)
    if norm:
        host = norm.split("/", 1)[0]
        for entry in qs.exclude(event_url="").filter(event_url__icontains=host).only(
            "id", "name", "event_url", "start_date", "location", "normalized_city"
        ):
            if normalize_event_url(entry.event_url) == norm:
                return entry
    year = start.year if start else None
    city_folded = fold_location(city)
    if not year or not city_folded:
        return None
    candidates = qs.filter(start_date__year=year).only(
        "id", "name", "event_url", "start_date", "location", "normalized_city"
    )
    for entry in candidates:
        entry_city = fold_location(entry.normalized_city or entry.location or "")
        if city_folded not in entry_city and entry_city not in city_folded:
            continue
        if names_similar(name, entry.name):
            return entry
    return None
