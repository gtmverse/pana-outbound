"""Attendance analytics for an owned event: who arrived, when, and how the door ran.

Headline numbers come from EventParticipant, so they always match the attendee
list. The scan log (EventCheckInScan) adds what the participant row cannot
tell: repeat scans, refused tickets, unknown codes and the check-in channel.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.db.models import Count

from apps.events.models.hosting import EventCheckInScan, EventParticipant

Status = EventParticipant.Status
Result = EventCheckInScan.Result

RECENT_SCAN_LIMIT = 25
TOP_COMPANY_LIMIT = 8
TOP_SCANNER_LIMIT = 8
MAX_TIMELINE_POINTS = 120

# Bucket width by how long arrivals were spread out.
_BUCKETS = (
    (timedelta(hours=2), 10),
    (timedelta(hours=8), 15),
    (timedelta(hours=24), 60),
    (timedelta(days=4), 180),
)
_DAY_MINUTES = 24 * 60


def _event_tz(event) -> ZoneInfo:
    try:
        return ZoneInfo(event.timezone or "UTC")
    except Exception:
        return ZoneInfo("UTC")


def _bucket_minutes(first: datetime, last: datetime) -> int:
    span = last - first
    for limit, minutes in _BUCKETS:
        if span <= limit:
            return minutes
    return _DAY_MINUTES


def _floor(value: datetime, minutes: int) -> datetime:
    if minutes >= _DAY_MINUTES:
        return value.replace(hour=0, minute=0, second=0, microsecond=0)
    total = value.hour * 60 + value.minute
    floored = total - total % minutes
    return value.replace(hour=floored // 60, minute=floored % 60, second=0, microsecond=0)


def _timeline(times: list[datetime], tz: ZoneInfo) -> dict:
    if not times:
        return {"bucket_minutes": None, "points": []}
    local = sorted(t.astimezone(tz) for t in times)
    minutes = _bucket_minutes(local[0], local[-1])
    step = timedelta(minutes=minutes)
    counts = Counter(_floor(t, minutes) for t in local)
    start, end = _floor(local[0], minutes), _floor(local[-1], minutes)
    # Pad one empty bucket either side so a single burst still reads as a bar.
    cursor = start - step
    points, cumulative = [], 0
    while cursor <= end + step and len(points) < MAX_TIMELINE_POINTS:
        n = counts.get(cursor, 0)
        cumulative += n
        points.append({"start": cursor.isoformat(), "count": n, "cumulative": cumulative})
        cursor += step
    return {"bucket_minutes": minutes, "points": points}


def _user_label(user) -> str:
    if user is None:
        return ""
    return (getattr(user, "name", "") or "").strip() or user.email


def _breakdown(rows, key: str, labels: dict | None = None) -> list[dict]:
    """Expected vs arrived per value of `key`, biggest group first."""
    groups: dict = {}
    for row in rows:
        value = row[key]
        bucket = groups.setdefault(value, {"expected": 0, "checked_in": 0})
        bucket["expected"] += row["n"]
        if row["status"] == Status.CHECKED_IN:
            bucket["checked_in"] += row["n"]
    out = []
    for value, counts in groups.items():
        if labels is not None:
            label = labels.get(value) or "No ticket type"
        else:
            label = value
        out.append({"key": str(value) if value is not None else "", "label": label, **counts})
    out.sort(key=lambda r: (-r["expected"], r["label"]))
    return out


def compute_checkin_analytics(event) -> dict:
    tz = _event_tz(event)
    expected_statuses = (Status.REGISTERED, Status.CHECKED_IN)
    people = EventParticipant.objects.filter(event=event, status__in=expected_statuses)
    arrived = people.filter(status=Status.CHECKED_IN)

    expected = people.count()
    checked_in = arrived.count()
    times = [t for t in arrived.values_list("checked_in_at", flat=True) if t]
    timeline = _timeline(times, tz)
    peak = max(timeline["points"], key=lambda p: p["count"], default=None)

    role_rows = people.values("role", "status").annotate(n=Count("id"))
    role_labels = dict(EventParticipant.Role.choices)
    by_role = _breakdown(role_rows, "role")
    for row in by_role:
        row["label"] = role_labels.get(row["key"], row["key"].title() or "Other")

    ticket_rows = people.values("ticket_type_id", "status").annotate(n=Count("id"))
    ticket_names = {
        tt_id: name
        for tt_id, name in event.ticket_types.values_list("id", "name")
    }
    by_ticket_type = _breakdown(ticket_rows, "ticket_type_id", ticket_names)

    companies = Counter()
    for name in arrived.values_list("company", flat=True):
        name = (name or "").strip()
        if name:
            companies[name.casefold(), name] += 1
    merged: dict[str, dict] = {}
    for (folded, name), n in companies.items():
        row = merged.setdefault(folded, {"name": name, "count": 0})
        row["count"] += n
    top_companies = sorted(merged.values(), key=lambda r: (-r["count"], r["name"]))[:TOP_COMPANY_LIMIT]

    scanners = Counter()
    scanner_users = {}
    for user_id, name, email in arrived.values_list(
        "checked_in_by_id", "checked_in_by__name", "checked_in_by__email"
    ):
        key = str(user_id) if user_id else ""
        scanners[key] += 1
        scanner_users[key] = (name or "").strip() or email or "Door-staff link"
    by_scanner = [
        {"key": key, "name": scanner_users[key], "count": n}
        for key, n in scanners.most_common(TOP_SCANNER_LIMIT)
    ]

    scans = EventCheckInScan.objects.filter(event=event)
    scan_counts = dict(scans.values_list("result").annotate(n=Count("id")).values_list("result", "n"))

    # Channel of each current check-in: the latest successful scan for that person.
    channel_of = dict(
        scans.filter(result=Result.CHECKED_IN, participant__status=Status.CHECKED_IN)
        .order_by("created_at")
        .values_list("participant_id", "channel")
    )
    channel_counts = Counter(channel_of.values())
    untracked = max(checked_in - sum(channel_counts.values()), 0)
    channel_labels = dict(EventCheckInScan.Channel.choices)
    by_channel = [
        {"key": key, "label": channel_labels.get(key, key), "count": n}
        for key, n in channel_counts.most_common()
    ]
    if untracked:
        by_channel.append({"key": "untracked", "label": "Before scan tracking", "count": untracked})

    recent = [
        {
            "id": str(s.id),
            "result": s.result,
            "channel": s.channel,
            "detail": s.detail,
            "code": s.code,
            "created_at": s.created_at,
            "scanned_by": _user_label(s.scanned_by) or None,
            "participant": (
                {
                    "id": str(s.participant.id),
                    "display_name": s.participant.display_name,
                    "company": s.participant.company,
                    "role": s.participant.role,
                    "status": s.participant.status,
                }
                if s.participant_id
                else None
            ),
        }
        for s in scans.select_related("participant", "scanned_by")[:RECENT_SCAN_LIMIT]
    ]

    return {
        "timezone": str(tz),
        "summary": {
            "expected": expected,
            "checked_in": checked_in,
            "not_arrived": max(expected - checked_in, 0),
            "checkin_rate": round(checked_in / expected * 100) if expected else 0,
            "first_check_in_at": min(times) if times else None,
            "last_check_in_at": max(times) if times else None,
            "peak": (
                {"start": peak["start"], "count": peak["count"], "bucket_minutes": timeline["bucket_minutes"]}
                if peak and peak["count"]
                else None
            ),
        },
        "scans": {
            "total": sum(scan_counts.values()),
            "checked_in": scan_counts.get(Result.CHECKED_IN, 0),
            "already_checked_in": scan_counts.get(Result.ALREADY, 0),
            "refused": scan_counts.get(Result.REFUSED, 0),
            "unknown": scan_counts.get(Result.UNKNOWN, 0),
            "undone": scan_counts.get(Result.UNDONE, 0),
        },
        "timeline": timeline,
        "by_role": by_role,
        "by_ticket_type": by_ticket_type,
        "by_channel": by_channel,
        "by_scanner": by_scanner,
        "top_companies": top_companies,
        "recent_scans": recent,
    }
