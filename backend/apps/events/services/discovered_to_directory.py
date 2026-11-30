"""Promote AI DiscoveredEvent rows into draft EventDirectoryEntry for admin curation."""

from __future__ import annotations

import logging
from typing import Any

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.events.models.discovered_event import DiscoveredEvent, DiscoveredEventStatus
from apps.events.services.owned_event_public_listing import (
    _platform_admin_emails,
    _unique_directory_slug,
)
from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.platform.services.directory_taxonomy import apply_directory_taxonomy

logger = logging.getLogger(__name__)

SOURCE_KEY = "discovered_event"


def auto_submit_directory_enabled() -> bool:
    return bool(getattr(settings, "DISCOVERY_AUTO_SUBMIT_DIRECTORY", True))


def directory_notify_enabled() -> bool:
    return bool(getattr(settings, "DISCOVERY_DIRECTORY_NOTIFY", True))


def _discovered_source_item_id(discovered_id) -> str:
    return f"discovered:{discovered_id}"


def _location_line(row: DiscoveredEvent) -> str:
    p = row.payload if isinstance(row.payload, dict) else {}
    venue = p.get("venue") if isinstance(p.get("venue"), dict) else {}
    venue_name = str(p.get("venue_name") or venue.get("name") or "").strip()
    parts = [
        venue_name,
        (row.city or venue.get("city") or "").strip(),
        (venue.get("state") or "").strip(),
        (row.country or venue.get("country") or "").strip(),
    ]
    compact = ", ".join(part for part in parts if part)
    if compact:
        return compact[:255]
    return ""


def map_discovered_to_directory_fields(
    row: DiscoveredEvent,
    *,
    exclude_entry_id=None,
) -> dict[str, Any]:
    """Shape DiscoveredEvent → EventDirectoryEntry create/update fields (no status)."""
    p = row.payload if isinstance(row.payload, dict) else {}
    workspace = getattr(row, "workspace", None)
    workspace_name = (workspace.name if workspace else "")[:255]
    name = (row.event_name or p.get("event_name") or "Untitled event")[:512]
    event_url = str(p.get("event_url") or "")[:1000]
    ticket_url = str(p.get("registration_url") or p.get("ticket_url") or "")[:1000]
    image_url = str(
        p.get("image_url")
        or p.get("cover_image_url")
        or p.get("banner_url")
        or p.get("logo_url")
        or ""
    )[:1000]
    short = str(p.get("short_description") or "").strip()
    if not short:
        short = str(p.get("icp_fit_reason") or p.get("notes") or "")
    short = short[:5000]
    event_description = str(p.get("event_description") or "")[:5000]
    organiser = str(p.get("organiser_name") or (p.get("contact") or {}).get("organiser_name") or "")[:255]

    validation = p.get("validation") if isinstance(p.get("validation"), dict) else {}
    payload = {
        "source": SOURCE_KEY,
        "source_discovered_id": str(row.id),
        "source_workspace_id": str(row.workspace_id),
        "source_workspace_name": workspace_name,
        "discovered_validation_status": validation.get("status") or "",
        "discovered_icp_fit_score": row.icp_fit_score,
        "discovered_payload": {
            "category": row.category or p.get("category") or "",
            "event_type": row.event_type or p.get("event_type") or "",
            "region": row.region or p.get("region") or "",
            "scale": p.get("scale") or "",
            "expected_attendance": p.get("expected_attendance") or 0,
            "source_citations": p.get("source_citations") or [],
            "booth_pricing": p.get("booth_pricing") or [],
            "visitor_pass_pricing": p.get("visitor_pass_pricing") or [],
            "sponsorship_options": p.get("sponsorship_options") or [],
            "contact": p.get("contact") or {},
            "estimated_budget": p.get("estimated_budget") or {},
            "lead_forecast": p.get("lead_forecast") or {},
        },
        "event_description": event_description,
        "who_should_attend": str(p.get("who_should_attend") or "")[:500],
        "projected_attendees": p.get("projected_attendees"),
        "speaker_detail": str(p.get("speaker_detail") or "")[:500],
        "ticket_price_entry": str(p.get("ticket_price_entry") or "")[:255],
        "ticket_price_detail": str(p.get("ticket_price_detail") or "")[:255],
        "venue_name": str(p.get("venue_name") or "")[:255],
        "organiser_url": str(p.get("organiser_url") or "")[:1000],
    }

    dates_raw = ""
    if row.start_date and row.end_date and row.end_date != row.start_date:
        dates_raw = f"{row.start_date.isoformat()} – {row.end_date.isoformat()}"
    elif row.start_date:
        dates_raw = row.start_date.isoformat()

    return apply_directory_taxonomy({
        "name": name,
        "slug": _unique_directory_slug(name, exclude_entry_id=exclude_entry_id),
        "start_date": row.start_date,
        "end_date": row.end_date,
        "event_dates_raw": dates_raw[:255],
        "location": _location_line(row),
        "format": str(p.get("format") or row.event_type or p.get("event_type") or "")[:64],
        "industry": str(row.category or p.get("category") or "")[:128],
        "short_description": short,
        "event_url": event_url,
        "ticket_url": ticket_url,
        "organiser_name": organiser,
        "logo_url": image_url,
        "payload": payload,
        "source_item_id": _discovered_source_item_id(row.id)[:64],
    })


def find_directory_entry_for_discovered(row: DiscoveredEvent) -> EventDirectoryEntry | None:
    sid = _discovered_source_item_id(row.id)
    existing = EventDirectoryEntry.objects.filter(source_item_id=sid).first()
    if existing:
        return existing
    return (
        EventDirectoryEntry.objects.filter(
            payload__source_discovered_id=str(row.id)
        ).first()
    )


def _mark_discovered_submitted(
    row: DiscoveredEvent,
    entry: EventDirectoryEntry,
    *,
    auto: bool = False,
) -> None:
    payload = dict(row.payload or {})
    payload["directory_submission"] = {
        "entry_id": str(entry.id),
        "status": entry.status,
        "submitted_at": timezone.now().isoformat(),
        "auto": bool(auto),
    }
    row.payload = payload
    row.save(update_fields=["payload", "updated_at"])


def notify_platform_admins_of_ai_directory_drafts(
    *,
    workspace,
    created_entries: list[EventDirectoryEntry],
    prompt: str = "",
    actor=None,
) -> None:
    """Email platform admins a digest when new AI drafts hit Unpublished."""
    if not directory_notify_enabled() or not created_entries:
        return
    recipients = _platform_admin_emails()
    if not recipients:
        logger.info(
            "No platform admin emails for AI directory draft notify (%s new)",
            len(created_entries),
        )
        return

    workspace_name = getattr(workspace, "name", None) or "Workspace"
    actor_label = getattr(actor, "email", None) or "AI Discover"
    names = [e.name for e in created_entries[:12]]
    more = len(created_entries) - len(names)
    listing = "\n".join(f"  • {n}" for n in names)
    if more > 0:
        listing += f"\n  …and {more} more"

    prompt_line = f'\nSearch prompt: "{prompt}"\n' if prompt else "\n"
    subject = (
        f"{len(created_entries)} AI event"
        f"{'s' if len(created_entries) != 1 else ''} "
        f"added to Unpublished directory"
    )
    body = (
        f"{actor_label} ran Discover in workspace “{workspace_name}”.\n"
        f"{prompt_line}"
        f"New draft entries awaiting curation ({len(created_entries)}):\n"
        f"{listing}\n\n"
        "Review them in Platform → Event Directory → Review.\n"
        f"{getattr(settings, 'FRONTEND_URL', '').rstrip('/')}/platform/event-directory?tab=review"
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
        logger.exception(
            "Failed to email platform admins for AI directory drafts (%s)",
            workspace_name,
        )


def submit_discovered_to_directory(
    row: DiscoveredEvent,
    *,
    actor=None,
    auto: bool = False,
) -> tuple[EventDirectoryEntry, bool]:
    """
    Create or refresh a **draft** directory entry for onboarding validation.

    Returns (entry, created).
    Never publishes — onboarding publishes from platform Unpublished tab.
    """
    if row.status == DiscoveredEventStatus.DISMISSED:
        raise ValueError("Cannot submit a dismissed discovered event")
    if row.status == DiscoveredEventStatus.CONVERTED:
        raise ValueError("Cannot submit a converted discovered event")

    existing = find_directory_entry_for_discovered(row)
    if existing and existing.status == EventDirectoryStatus.PUBLISHED:
        _mark_discovered_submitted(row, existing, auto=auto)
        return existing, False

    fields = map_discovered_to_directory_fields(
        row,
        exclude_entry_id=getattr(existing, "id", None),
    )
    from apps.events.services.discovery_verify import find_directory_by_url

    linked = find_directory_by_url(
        fields.get("event_url") or "",
        start=row.start_date,
        exclude_id=getattr(existing, "id", None),
    )
    if linked is not None:
        _mark_discovered_submitted(row, linked, auto=auto)
        return linked, False

    from django.conf import settings as django_settings

    from apps.events.services.discovery_verify import (
        apply_verified_values,
        find_directory_duplicate,
        page_text_for_url,
        verification_from_page,
    )
    from apps.platform.models.event_directory import (
        DirectoryEntrySource,
        DirectoryReviewStatus,
        DirectoryVerificationStatus,
    )

    fields["source"] = DirectoryEntrySource.AI_DISCOVERY
    fields["review_status"] = DirectoryReviewStatus.PENDING
    fields["source_url"] = (fields.get("event_url") or "")[:1000]
    payload = dict(fields.get("payload") or {})
    ai_proposed = {
        "name": fields.get("name") or "",
        "location": fields.get("location") or "",
        "start_date": fields["start_date"].isoformat() if fields.get("start_date") else "",
        "end_date": fields["end_date"].isoformat() if fields.get("end_date") else "",
        "event_url": fields.get("event_url") or "",
        "short_description": fields.get("short_description") or "",
        "event_description": payload.get("event_description") or "",
        "organiser_name": fields.get("organiser_name") or "",
        "format": fields.get("format") or "",
        "logo_url": fields.get("logo_url") or "",
        "who_should_attend": payload.get("who_should_attend") or "",
        "projected_attendees": payload.get("projected_attendees"),
        "speaker_detail": payload.get("speaker_detail") or "",
        "ticket_price_entry": payload.get("ticket_price_entry") or "",
        "venue_name": payload.get("venue_name") or "",
    }
    payload["ai_proposed"] = ai_proposed
    report = None
    if getattr(django_settings, "DISCOVERY_PAGE_CORROBORATE", True):
        page_text = page_text_for_url(fields.get("event_url") or "")
        report = verification_from_page(
            name=fields.get("name") or "",
            start=fields.get("start_date"),
            end=fields.get("end_date"),
            location=fields.get("location") or "",
            page_text=page_text,
        )
        apply_verified_values(fields, report)
        if report.get("verification_status") == DirectoryVerificationStatus.VERIFIED:
            fields["verified_at"] = timezone.now()
        payload["verification"] = {
            "confidence": report.get("confidence"),
            "checks": report.get("checks") or {},
            "page_url": fields.get("source_url") or "",
        }
    duplicate = find_directory_duplicate(
        name=row.event_name or fields.get("name") or "",
        event_url=fields.get("event_url") or "",
        start=row.start_date,
        city=(row.city or fields.get("location") or ""),
        exclude_id=getattr(existing, "id", None),
    )
    if duplicate is not None:
        payload["duplicate_warning"] = f"Possible duplicate of {duplicate.name}"
        payload["duplicate_of"] = str(duplicate.id)
    fields["payload"] = payload
    if actor is not None and getattr(actor, "is_authenticated", False):
        fields["discovered_by"] = actor

    protected = {
        "name",
        "short_description",
        "meta_description",
        "event_url",
        "source_url",
        "ticket_url",
        "start_date",
        "end_date",
        "event_dates_raw",
        "location",
    }
    with transaction.atomic():
        if existing is not None and existing.review_status in (
            DirectoryReviewStatus.REJECTED,
            DirectoryReviewStatus.APPROVED,
        ):
            kept = dict(existing.payload or {}) if isinstance(existing.payload, dict) else {}
            if payload.get("verification"):
                kept["verification"] = payload["verification"]
            kept["ai_proposed"] = ai_proposed
            existing.payload = kept
            existing.save(update_fields=["payload", "updated_at"])
            _mark_discovered_submitted(row, existing, auto=auto)
            return existing, False

        if existing is None:
            entry = EventDirectoryEntry.objects.create(
                **fields,
                status=EventDirectoryStatus.DRAFT,
                created_by=actor,
                updated_by=actor,
            )
            _mark_discovered_submitted(row, entry, auto=auto)
            logger.info(
                "Submitted discovered %s → draft directory %s (auto=%s)",
                row.id,
                entry.id,
                auto,
            )
            return entry, True

    for key, value in fields.items():
        if key in ("slug", "source"):
            continue
        current = getattr(existing, key, None)
        if key in protected and current not in (None, "", [], {}):
            continue
        if key in ("start_date", "end_date", "event_dates_raw") and not value and current:
            continue
        if key == "payload" and isinstance(current, dict):
            merged = dict(current)
            merged.update(value or {})
            value = merged
        setattr(existing, key, value)
    if existing.status == EventDirectoryStatus.ARCHIVED:
        existing.status = EventDirectoryStatus.DRAFT
    elif existing.status != EventDirectoryStatus.PUBLISHED:
        existing.status = EventDirectoryStatus.DRAFT
    existing.updated_by = actor
    existing.save()
    _mark_discovered_submitted(row, existing, auto=auto)
    return existing, False


def submit_discovered_ids_to_directory(
    workspace_id,
    discovered_ids: list,
    *,
    actor=None,
    auto: bool = False,
    prompt: str = "",
    notify: bool | None = None,
) -> dict[str, Any]:
    """Batch submit. Returns stats + per-id results. Optionally emails admins."""
    from apps.workspaces.models import Workspace

    stats = {"created": 0, "updated": 0, "skipped": 0, "errors": 0}
    results: list[dict[str, Any]] = []
    created_entries: list[EventDirectoryEntry] = []
    rows = DiscoveredEvent.objects.filter(
        workspace_id=workspace_id,
        id__in=discovered_ids,
    ).exclude(status=DiscoveredEventStatus.DISMISSED)

    by_id = {str(r.id): r for r in rows}
    for raw_id in discovered_ids:
        key = str(raw_id)
        row = by_id.get(key)
        if not row:
            stats["skipped"] += 1
            results.append({"id": key, "ok": False, "error": "not_found"})
            continue
        try:
            entry, created = submit_discovered_to_directory(
                row, actor=actor, auto=auto
            )
            if created:
                stats["created"] += 1
                created_entries.append(entry)
            else:
                stats["updated"] += 1
            results.append(
                {
                    "id": key,
                    "ok": True,
                    "created": created,
                    "directory_entry_id": str(entry.id),
                    "directory_status": entry.status,
                }
            )
        except Exception as exc:
            logger.warning("Submit discovered %s failed: %s", key, exc)
            stats["errors"] += 1
            results.append({"id": key, "ok": False, "error": str(exc)})

    should_notify = directory_notify_enabled() if notify is None else notify
    if should_notify and created_entries:
        workspace = Workspace.objects.filter(id=workspace_id).first()
        notify_platform_admins_of_ai_directory_drafts(
            workspace=workspace,
            created_entries=created_entries,
            prompt=prompt,
            actor=actor,
        )

    return {"stats": stats, "results": results}


def auto_submit_matched_to_directory(
    workspace_id,
    matched_ids: list[str],
    *,
    actor=None,
    prompt: str = "",
) -> dict[str, Any]:
    """Auto-push matched AI Discover rows into Unpublished drafts."""
    if not auto_submit_directory_enabled():
        return {
            "stats": {"created": 0, "updated": 0, "skipped": 0, "errors": 0},
            "results": [],
            "disabled": True,
        }
    if not matched_ids:
        return {
            "stats": {"created": 0, "updated": 0, "skipped": 0, "errors": 0},
            "results": [],
        }
    return submit_discovered_ids_to_directory(
        workspace_id,
        matched_ids,
        actor=actor,
        auto=True,
        prompt=prompt,
        notify=True,
    )
