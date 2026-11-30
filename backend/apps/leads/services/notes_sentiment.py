"""Lead notes sentiment scoring — LLM when available, keyword fallback."""

from __future__ import annotations

import hashlib
import logging
from typing import Any

logger = logging.getLogger(__name__)


def keyword_notes_sentiment_score(notes: str) -> int:
    text = (notes or "").lower()
    if not text:
        return 50
    positive = (
        "excited",
        "interested",
        "great",
        "positive",
        "keen",
        "ready",
        "urgent",
        "looking forward",
        "budget approved",
    )
    negative = (
        "not interested",
        "no budget",
        "delay",
        "postpone",
        "negative",
        "unqualified",
        "do not contact",
        "not a fit",
    )
    if any(word in text for word in negative):
        return 20
    if any(word in text for word in positive):
        return 85
    return 50


def score_notes_sentiment(notes: str, *, use_llm: bool = True) -> tuple[int, str]:
    """Return (score 0–100, source: llm|keyword|empty)."""
    text = (notes or "").strip()
    if not text:
        return 50, "empty"

    if use_llm:
        try:
            from common.openai_json import is_ai_available, openai_json_chat

            if is_ai_available():
                result = openai_json_chat(
                    system=(
                        "You score B2B sales lead notes for buying intent and qualification. "
                        "Return JSON only: {\"score\": <integer 0-100>}. "
                        "0 = strongly negative or unqualified, 50 = neutral or unclear, "
                        "100 = highly positive with clear buying intent."
                    ),
                    user=f"Lead notes:\n{text[:4000]}",
                )
                score = int(result.get("score", 50))
                return max(0, min(100, score)), "llm"
        except Exception:
            logger.exception("LLM notes sentiment failed; using keyword fallback")

    return keyword_notes_sentiment_score(text), "keyword"


def _notes_hash(notes: str) -> str:
    return hashlib.sha256(notes.encode("utf-8")).hexdigest()


def resolve_notes_sentiment_for_lead(lead) -> tuple[int, str, bool]:
    """
    Resolve sentiment for a lead, caching in raw_payload when notes change.

    Returns (score, source, raw_payload_updated).
    """
    notes = (lead.notes or "").strip()
    if not notes:
        return 50, "empty", False

    payload: dict[str, Any] = (
        dict(lead.raw_payload) if isinstance(lead.raw_payload, dict) else {}
    )
    cache = payload.get("notes_sentiment") or {}
    notes_hash = _notes_hash(notes)
    if cache.get("hash") == notes_hash and isinstance(cache.get("score"), int):
        return cache["score"], cache.get("source", "cached"), False

    from apps.billing.services.credits.context import credits_scope

    with credits_scope(
        workspace_id=getattr(lead, "workspace_id", None),
        feature="notes_sentiment",
        reference_type="lead",
        reference_id=str(lead.id),
    ):
        score, source = score_notes_sentiment(notes)
    payload["notes_sentiment"] = {
        "hash": notes_hash,
        "score": score,
        "source": source,
    }
    lead.raw_payload = payload
    return score, source, True
