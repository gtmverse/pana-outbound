"""Persist and serialize pre-event signal context on leads."""

from __future__ import annotations

from django.utils import timezone

from apps.leads.models import Lead
from apps.pre_event_signals.models import SocialSignal

_ENRICHMENT_SNAPSHOT_KEYS = (
    "status",
    "email",
    "phone",
    "company",
    "job_title",
    "industry",
    "website",
    "city",
    "country",
    "company_size",
    "annual_revenue",
    "employee_count",
    "result_tag",
    "linkedin_url",
    "twitter_url",
)


def build_pre_event_context(signal: SocialSignal) -> dict:
    """Full pre-event snapshot for durable storage on the lead."""
    enrichment = signal.enrichment_data or {}
    enrichment_snapshot = {
        key: enrichment[key]
        for key in _ENRICHMENT_SNAPSHOT_KEYS
        if enrichment.get(key) not in (None, "")
    }
    return {
        "signal_id": str(signal.id),
        "converted_at": timezone.now().isoformat(),
        "platform": signal.platform,
        "signal_type": signal.signal_type,
        "social_handle": signal.social_handle,
        "social_name": signal.social_name,
        "social_profile_url": signal.social_profile_url,
        "social_headline": signal.social_headline,
        "avatar_url": signal.avatar_url,
        "post_url": signal.post_url,
        "post_content": signal.post_content or "",
        "signal_date": signal.signal_date.isoformat() if signal.signal_date else None,
        "engagement_count": signal.engagement_count,
        "signal_score": signal.signal_score,
        "score_breakdown": signal.score_breakdown or {},
        "icp_score": signal.icp_score,
        "icp_score_breakdown": signal.icp_score_breakdown or {},
        "icp_match_status": signal.icp_match_status,
        "enrichment_snapshot": enrichment_snapshot,
    }


def persist_pre_event_context_on_lead(lead: Lead, signal: SocialSignal) -> None:
    """Merge signal snapshot into lead.raw_payload without dropping prior signals."""
    context = build_pre_event_context(signal)
    payload = dict(lead.raw_payload or {})

    signals_list = list(payload.get("pre_event_signals") or [])
    signals_list = [
        item
        for item in signals_list
        if item.get("signal_id") != context["signal_id"]
    ]
    signals_list.insert(0, context)

    payload["pre_event_signals"] = signals_list
    payload["pre_event_context"] = context
    payload["pre_event_signal_id"] = str(signal.id)
    payload["signal_type"] = signal.signal_type
    payload["platform"] = signal.platform
    payload["signal_score"] = signal.signal_score
    payload["pre_event_signal_score"] = signal.signal_score

    lead.raw_payload = payload
    lead.save(update_fields=["raw_payload"])


def serialize_pre_event_signal_for_lead(signal: SocialSignal) -> dict:
    """API shape for a linked social signal shown on a lead."""
    data = build_pre_event_context(signal)
    data["id"] = str(signal.id)
    data["review_status"] = signal.review_status
    data["scraped_at"] = signal.scraped_at.isoformat() if signal.scraped_at else None
    data["source"] = "signal"
    return data


def serialize_pre_event_snapshot(snapshot: dict) -> dict:
    """Normalize a stored raw_payload snapshot for the lead API."""
    if not isinstance(snapshot, dict):
        return {}
    data = dict(snapshot)
    data.setdefault("source", "snapshot")
    data.setdefault("id", data.get("signal_id"))
    return data


def list_pre_event_context_for_lead(lead: Lead, *, workspace_id) -> list[dict]:
    """Return linked signals, falling back to stored snapshots for legacy leads."""
    signals = (
        SocialSignal.objects.filter(lead=lead, workspace_id=workspace_id)
        .order_by("-signal_date", "-scraped_at")
    )
    if signals.exists():
        return [serialize_pre_event_signal_for_lead(signal) for signal in signals]

    payload = lead.raw_payload or {}
    snapshots = list(payload.get("pre_event_signals") or [])
    if not snapshots:
        legacy = payload.get("pre_event_context")
        if isinstance(legacy, dict):
            snapshots = [legacy]
        elif payload.get("pre_event_signal_id"):
            signal = SocialSignal.objects.filter(
                id=payload["pre_event_signal_id"],
                workspace_id=workspace_id,
            ).first()
            if signal:
                return [serialize_pre_event_signal_for_lead(signal)]

    return [serialize_pre_event_snapshot(item) for item in snapshots if item]
