"""Promote reviewed site-scrape entities into event intelligence + PES seeds."""

from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

DIRECTORY_INTEL_KEY = "site_intelligence"


def _entity_snapshot(entity) -> dict[str, Any]:
    return {
        "id": str(entity.id),
        "entity_type": entity.entity_type,
        "name": entity.name or "",
        "title": entity.title or "",
        "company": entity.company or "",
        "tier": entity.tier or "",
        "bio": entity.bio or "",
        "name_en": entity.name_en or "",
        "title_en": entity.title_en or "",
        "company_en": entity.company_en or "",
        "tier_en": entity.tier_en or "",
        "bio_en": entity.bio_en or "",
        "photo_url": entity.photo_url or "",
        "website": entity.website or "",
        "linkedin_url": entity.linkedin_url or "",
        "twitter_url": entity.twitter_url or "",
        "confidence": float(entity.confidence or 0),
        "raw": entity.raw if isinstance(entity.raw, dict) else {},
    }


def _speaker_handles_from_entities(entities) -> list[dict[str, str]]:
    handles: list[dict[str, str]] = []
    for entity in entities:
        if isinstance(entity, dict):
            et = entity.get("entity_type")
            linkedin = (entity.get("linkedin_url") or "").strip()
            twitter = (entity.get("twitter_url") or "").strip()
        else:
            et = getattr(entity, "entity_type", None)
            linkedin = (getattr(entity, "linkedin_url", None) or "").strip()
            twitter = (getattr(entity, "twitter_url", None) or "").strip()

        if et != "speaker":
            continue
        if linkedin:
            handles.append({"platform": "linkedin", "handle": linkedin})
        if twitter:
            handles.append({"platform": "twitter", "handle": twitter})
    return handles


def _upsert_intelligence_from_scrape_entity(
    *,
    event,
    scrape_entity,
    directory_entry=None,
    job=None,
):
    from apps.events.models.intelligence import EventIntelligenceEntity

    defaults = {
        "directory_entry": directory_entry,
        "source_scrape_job": job,
        "entity_type": scrape_entity.entity_type,
        "name": scrape_entity.name or "",
        "title": scrape_entity.title or "",
        "company": scrape_entity.company or "",
        "tier": scrape_entity.tier or "",
        "bio": scrape_entity.bio or "",
        "name_en": scrape_entity.name_en or "",
        "title_en": scrape_entity.title_en or "",
        "company_en": scrape_entity.company_en or "",
        "tier_en": scrape_entity.tier_en or "",
        "bio_en": scrape_entity.bio_en or "",
        "photo_url": scrape_entity.photo_url or "",
        "website": scrape_entity.website or "",
        "linkedin_url": scrape_entity.linkedin_url or "",
        "twitter_url": scrape_entity.twitter_url or "",
        "confidence": float(scrape_entity.confidence or 0.5),
        "raw": scrape_entity.raw if isinstance(scrape_entity.raw, dict) else {},
    }
    obj, created = EventIntelligenceEntity.objects.update_or_create(
        event=event,
        source_scrape_entity=scrape_entity,
        defaults=defaults,
    )
    return obj, created


def _upsert_intelligence_from_snapshot(
    *,
    event,
    snapshot: dict[str, Any],
    directory_entry=None,
    job=None,
):
    from apps.events.models.intelligence import EventIntelligenceEntity
    from apps.platform.models.site_scrape import SiteScrapeEntity

    source_id = snapshot.get("id")
    source_entity = None
    if source_id:
        source_entity = SiteScrapeEntity.objects.filter(id=source_id).first()

    if source_entity is not None:
        return _upsert_intelligence_from_scrape_entity(
            event=event,
            scrape_entity=source_entity,
            directory_entry=directory_entry,
            job=job,
        )

    # Fallback: match by type + name + company
    name = (snapshot.get("name") or "").strip()
    company = (snapshot.get("company") or "").strip()
    entity_type = snapshot.get("entity_type") or "other"
    existing = (
        EventIntelligenceEntity.objects.filter(
            event=event,
            entity_type=entity_type,
            name__iexact=name,
            company__iexact=company,
            source_scrape_entity__isnull=True,
        ).first()
        if name
        else None
    )
    fields = {
        "directory_entry": directory_entry,
        "source_scrape_job": job,
        "entity_type": entity_type,
        "name": name,
        "title": snapshot.get("title") or "",
        "company": company,
        "tier": snapshot.get("tier") or "",
        "bio": snapshot.get("bio") or "",
        "name_en": snapshot.get("name_en") or "",
        "title_en": snapshot.get("title_en") or "",
        "company_en": snapshot.get("company_en") or "",
        "tier_en": snapshot.get("tier_en") or "",
        "bio_en": snapshot.get("bio_en") or "",
        "photo_url": snapshot.get("photo_url") or "",
        "website": snapshot.get("website") or "",
        "linkedin_url": snapshot.get("linkedin_url") or "",
        "twitter_url": snapshot.get("twitter_url") or "",
        "confidence": float(snapshot.get("confidence") or 0.5),
        "raw": snapshot.get("raw") if isinstance(snapshot.get("raw"), dict) else {},
    }
    if existing:
        for key, value in fields.items():
            setattr(existing, key, value)
        existing.save()
        return existing, False
    obj = EventIntelligenceEntity.objects.create(event=event, **fields)
    return obj, True


def seed_signal_handles_from_intelligence(event, entities) -> int:
    """Merge LinkedIn/Twitter URLs from speaker entities into PES config."""
    from apps.pre_event_signals.models import PreEventSignalConfig
    from apps.pre_event_signals.services.speaker_discovery import merge_speaker_handles

    speakers = [
        e
        for e in entities
        if (
            e.get("entity_type")
            if isinstance(e, dict)
            else getattr(e, "entity_type", None)
        )
        == "speaker"
    ]
    new_handles = _speaker_handles_from_entities(speakers)
    if not new_handles:
        return 0

    config, _ = PreEventSignalConfig.objects.get_or_create(
        event=event,
        defaults={"workspace_id": event.workspace_id},
    )
    before = len(config.speaker_handles or [])
    config.speaker_handles = merge_speaker_handles(config.speaker_handles, new_handles)
    config.save(update_fields=["speaker_handles", "updated_at"])
    return max(0, len(config.speaker_handles or []) - before)


def write_directory_intelligence_pack(directory_entry, job, entities) -> dict[str, Any]:
    """Persist confirmed entities on the directory entry for later import."""
    pack = {
        "job_id": str(job.id),
        "seed_url": job.seed_url,
        "published_at": timezone.now().isoformat(),
        "entity_count": len(entities),
        "entities": [_entity_snapshot(e) for e in entities],
    }
    payload = dict(directory_entry.payload or {})
    payload[DIRECTORY_INTEL_KEY] = pack
    directory_entry.payload = payload
    directory_entry.save(update_fields=["payload", "updated_at"])
    return pack


@transaction.atomic
def attach_site_scrape_job(
    job,
    *,
    directory_entry_id: UUID | str | None = None,
    event_id: UUID | str | None = None,
):
    """Link a scrape job to a directory entry and/or workspace event."""
    from apps.events.models import Event
    from apps.platform.models.event_directory import EventDirectoryEntry

    update_fields = ["updated_at"]
    if directory_entry_id is not None:
        if directory_entry_id == "" or directory_entry_id is False:
            job.directory_entry = None
        else:
            job.directory_entry = EventDirectoryEntry.objects.get(id=directory_entry_id)
        update_fields.append("directory_entry")
    if event_id is not None:
        if event_id == "" or event_id is False:
            job.target_event = None
        else:
            job.target_event = Event.objects.get(id=event_id)
        update_fields.append("target_event")
    job.save(update_fields=update_fields)
    return job


@transaction.atomic
def publish_confirmed_site_scrape(
    job,
    *,
    event=None,
    directory_entry=None,
    seed_signal_handles: bool = True,
    entity_types: list[str] | None = None,
) -> dict[str, Any]:
    """
    Publish confirmed entities from a site scrape.

    - Always writes a directory pack when directory_entry is set (job or arg).
    - When event is set, upserts EventIntelligenceEntity rows and optionally
      seeds PreEventSignalConfig.speaker_handles.
    """
    from apps.platform.models.site_scrape import SiteScrapeEntity

    directory_entry = directory_entry or job.directory_entry
    event = event or job.target_event
    if not event and not directory_entry:
        raise ValueError(
            "Attach a directory entry or workspace event before publishing."
        )

    qs = SiteScrapeEntity.objects.filter(
        job=job,
        review_status=SiteScrapeEntity.ReviewStatus.CONFIRMED,
    )
    if entity_types:
        qs = qs.filter(entity_type__in=entity_types)
    entities = list(qs.order_by("entity_type", "name"))
    if not entities:
        raise ValueError("No confirmed entities to publish. Confirm rows first.")

    created = 0
    updated = 0
    handles_added = 0
    directory_pack = None

    if directory_entry:
        directory_pack = write_directory_intelligence_pack(
            directory_entry, job, entities
        )
        if not job.directory_entry_id:
            job.directory_entry = directory_entry

    if event:
        if not job.target_event_id:
            job.target_event = event
        for scrape_entity in entities:
            _, was_created = _upsert_intelligence_from_scrape_entity(
                event=event,
                scrape_entity=scrape_entity,
                directory_entry=directory_entry,
                job=job,
            )
            if was_created:
                created += 1
            else:
                updated += 1
        if seed_signal_handles:
            handles_added = seed_signal_handles_from_intelligence(event, entities)

    job.published_at = timezone.now()
    job.publish_stats = {
        "entity_count": len(entities),
        "created": created,
        "updated": updated,
        "handles_added": handles_added,
        "directory_entry_id": str(directory_entry.id) if directory_entry else None,
        "event_id": str(event.id) if event else None,
        "published_at": job.published_at.isoformat(),
    }
    job.save(
        update_fields=[
            "directory_entry",
            "target_event",
            "published_at",
            "publish_stats",
            "updated_at",
        ]
    )

    return {
        "job_id": str(job.id),
        "entity_count": len(entities),
        "created": created,
        "updated": updated,
        "handles_added": handles_added,
        "directory_entry_id": str(directory_entry.id) if directory_entry else None,
        "event_id": str(event.id) if event else None,
        "directory_pack": bool(directory_pack),
        "published_at": job.published_at.isoformat(),
    }


def resolve_event_directory_entry(event):
    """Resolve curated directory entry for a workspace event."""
    from apps.platform.models.event_directory import EventDirectoryEntry

    if getattr(event, "directory_entry_id", None):
        return event.directory_entry

    custom = event.custom_fields_data if isinstance(event.custom_fields_data, dict) else {}
    entry_id = custom.get("directory_entry_id")
    if entry_id:
        return EventDirectoryEntry.objects.filter(id=entry_id).first()
    return None


@transaction.atomic
def import_directory_intelligence_to_event(
    event,
    *,
    seed_signal_handles: bool = True,
) -> dict[str, Any]:
    """Copy directory site_intelligence pack onto a workspace event."""
    from apps.platform.models.site_scrape import SiteScrapeJob

    directory_entry = resolve_event_directory_entry(event)
    if not directory_entry:
        raise ValueError("This event is not linked to a directory entry.")

    payload = directory_entry.payload if isinstance(directory_entry.payload, dict) else {}
    pack = payload.get(DIRECTORY_INTEL_KEY) or {}
    snapshots = pack.get("entities") or []
    if not snapshots:
        raise ValueError(
            "No published site intelligence on the linked directory entry yet."
        )

    job = None
    job_id = pack.get("job_id")
    if job_id:
        job = SiteScrapeJob.objects.filter(id=job_id).first()

    created = 0
    updated = 0
    for snapshot in snapshots:
        if not isinstance(snapshot, dict):
            continue
        _, was_created = _upsert_intelligence_from_snapshot(
            event=event,
            snapshot=snapshot,
            directory_entry=directory_entry,
            job=job,
        )
        if was_created:
            created += 1
        else:
            updated += 1

    handles_added = 0
    if seed_signal_handles:
        handles_added = seed_signal_handles_from_intelligence(event, snapshots)

    return {
        "directory_entry_id": str(directory_entry.id),
        "entity_count": len(snapshots),
        "created": created,
        "updated": updated,
        "handles_added": handles_added,
        "job_id": str(job.id) if job else job_id,
    }


def apply_intelligence_speakers_to_signals(event) -> dict[str, Any]:
    """Re-seed PES speaker_handles from event intelligence speakers."""
    from apps.events.models.intelligence import EventIntelligenceEntity

    speakers = list(
        EventIntelligenceEntity.objects.filter(
            event=event,
            entity_type=EventIntelligenceEntity.EntityType.SPEAKER,
        )
    )
    added = seed_signal_handles_from_intelligence(event, speakers)
    return {"speaker_count": len(speakers), "handles_added": added}
