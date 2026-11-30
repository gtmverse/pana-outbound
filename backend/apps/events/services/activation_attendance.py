"""Lead ↔ activity (activation) attendance via QR scans and capture_activation."""

from __future__ import annotations

from collections import defaultdict
from typing import Iterable
from uuid import UUID

from apps.events.models.activation import EventActivation
from apps.leads.models import Lead
from apps.qr.models import QRCode, QRScan


def _serialize_activation_brief(activation: EventActivation) -> dict:
    tt = getattr(activation, "touchpoint_type", None)
    return {
        "id": str(activation.id),
        "name": activation.name,
        "touchpoint_type_name": getattr(tt, "name", None),
        "color": getattr(tt, "color", None) or "#6B7280",
        "event_id": str(activation.event_id) if activation.event_id else None,
    }


def _add_activation(bucket: dict, activation: EventActivation | None) -> None:
    if activation is None:
        return
    bucket[str(activation.id)] = _serialize_activation_brief(activation)


def build_activations_attended_by_lead(
    lead_ids: Iterable,
) -> dict[str, list[dict]]:
    """Map lead_id (str) → distinct activation briefs from scans + capture_activation."""
    ids = [lid for lid in lead_ids if lid]
    if not ids:
        return {}

    by_lead: dict[str, dict[str, dict]] = defaultdict(dict)

    scans = (
        QRScan.objects.filter(
            lead_id__in=ids,
            qr_code__activation_id__isnull=False,
        )
        .select_related("qr_code__activation__touchpoint_type")
        .only("lead_id", "qr_code__activation_id")
    )
    for scan in scans.iterator(chunk_size=500):
        activation = getattr(scan.qr_code, "activation", None)
        if activation is None:
            continue
        _add_activation(by_lead[str(scan.lead_id)], activation)

    leads = (
        Lead.objects.filter(id__in=ids, capture_activation_id__isnull=False)
        .select_related("capture_activation__touchpoint_type")
        .only("id", "capture_activation_id")
    )
    for lead in leads.iterator(chunk_size=500):
        _add_activation(
            by_lead[str(lead.id)],
            getattr(lead, "capture_activation", None),
        )

    return {lid: list(acts.values()) for lid, acts in by_lead.items()}


def activations_attended_for_lead(lead: Lead) -> list[dict]:
    return build_activations_attended_by_lead([lead.id]).get(str(lead.id), [])


def resolve_qr_and_activation_from_attribution(
    attribution: dict | None,
) -> tuple[QRCode | None, EventActivation | None]:
    """Resolve QR + activation from form submission attribution keys."""
    if not isinstance(attribution, dict):
        return None, None

    qr = None
    activation = None

    qr_slug = (attribution.get("qr_slug") or "").strip()
    if qr_slug:
        qr = (
            QRCode.objects.filter(slug=qr_slug)
            .select_related("activation__touchpoint_type", "event")
            .first()
        )
        if qr is not None and qr.activation_id:
            activation = qr.activation

    if activation is None:
        raw_act = (attribution.get("activation_id") or "").strip()
        if raw_act:
            try:
                UUID(str(raw_act))
            except (TypeError, ValueError):
                raw_act = ""
            if raw_act:
                activation = (
                    EventActivation.objects.filter(id=raw_act)
                    .select_related("touchpoint_type")
                    .first()
                )

    return qr, activation


def link_lead_to_qr_scan(qr: QRCode, lead: Lead) -> QRScan | None:
    """Attach lead to the most recent unmatched scan for this QR (form / ungated)."""
    scan = (
        QRScan.objects.filter(qr_code_id=qr.id, lead__isnull=True)
        .order_by("-scanned_at")
        .first()
    )
    if scan is None:
        return None
    scan.lead = lead
    scan.save(update_fields=["lead"])
    return scan


def apply_activation_to_lead(
    lead: Lead,
    *,
    activation: EventActivation | None,
    qr: QRCode | None = None,
    log_visit: bool = True,
) -> None:
    """
    Persist first-capture activation and link QR scan when available.

    Multi-activity attendance is collected via QRScan rows; capture_activation
    is only set when empty (first attribution wins).
    """
    if qr is not None:
        link_lead_to_qr_scan(qr, lead)
        if activation is None and qr.activation_id:
            activation = qr.activation

    if activation is None:
        return

    update_fields: list[str] = []
    if not lead.capture_activation_id:
        lead.capture_activation = activation
        update_fields.append("capture_activation")
        lead.save(update_fields=[*update_fields, "updated_at"])

    if not log_visit:
        return

    # Log once per lead+activation so activity log surfaces booth visits.
    try:
        from apps.leads.models.activity import LeadActivity

        already = LeadActivity.objects.filter(
            lead=lead,
            action="activation_visited",
            changes__activation_id=str(activation.id),
        ).exists()
        if already:
            return
        LeadActivity.objects.create(
            lead=lead,
            user=None,
            action="activation_visited",
            details=f"Visited activity — {activation.name}",
            changes={
                "activation_id": str(activation.id),
                "activation_name": activation.name,
            },
        )
    except Exception:
        pass


def apply_form_attribution_to_lead(lead: Lead, attribution: dict | None) -> None:
    qr, activation = resolve_qr_and_activation_from_attribution(attribution)
    apply_activation_to_lead(lead, activation=activation, qr=qr)


def list_activation_attendee_leads(activation_id, *, limit: int = 100) -> list[Lead]:
    """Distinct leads who attended an activity (scan-linked or capture_activation)."""
    scan_ids = (
        QRScan.objects.filter(
            qr_code__activation_id=activation_id,
            lead_id__isnull=False,
        )
        .values_list("lead_id", flat=True)
        .distinct()
    )
    capture_ids = Lead.objects.filter(
        capture_activation_id=activation_id
    ).values_list("id", flat=True)
    lead_ids = set(scan_ids) | set(capture_ids)
    if not lead_ids:
        return []
    return list(
        Lead.objects.filter(id__in=lead_ids)
        .select_related("person", "event")
        .order_by("-captured_at")[:limit]
    )


def activation_attendee_count(activation_id) -> int:
    scan_ids = (
        QRScan.objects.filter(
            qr_code__activation_id=activation_id,
            lead_id__isnull=False,
        )
        .values_list("lead_id", flat=True)
        .distinct()
    )
    capture_ids = Lead.objects.filter(
        capture_activation_id=activation_id
    ).values_list("id", flat=True)
    return len(set(scan_ids) | set(capture_ids))


def event_activation_lead_chart_stats(event_id) -> dict:
    """
    Overview chart payload:
    - per-activity distinct lead counts
    - multi-activity lead count (attended ≥2 activities at this event)
    """
    activations = list(
        EventActivation.objects.filter(event_id=event_id)
        .select_related("touchpoint_type")
        .order_by("sort_order", "name")
    )
    if not activations:
        return {
            "activations": [],
            "total_identified_leads": 0,
            "multi_activity_leads": 0,
        }

    act_ids = [a.id for a in activations]

    # lead_id → set of activation ids
    attendance: dict = defaultdict(set)

    scan_rows = (
        QRScan.objects.filter(
            qr_code__activation_id__in=act_ids,
            lead_id__isnull=False,
        )
        .values_list("lead_id", "qr_code__activation_id")
        .distinct()
    )
    for lead_id, activation_id in scan_rows:
        attendance[lead_id].add(activation_id)

    for lead_id, activation_id in Lead.objects.filter(
        capture_activation_id__in=act_ids
    ).values_list("id", "capture_activation_id"):
        attendance[lead_id].add(activation_id)

    per_act_counts: dict = defaultdict(int)
    for act_set in attendance.values():
        for act_id in act_set:
            per_act_counts[act_id] += 1

    multi = sum(1 for acts in attendance.values() if len(acts) >= 2)

    return {
        "activations": [
            {
                **_serialize_activation_brief(act),
                "lead_count": per_act_counts.get(act.id, 0),
            }
            for act in activations
        ],
        "total_identified_leads": len(attendance),
        "multi_activity_leads": multi,
    }
