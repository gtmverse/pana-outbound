"""Embed published EventDirectoryEntry rows for Discover vector search.

Only `published` rows are indexed — drafts, archived, and empty-name rows are
cleared. Manual create/publish, CSV import, and sheet sync all reuse this
module so local and staging behave the same.
"""

from __future__ import annotations

import hashlib
import logging
import threading
from contextlib import contextmanager
from typing import Any, Iterable
from uuid import UUID

from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone

from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryStatus,
)

logger = logging.getLogger(__name__)

DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small"
DEFAULT_EMBEDDING_DIMS = 1536
MAX_EMBED_CHARS = 8000
EMBED_BATCH_SIZE = 100
VECTOR_SEARCH_MIN_SIMILARITY = 0.32

_skip_sync = threading.local()


def embedding_model_name() -> str:
    return (
        getattr(settings, "OPENAI_EMBEDDING_MODEL", "") or DEFAULT_EMBEDDING_MODEL
    ).strip() or DEFAULT_EMBEDDING_MODEL


def embeddings_enabled() -> bool:
    return bool((getattr(settings, "OPENAI_API_KEY", "") or "").strip())


@contextmanager
def skip_embedding_sync():
    """Disable per-row post_save embedding (use after bulk import + enqueue)."""
    prior = getattr(_skip_sync, "value", False)
    _skip_sync.value = True
    try:
        yield
    finally:
        _skip_sync.value = prior


def embedding_sync_skipped() -> bool:
    return bool(getattr(_skip_sync, "value", False))


def _payload_text(payload: dict[str, Any], *keys: str) -> str:
    for key in keys:
        value = payload.get(key)
        if value is None:
            continue
        text = str(value).strip()
        if text:
            return text
    return ""


def entry_embedding_text(entry: EventDirectoryEntry | Any) -> str:
    """Stable searchable document for one catalog row (import or manual)."""
    payload = getattr(entry, "payload", None)
    if not isinstance(payload, dict):
        payload = {}
    enriched = payload.get("enriched") if isinstance(payload.get("enriched"), dict) else {}
    venue = payload.get("venue") if isinstance(payload.get("venue"), dict) else {}

    start = getattr(entry, "start_date", None)
    end = getattr(entry, "end_date", None)
    dates = getattr(entry, "event_dates_raw", "") or ""
    if start or end:
        dates = f"{start or ''} to {end or ''}".strip(" to")

    lines = [
        f"Event: {getattr(entry, 'name', '') or ''}",
        f"Industry: {getattr(entry, 'industry', '') or ''}",
        f"Location: {getattr(entry, 'location', '') or ''}",
        f"Format: {getattr(entry, 'format', '') or ''}",
        f"Audience: {getattr(entry, 'audience_segment', '') or ''}",
        f"Price: {getattr(entry, 'price_bracket', '') or ''}",
        f"Dates: {dates}",
        f"Organiser: {getattr(entry, 'organiser_name', '') or ''}",
        f"City: {enriched.get('city') or venue.get('city') or ''}",
        f"Country: {enriched.get('country') or venue.get('country') or ''}",
        f"Region: {enriched.get('region') or venue.get('region') or ''}",
        getattr(entry, "short_description", "") or "",
        getattr(entry, "meta_title", "") or "",
        getattr(entry, "meta_description", "") or "",
        _payload_text(payload, "event_description", "Event Description"),
        _payload_text(payload, "who_should_attend", "Who should attend"),
        _payload_text(payload, "who_should_not_attend", "Who should not attend"),
    ]
    text = "\n".join(str(part).strip() for part in lines if str(part).strip())
    return text[:MAX_EMBED_CHARS]


def content_hash(text: str) -> str:
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()


def is_embeddable(entry: EventDirectoryEntry | Any) -> bool:
    status = getattr(entry, "status", "")
    name = (getattr(entry, "name", None) or "").strip()
    return status == EventDirectoryStatus.PUBLISHED and bool(name)


def _vector_literal(values: list[float]) -> str:
    return "[" + ",".join(repr(float(x)) for x in values) + "]"


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Call OpenAI embeddings. Empty strings are replaced with a period."""
    api_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not configured")
    if not texts:
        return []

    from openai import AuthenticationError, OpenAI

    model = embedding_model_name()
    cleaned = [(t or "").strip() or "." for t in texts]
    client = OpenAI(api_key=api_key)
    try:
        response = client.embeddings.create(model=model, input=cleaned)
    except AuthenticationError as exc:
        raise RuntimeError(
            "OPENAI_API_KEY was rejected by OpenAI. Put a valid key in "
            "backend/.env (not a Railway ${{shared.*}} placeholder) and retry."
        ) from exc
    try:
        from apps.billing.services.credits.providers import record_llm_usage

        record_llm_usage(
            provider="openai",
            usage=getattr(response, "usage", None),
            model=model,
        )
    except Exception:
        logger.exception("Failed to record directory-embedding OpenAI credits")

    by_index = {item.index: list(item.embedding) for item in response.data}
    return [by_index[i] for i in range(len(cleaned))]


def _clear_embedding_fields(entry: EventDirectoryEntry) -> None:
    entry.embedding = None
    entry.embedding_model = ""
    entry.embedding_hash = ""
    entry.embedding_updated_at = None


def _save_embedding_fields(entry: EventDirectoryEntry) -> None:
    prior = getattr(_skip_sync, "value", False)
    _skip_sync.value = True
    try:
        entry.save(
            update_fields=[
                "embedding",
                "embedding_model",
                "embedding_hash",
                "embedding_updated_at",
                "updated_at",
            ]
        )
    finally:
        _skip_sync.value = prior


def sync_entry_embedding(
    entry: EventDirectoryEntry,
    *,
    force: bool = False,
) -> str:
    """Embed, skip, or clear one row. Returns embedded|cleared|unchanged|skipped|error."""
    if not is_embeddable(entry):
        if entry.embedding or entry.embedding_hash:
            _clear_embedding_fields(entry)
            _save_embedding_fields(entry)
            return "cleared"
        return "skipped"

    if not embeddings_enabled():
        logger.warning(
            "Skipping directory embedding for %s: OPENAI_API_KEY is not set",
            entry.id,
        )
        return "skipped"

    text = entry_embedding_text(entry)
    digest = content_hash(text)
    model = embedding_model_name()
    if (
        not force
        and entry.embedding
        and entry.embedding_hash == digest
        and entry.embedding_model == model
    ):
        return "unchanged"

    try:
        vector = embed_texts([text])[0]
    except Exception:
        logger.exception("Failed to embed directory entry %s", entry.id)
        return "error"

    entry.embedding = vector
    entry.embedding_model = model
    entry.embedding_hash = digest
    entry.embedding_updated_at = timezone.now()
    _save_embedding_fields(entry)
    return "embedded"


def sync_entry_embedding_by_id(entry_id) -> str:
    entry = EventDirectoryEntry.objects.filter(id=entry_id).first()
    if not entry:
        return "missing"
    return sync_entry_embedding(entry)


def _embed_published_entries(
    entries: list[EventDirectoryEntry],
    *,
    force: bool = False,
    batch_size: int = EMBED_BATCH_SIZE,
) -> dict[str, int]:
    """Batch-embed already-fetched published rows. Does not clear unpublished."""
    stats = {"embedded": 0, "unchanged": 0, "skipped": 0, "errors": 0}
    if not entries:
        return stats
    if not embeddings_enabled():
        stats["skipped"] = len(entries)
        return stats

    model = embedding_model_name()
    size = max(1, min(int(batch_size or EMBED_BATCH_SIZE), 100))
    for start in range(0, len(entries), size):
        chunk = entries[start : start + size]
        to_embed: list[tuple[EventDirectoryEntry, str, str]] = []
        for entry in chunk:
            if not is_embeddable(entry):
                stats["skipped"] += 1
                continue
            text = entry_embedding_text(entry)
            digest = content_hash(text)
            if (
                not force
                and entry.embedding
                and entry.embedding_hash == digest
                and entry.embedding_model == model
            ):
                stats["unchanged"] += 1
                continue
            to_embed.append((entry, text, digest))

        if not to_embed:
            continue
        try:
            vectors = embed_texts([text for _, text, _ in to_embed])
        except RuntimeError:
            raise
        except Exception:
            logger.exception("Directory embedding batch failed (%s rows)", len(to_embed))
            stats["errors"] += len(to_embed)
            continue

        now = timezone.now()
        for (entry, _text, digest), vector in zip(to_embed, vectors):
            entry.embedding = vector
            entry.embedding_model = model
            entry.embedding_hash = digest
            entry.embedding_updated_at = now
            _save_embedding_fields(entry)
            stats["embedded"] += 1
        logger.info(
            "Directory embeddings progress: embedded=%s unchanged=%s skipped=%s errors=%s",
            stats["embedded"],
            stats["unchanged"],
            stats["skipped"],
            stats["errors"],
        )
    return stats


def sync_embeddings_for_ids(entry_ids: Iterable) -> dict[str, int]:
    """Index or clear the given rows. Used when admin publishes unpublished events."""
    ids = [eid for eid in entry_ids if eid]
    stats = {
        "embedded": 0,
        "unchanged": 0,
        "skipped": 0,
        "errors": 0,
        "cleared": 0,
    }
    if not ids:
        return stats

    stats["cleared"] = clear_embeddings_for_ids(ids)
    published = list(
        EventDirectoryEntry.objects.filter(
            id__in=ids,
            status=EventDirectoryStatus.PUBLISHED,
        )
    )
    embed_stats = _embed_published_entries(published, force=False)
    stats["embedded"] = embed_stats["embedded"]
    stats["unchanged"] = embed_stats["unchanged"]
    stats["skipped"] = embed_stats["skipped"]
    stats["errors"] = embed_stats["errors"]
    return stats


def backfill_published_embeddings(
    *,
    force: bool = False,
    limit: int | None = None,
    batch_size: int = EMBED_BATCH_SIZE,
    dry_run: bool = False,
) -> dict[str, int]:
    """Embed published catalog rows missing (or stale) vectors. Same command locally and in staging."""
    stats = {
        "scanned": 0,
        "embedded": 0,
        "unchanged": 0,
        "cleared": 0,
        "skipped": 0,
        "errors": 0,
    }
    qs = EventDirectoryEntry.objects.filter(
        status=EventDirectoryStatus.PUBLISHED
    ).order_by("updated_at")
    if limit:
        qs = qs[: max(1, int(limit))]

    entries = list(qs)
    stats["scanned"] = len(entries)
    if dry_run:
        stats["skipped"] = len(entries)
        return stats

    if not embeddings_enabled():
        raise RuntimeError("OPENAI_API_KEY is not configured")

    embed_stats = _embed_published_entries(
        entries, force=force, batch_size=batch_size
    )
    stats["embedded"] = embed_stats["embedded"]
    stats["unchanged"] = embed_stats["unchanged"]
    stats["skipped"] = embed_stats["skipped"]
    stats["errors"] = embed_stats["errors"]

    unpublished = EventDirectoryEntry.objects.exclude(
        status=EventDirectoryStatus.PUBLISHED
    ).exclude(embedding__isnull=True)
    if not dry_run:
        cleared = unpublished.update(
            embedding=None,
            embedding_model="",
            embedding_hash="",
            embedding_updated_at=None,
        )
        stats["cleared"] = cleared
    else:
        stats["cleared"] = unpublished.count()

    return stats


def clear_embeddings_for_ids(entry_ids: Iterable) -> int:
    ids = [eid for eid in entry_ids if eid]
    if not ids:
        return 0
    return (
        EventDirectoryEntry.objects.filter(id__in=ids)
        .exclude(status=EventDirectoryStatus.PUBLISHED)
        .update(
            embedding=None,
            embedding_model="",
            embedding_hash="",
            embedding_updated_at=None,
        )
    )


def search_directory_embeddings(
    query: str,
    *,
    limit: int = 50,
) -> dict[UUID, float]:
    """Return published entry id → cosine similarity. Empty dict if unavailable."""
    prompt = (query or "").strip()
    if not prompt or not embeddings_enabled():
        return {}
    if connection.vendor != "postgresql":
        return {}

    try:
        vector = embed_texts([prompt[:MAX_EMBED_CHARS]])[0]
    except Exception:
        logger.exception("Failed to embed Discover search prompt")
        return {}

    literal = _vector_literal(vector)
    sql = """
        SELECT id, 1 - (embedding <=> %s::vector) AS similarity
        FROM event_directory_entries
        WHERE status = %s
          AND review_status = 'approved'
          AND embedding IS NOT NULL
          AND (
            end_date >= CURRENT_DATE
            OR (end_date IS NULL AND start_date >= CURRENT_DATE)
          )
        ORDER BY embedding <=> %s::vector
        LIMIT %s
    """
    scores: dict[UUID, float] = {}
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                sql,
                [literal, EventDirectoryStatus.PUBLISHED, literal, int(limit)],
            )
            for entry_id, similarity in cursor.fetchall():
                try:
                    sim = float(similarity)
                except (TypeError, ValueError):
                    continue
                if sim < VECTOR_SEARCH_MIN_SIMILARITY:
                    continue
                scores[entry_id if isinstance(entry_id, UUID) else UUID(str(entry_id))] = sim
    except Exception:
        logger.exception("Directory vector search query failed")
        return {}
    return scores


def schedule_entry_embedding(entry_id) -> None:
    """Index a row after the surrounding transaction commits.

    Runs in-process. Celery-only enqueue was dropping admin publishes when no
    worker was listening (local runserver, Railway broker without this queue).
    """

    def _run():
        try:
            sync_entry_embedding_by_id(entry_id)
        except Exception:
            logger.exception("Directory embedding failed for %s", entry_id)

    try:
        transaction.on_commit(_run)
    except Exception:
        _run()


def enqueue_embed_missing_published() -> None:
    """After CSV import: embed published rows that still lack vectors."""
    if not embeddings_enabled():
        return

    def _start():
        try:
            backfill_published_embeddings(force=False)
        except Exception:
            logger.exception("Directory embedding backfill failed")

    try:
        transaction.on_commit(_start)
    except Exception:
        _start()
