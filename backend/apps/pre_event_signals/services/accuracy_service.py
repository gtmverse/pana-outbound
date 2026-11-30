from collections import defaultdict

from apps.leads.attribution_choices import QUALIFYING_LEAD_SOURCES
from apps.leads.models import Lead
from apps.leads.services.person_identity import normalize_linkedin_profile_url
from apps.pre_event_signals.models import SignalAccuracyReport, SocialSignal

# Latest-touch sources that do not show the person engaged at the event.
NON_ATTENDANCE_TOUCH_SOURCES = frozenset({"", "pre_event_signal", "existing_crm_contact"})


def lead_has_attendance_evidence(lead: Lead) -> bool:
    """
    True when something other than the signal itself shows the person was at the event.

    Approving a signal creates a lead on the event, so a lead's existence proves
    nothing. Evidence is a check-in, an independent capture (scan, card, form,
    attendee import, meeting...), or a later re-capture of the signal's lead.
    """
    if (lead.custom_fields_data or {}).get("checked_in") is True:
        return True
    if lead.source in QUALIFYING_LEAD_SOURCES:
        return True
    return (lead.latest_event_source or "") not in NON_ATTENDANCE_TOUCH_SOURCES


def _linkedin_key(url: str) -> str:
    return normalize_linkedin_profile_url(url).lower()


def _lead_name(lead: Lead) -> str:
    return (
        lead.display_name
        or f"{lead.first_name or ''} {lead.last_name or ''}".strip()
    ).lower().strip()


class _AttendeeIndex:
    def __init__(self, attendees: list):
        self.lead_ids = {lead.id for lead in attendees}
        self.person_ids = {lead.person_id for lead in attendees if lead.person_id}
        self.linkedin = {
            _linkedin_key(lead.linkedin_url) for lead in attendees if lead.linkedin_url
        }
        self.names = {name for lead in attendees if (name := _lead_name(lead))}

    def matches(self, signal: SocialSignal) -> bool:
        if signal.lead_id and signal.lead_id in self.lead_ids:
            return True
        if signal.person_id and signal.person_id in self.person_ids:
            return True
        if (
            signal.social_profile_url
            and signal.platform == SocialSignal.Platform.LINKEDIN
            and _linkedin_key(signal.social_profile_url) in self.linkedin
        ):
            return True
        name = (signal.social_name or "").lower().strip()
        return bool(name) and name in self.names


def generate_accuracy_report(event, workspace) -> SignalAccuracyReport | None:
    """
    Compare approved signals vs people with attendance evidence at the event.
    Match on: linked lead/person, LinkedIn URL, exact name.

    Returns None (and drops any old report) when there are no approved signals
    or no attendance data, since a 0% score would only reflect missing data.
    """
    approved = list(
        SocialSignal.objects.filter(
            event=event,
            workspace=workspace,
            review_status=SocialSignal.ReviewStatus.APPROVED,
        ).select_related("lead", "person")
    )

    attendees = [
        lead
        for lead in Lead.objects.filter(event=event, workspace=workspace)
        if lead_has_attendance_evidence(lead)
    ]

    if not approved or not attendees:
        SignalAccuracyReport.objects.filter(event=event).delete()
        return None

    index = _AttendeeIndex(attendees)
    matched_ids = []
    unmatched_ids = []

    for signal in approved:
        if index.matches(signal):
            matched_ids.append(str(signal.id))
        else:
            unmatched_ids.append(str(signal.id))

    total = len(approved)
    n_matched = len(matched_ids)
    overall = n_matched / total if total else 0

    by_type = defaultdict(lambda: {"matched": 0, "total": 0})
    for signal in approved:
        by_type[signal.signal_type]["total"] += 1
        if str(signal.id) in matched_ids:
            by_type[signal.signal_type]["matched"] += 1
    accuracy_by_type = {
        t: round(v["matched"] / v["total"], 3) for t, v in by_type.items()
    }

    by_platform = defaultdict(lambda: {"matched": 0, "total": 0})
    for signal in approved:
        by_platform[signal.platform]["total"] += 1
        if str(signal.id) in matched_ids:
            by_platform[signal.platform]["matched"] += 1
    accuracy_by_platform = {
        p: round(v["matched"] / v["total"], 3) for p, v in by_platform.items()
    }

    bands = [(80, 100), (60, 79), (40, 59), (0, 39)]
    by_band = {}
    for lo, hi in bands:
        band_signals = [
            s for s in approved if lo <= (s.signal_score or 0) <= hi
        ]
        if not band_signals:
            continue
        n = sum(1 for s in band_signals if str(s.id) in matched_ids)
        by_band[f"{lo}-{hi}"] = round(n / len(band_signals), 3)

    report, _ = SignalAccuracyReport.objects.update_or_create(
        event=event,
        defaults={
            "workspace": workspace,
            "total_approved": total,
            "total_matched_attendees": n_matched,
            "overall_accuracy_pct": round(overall * 100, 1),
            "accuracy_by_type": accuracy_by_type,
            "accuracy_by_platform": accuracy_by_platform,
            "accuracy_by_score_band": by_band,
            "matched_lead_ids": matched_ids,
            "unmatched_signal_ids": unmatched_ids,
        },
    )
    return report


def recalibrate_score_weights(workspace) -> dict:
    """
    Average accuracy by signal type across recent reports.
    Returns suggested adjustments to the workspace's current weights.
    """
    reports = SignalAccuracyReport.objects.filter(workspace=workspace).order_by(
        "-generated_at"
    )[:10]

    if not reports:
        return {}

    from apps.pre_event_signals.services.signal_processor import (
        get_effective_score_weights,
    )

    weights = get_effective_score_weights(workspace)

    type_accuracy = defaultdict(list)
    for report in reports:
        for sig_type, acc in report.accuracy_by_type.items():
            type_accuracy[sig_type].append(acc)

    avg_accuracy = {t: sum(vals) / len(vals) for t, vals in type_accuracy.items()}

    suggestions = {}
    for sig_type, acc in avg_accuracy.items():
        current = weights.get(sig_type, 50)
        adjustment = (acc - 0.5) * 40
        suggested = max(10, min(100, int(current + adjustment)))
        suggestions[sig_type] = {
            "current": current,
            "suggested": suggested,
            "avg_accuracy": round(acc, 3),
            "events_sampled": len(type_accuracy[sig_type]),
        }

    return suggestions
