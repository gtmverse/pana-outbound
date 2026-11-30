"""Owned-event public listing: directory sync, review workflow, notifications."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from apps.forms.services.form_templates import is_owned_event
from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus

if TYPE_CHECKING:
    from apps.events.models.event import Event

logger = logging.getLogger(__name__)

PUBLIC_LISTING_ACTIVE = frozenset(
    {
        "pending_review",
        "public",
    }
)


def is_public_listing_active(event: Event) -> bool:
    return getattr(event, "public_listing_status", "private") in PUBLIC_LISTING_ACTIVE


def is_public_listing_toggle_on(status: str | None) -> bool:
    return (status or "private") in PUBLIC_LISTING_ACTIVE


def resolve_status_from_toggle(*, current_status: str, is_public: bool) -> str:
    if not is_public:
        return "private"
    if current_status == "public":
        return "public"
    return "pending_review"


def _location_line(event: Event) -> str:
    parts = [
        (event.city or "").strip(),
        (event.state or "").strip(),
        (event.country or "").strip(),
    ]
    compact = ", ".join(p for p in parts if p)
    if compact:
        return compact[:255]
    return (event.venue_name or "").strip()[:255]


def _event_format(event: Event) -> str:
    event_type = getattr(event, "event_type", None)
    if event_type and isinstance(getattr(event_type, "metadata", None), dict):
        return str(event_type.metadata.get("format_key") or "").strip()
    return ""


def _unique_directory_slug(base: str, *, exclude_entry_id=None) -> str:
    slug_base = slugify(base)[:200] or "event"
    slug = slug_base
    counter = 2
    while EventDirectoryEntry.objects.filter(slug=slug).exclude(
        id=exclude_entry_id
    ).exists():
        suffix = f"-{counter}"
        slug = f"{slug_base[: 255 - len(suffix)]}{suffix}"
        counter += 1
    return slug


def map_owned_event_to_directory_fields(event: Event) -> dict:
    workspace = getattr(event, "workspace", None)
    organiser = (workspace.name if workspace else "")[:255]
    location = _location_line(event)
    payload = {
        "source": "owned_event",
        "source_event_id": str(event.id),
        "source_workspace_id": str(event.workspace_id),
        "source_workspace_name": organiser,
    }
    custom = event.custom_fields_data if isinstance(event.custom_fields_data, dict) else {}
    if custom.get("event_url"):
        payload["event_url"] = custom["event_url"]

    return {
        "name": (event.name or "Untitled event")[:512],
        "slug": _unique_directory_slug(
            event.name or str(event.id),
            exclude_entry_id=getattr(event.directory_entry, "id", None),
        ),
        "start_date": event.start_date,
        "end_date": event.end_date,
        "event_dates_raw": "",
        "location": location,
        "format": _event_format(event),
        "industry": "",
        "short_description": (event.description or "")[:5000],
        "event_url": (custom.get("event_url") or "")[:1000],
        "ticket_url": (custom.get("ticket_url") or "")[:1000],
        "organiser_name": organiser,
        "logo_url": (event.cover_image or "")[:1000],
        "payload": payload,
        "source_item_id": str(event.id),
    }


def _platform_admin_emails() -> list[str]:
    from apps.platform.models.platform_admin import PlatformAdmin

    emails = list(
        PlatformAdmin.objects.filter(is_active=True)
        .select_related("user")
        .values_list("user__email", flat=True)
    )
    bootstrap = getattr(settings, "PLATFORM_ADMIN_EMAILS", "") or ""
    for raw in bootstrap.split(","):
        email = raw.strip().lower()
        if email and email not in {e.lower() for e in emails if e}:
            emails.append(email)
    return [e for e in emails if e]


def notify_platform_admins_for_review(event: Event, *, actor) -> None:
    recipients = _platform_admin_emails()
    if not recipients:
        logger.info(
            "No platform admin emails configured for owned event review %s",
            event.id,
        )
        return

    workspace = getattr(event, "workspace", None)
    workspace_name = workspace.name if workspace else "Workspace"
    actor_label = getattr(actor, "email", None) or "A user"
    subject = f"Owned event pending directory review: {event.name}"
    body = (
        f"{actor_label} submitted an owned event for public directory listing.\n\n"
        f"Event: {event.name}\n"
        f"Workspace: {workspace_name}\n"
        f"Event ID: {event.id}\n\n"
        "Review and publish the directory entry in the platform admin portal."
    )

    try:
        from django.core.mail import send_mail

        send_mail(
            subject=subject,
            message=body,
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None),
            recipient_list=recipients,
            fail_silently=True,
        )
    except Exception:
        logger.exception("Failed to email platform admins for event %s", event.id)


@transaction.atomic
def sync_directory_entry_for_event(
    event: Event,
    *,
    actor=None,
    directory_status: str | None = None,
) -> EventDirectoryEntry | None:
    if not is_owned_event(event):
        return None
    if event.public_listing_status == "private":
        return None

    fields = map_owned_event_to_directory_fields(event)
    if directory_status is None:
        directory_status = (
            EventDirectoryStatus.PUBLISHED
            if event.public_listing_status == "public"
            else EventDirectoryStatus.DRAFT
        )

    entry = event.directory_entry
    if entry is None:
        entry = EventDirectoryEntry.objects.create(
            **fields,
            status=directory_status,
            created_by=actor,
            updated_by=actor,
        )
        event.directory_entry = entry
        event.save(update_fields=["directory_entry", "updated_at"])
        return entry

    for key, value in fields.items():
        if key == "slug":
            continue
        setattr(entry, key, value)
    entry.status = directory_status
    entry.updated_by = actor
    entry.save()
    return entry


def archive_directory_entry_for_event(event: Event, *, actor=None) -> None:
    entry = event.directory_entry
    if entry is None:
        return
    entry.status = EventDirectoryStatus.ARCHIVED
    entry.updated_by = actor
    entry.save(update_fields=["status", "updated_by", "updated_at"])


@transaction.atomic
def apply_public_listing_for_owned_event(
    event: Event,
    *,
    is_public_listing: bool,
    actor,
    previous_status: str | None = None,
) -> str:
    """Apply visibility toggle for owned events. Returns new status."""
    if not is_owned_event(event):
        return getattr(event, "public_listing_status", "private")

    prev = previous_status or event.public_listing_status
    new_status = resolve_status_from_toggle(
        current_status=prev,
        is_public=is_public_listing,
    )
    now = timezone.now()
    update_fields = ["public_listing_status", "updated_at"]

    event.public_listing_status = new_status
    if new_status == "private":
        archive_directory_entry_for_event(event, actor=actor)
        if prev in PUBLIC_LISTING_ACTIVE:
            event.public_listing_reviewed_at = None
            event.public_listing_reviewed_by = None
            update_fields.extend(
                ["public_listing_reviewed_at", "public_listing_reviewed_by"]
            )
    else:
        if prev == "private":
            event.public_listing_requested_at = now
            update_fields.append("public_listing_requested_at")
        sync_directory_entry_for_event(event, actor=actor)
        if new_status == "pending_review" and prev == "private":
            notify_platform_admins_for_review(event, actor=actor)

    event.save(update_fields=update_fields)
    return new_status


@transaction.atomic
def on_directory_entry_status_changed(
    entry: EventDirectoryEntry,
    *,
    previous_status: str | None,
    reviewer,
) -> None:
    """Keep linked owned events in sync when platform admins publish/archive."""
    payload = entry.payload if isinstance(entry.payload, dict) else {}
    source_event_id = payload.get("source_event_id")
    if not source_event_id or payload.get("source") != "owned_event":
        return

    from apps.events.models.event import Event

    event = (
        Event.objects.filter(id=source_event_id)
        .select_related("directory_entry")
        .first()
    )
    if event is None:
        return

    if entry.status == EventDirectoryStatus.PUBLISHED:
        event.public_listing_status = Event.PublicListingStatus.PUBLIC
        event.public_listing_reviewed_at = timezone.now()
        event.public_listing_reviewed_by = reviewer
        if event.directory_entry_id != entry.id:
            event.directory_entry = entry
        event.save(
            update_fields=[
                "public_listing_status",
                "public_listing_reviewed_at",
                "public_listing_reviewed_by",
                "directory_entry",
                "updated_at",
            ]
        )
        return

    if entry.status == EventDirectoryStatus.ARCHIVED and previous_status in (
        EventDirectoryStatus.PUBLISHED,
        EventDirectoryStatus.DRAFT,
    ):
        event.public_listing_status = Event.PublicListingStatus.PRIVATE
        event.save(update_fields=["public_listing_status", "updated_at"])
