"""Merge duplicate Person records and safe person lookup helpers."""

from __future__ import annotations

import logging
from typing import Iterable

from django.apps import apps
from django.db import IntegrityError, transaction
from django.db.models import Count, Q

from apps.leads.models import Person
from apps.leads.services.lead_dedup import normalize_lead_email

logger = logging.getLogger(__name__)


def _non_empty(value: str | None) -> str:
    return (value or "").strip()


def pick_canonical_person(persons: Iterable[Person]) -> Person | None:
    """Prefer the person linked to the most leads, then the oldest record."""
    person_list = list(persons)
    if not person_list:
        return None
    if len(person_list) == 1:
        return person_list[0]

    ids = [person.id for person in person_list]
    ranked = (
        Person.objects.filter(id__in=ids)
        .annotate(lead_count=Count("leads"))
        .order_by("-lead_count", "created_at")
    )
    return ranked.first()


def _merge_scalar_fields(keep: Person, merge: Person) -> list[str]:
    updates: list[str] = []

    if not _non_empty(keep.full_name) and _non_empty(merge.full_name):
        keep.full_name = merge.full_name
        updates.append("full_name")
    if not _non_empty(keep.current_company) and _non_empty(merge.current_company):
        keep.current_company = merge.current_company
        updates.append("current_company")
    if not _non_empty(keep.current_title) and _non_empty(merge.current_title):
        keep.current_title = merge.current_title
        updates.append("current_title")
    if not keep.primary_phone and merge.primary_phone:
        keep.primary_phone = merge.primary_phone
        updates.append("primary_phone")
    if not _non_empty(keep.linkedin_url) and _non_empty(merge.linkedin_url):
        keep.linkedin_url = merge.linkedin_url
        updates.append("linkedin_url")

    keep_ids = list(keep.merged_lead_ids or [])
    merge_ids = list(merge.merged_lead_ids or [])
    combined = list(dict.fromkeys(keep_ids + merge_ids))
    if combined != keep_ids:
        keep.merged_lead_ids = combined
        updates.append("merged_lead_ids")

    if updates:
        updates.append("updated_at")
        keep.save(update_fields=updates)

    return updates


def _reassign_person_fks(keep_id, merge_id) -> dict[str, int]:
    counts: dict[str, int] = {}

    Lead = apps.get_model("leads", "Lead")
    counts["leads"] = Lead.objects.filter(person_id=merge_id).update(person_id=keep_id)

    DemoBooking = apps.get_model("leads", "DemoBooking")
    counts["demo_bookings"] = DemoBooking.objects.filter(person_id=merge_id).update(
        person_id=keep_id
    )

    SocialSignal = apps.get_model("pre_event_signals", "SocialSignal")
    counts["social_signals"] = SocialSignal.objects.filter(person_id=merge_id).update(
        person_id=keep_id
    )

    return counts


@transaction.atomic
def merge_person(merge: Person, *, into: Person) -> Person:
    """Move all references from merge into the keeper, then delete merge."""
    if merge.id == into.id:
        return into

    counts = _reassign_person_fks(into.id, merge.id)
    _merge_scalar_fields(into, merge)
    merge_id = merge.id
    merge.delete()

    logger.info(
        "Merged person %s into %s (leads=%s, demo_bookings=%s, social_signals=%s)",
        merge_id,
        into.id,
        counts["leads"],
        counts["demo_bookings"],
        counts["social_signals"],
    )
    return into


def find_duplicate_email_groups(email: str | None = None):
    """Return duplicate primary_email values and their person rows."""
    filters = Q(primary_email__isnull=False) & ~Q(primary_email="")
    if email:
        filters &= Q(primary_email__iexact=email.strip())

    duplicate_emails = (
        Person.objects.filter(filters)
        .values("primary_email")
        .annotate(cnt=Count("id"))
        .filter(cnt__gt=1)
        .values_list("primary_email", flat=True)
    )

    groups = []
    for dup_email in duplicate_emails:
        persons = list(
            Person.objects.filter(primary_email=dup_email).order_by("created_at")
        )
        groups.append((dup_email, persons))
    return groups


def merge_duplicate_persons(*, email: str | None = None, dry_run: bool = False) -> dict:
    """
    Merge duplicate persons that share the same primary_email.

    Returns summary counts.
    """
    groups = find_duplicate_email_groups(email=email)
    summary = {
        "groups": len(groups),
        "merged_people": 0,
        "actions": [],
    }

    for dup_email, persons in groups:
        keep = pick_canonical_person(persons)
        if keep is None:
            continue

        duplicates = [person for person in persons if person.id != keep.id]
        for duplicate in duplicates:
            action = {
                "email": dup_email,
                "keep_id": str(keep.id),
                "merge_id": str(duplicate.id),
            }
            if dry_run:
                action["dry_run"] = True
                summary["actions"].append(action)
                continue

            merge_person(duplicate, into=keep)
            summary["merged_people"] += 1
            summary["actions"].append(action)

    return summary


def get_or_create_person_by_email(email: str, defaults: dict | None = None) -> tuple[Person, bool]:
    """
    Resolve a person by email without raising when duplicates exist.

    If duplicates are found, returns the canonical person (most leads, then oldest).
    """
    defaults = defaults or {}
    normalized = normalize_lead_email(email)
    if not normalized:
        raise ValueError("email is required")

    matches = list(
        Person.objects.filter(primary_email__iexact=normalized).order_by("created_at")
    )
    if len(matches) > 1:
        canonical = pick_canonical_person(matches)
        logger.warning(
            "Duplicate persons found for email %s; using canonical person %s",
            normalized,
            canonical.id if canonical else matches[0].id,
        )
        return canonical or matches[0], False
    if matches:
        return matches[0], False
    try:
        # Savepoint: callers run inside import/capture transactions, which a
        # bare IntegrityError would leave unusable for the re-read below.
        with transaction.atomic():
            return Person.objects.create(primary_email=normalized, **defaults), True
    except IntegrityError:
        matches = list(
            Person.objects.filter(primary_email__iexact=normalized).order_by("created_at")
        )
        if not matches:
            raise
        canonical = pick_canonical_person(matches) if len(matches) > 1 else matches[0]
        return canonical or matches[0], False


def get_or_create_person_by_phone(phone: str, defaults: dict | None = None) -> tuple[Person, bool]:
    """Resolve a person by phone without raising when duplicates exist."""
    defaults = defaults or {}
    normalized = _non_empty(phone)
    if not normalized:
        raise ValueError("phone is required")

    matches = list(Person.objects.filter(primary_phone=normalized).order_by("created_at"))
    if len(matches) > 1:
        canonical = pick_canonical_person(matches)
        logger.warning(
            "Duplicate persons found for phone %s; using canonical person %s",
            normalized,
            canonical.id if canonical else matches[0].id,
        )
        return canonical or matches[0], False
    # The "get" half, which this was missing: exactly one match fell through to
    # create and made a second person for the same number. Its counterpart
    # get_or_create_person_by_email has always had this, and primary_phone has
    # no unique constraint, so the IntegrityError below never caught it either.
    if matches:
        return matches[0], False
    try:
        with transaction.atomic():
            return Person.objects.create(primary_phone=normalized, **defaults), True
    except IntegrityError:
        matches = list(Person.objects.filter(primary_phone=normalized).order_by("created_at"))
        if not matches:
            raise
        canonical = pick_canonical_person(matches) if len(matches) > 1 else matches[0]
        return canonical or matches[0], False
