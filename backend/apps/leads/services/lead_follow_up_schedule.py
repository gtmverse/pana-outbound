"""
When a lead's follow-up really happens, and which reminders it gets.

``next_follow_up_date`` holds the wall clock the user picked, pinned to UTC
("9:00 AM" is stored as 09:00Z whatever zone they are in). To know the real
moment it is read in the zone it was scheduled from:

1. ``follow_up_timezone``: the scheduler's zone, sent by the web app;
2. the lead's event timezone, unless it is the "UTC" model default;
3. ``PANA_DEFAULT_TIMEZONE``;
4. UTC.

Reminders (to the lead's *current* assignee):

- 1 day before: always, except for a follow-up scheduled for the same day or
  the next day (the reminder would arrive right after scheduling).
- 1 hour before: only when a time was picked (``follow_up_has_time``);
  date-only follow-ups sit at 09:00 and have no meaningful hour.
- 3 days before: only when the lead's reminder setting asks for it.
- None: a lead whose reminder setting is "none" gets no reminders.

Each reminder may only go out inside its window, so a late scan never sends
"due tomorrow" an hour before the follow-up. A reminder that should already
have gone out when the follow-up was scheduled is skipped. Completed and
cancelled follow-ups get no reminders.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings

logger = logging.getLogger(__name__)

UTC = dt_timezone.utc

REMINDER_THREE_DAYS = "3_days_before"
REMINDER_ONE_DAY = "1_day_before"
REMINDER_ONE_HOUR = "1_hour_before"
REMINDER_NONE = "none"


@dataclass(frozen=True)
class ReminderRule:
    kind: str
    lead_time: timedelta  # how long before the follow-up it goes out
    window: timedelta  # how long after that it may still go out


REMINDER_RULES: dict[str, ReminderRule] = {
    REMINDER_THREE_DAYS: ReminderRule(REMINDER_THREE_DAYS, timedelta(days=3), timedelta(hours=24)),
    REMINDER_ONE_DAY: ReminderRule(REMINDER_ONE_DAY, timedelta(days=1), timedelta(hours=12)),
    REMINDER_ONE_HOUR: ReminderRule(REMINDER_ONE_HOUR, timedelta(hours=1), timedelta(hours=1)),
}

# Furthest a reminder can go out ahead of its follow-up, and the widest zone
# offset either side of UTC: the scan looks this far around "now".
REMINDER_LOOKAHEAD = max(rule.lead_time for rule in REMINDER_RULES.values())
MAX_ZONE_OFFSET = timedelta(hours=14)


def _zone(name: str | None) -> ZoneInfo | None:
    name = (name or "").strip()
    if not name:
        return None
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return None


def is_valid_timezone(name: str | None) -> bool:
    return _zone(name) is not None


def follow_up_zone(lead) -> ZoneInfo | dt_timezone:
    """The zone the follow-up's wall clock was picked in (see module docstring)."""
    zone = _zone(getattr(lead, "follow_up_timezone", ""))
    if zone:
        return zone
    event = getattr(lead, "event", None) if getattr(lead, "event_id", None) else None
    event_tz = (getattr(event, "timezone", "") or "").strip()
    if event_tz and event_tz.upper() != "UTC":
        zone = _zone(event_tz)
        if zone:
            return zone
        logger.warning("Unknown event timezone %r on lead %s", event_tz, getattr(lead, "id", None))
    zone = _zone(getattr(settings, "PANA_DEFAULT_TIMEZONE", ""))
    return zone or UTC


def follow_up_wall_clock(lead) -> datetime | None:
    """The date and time the user picked, as a naive datetime."""
    value = getattr(lead, "next_follow_up_date", None)
    if not value:
        return None
    if value.tzinfo is not None:
        value = value.astimezone(UTC)
    return value.replace(tzinfo=None)


def follow_up_moment(lead) -> datetime | None:
    """The real moment of the follow-up, as an aware datetime."""
    wall = follow_up_wall_clock(lead)
    if wall is None:
        return None
    return wall.replace(tzinfo=follow_up_zone(lead))


def _local_date(moment: datetime, zone) -> date:
    return moment.astimezone(zone).date()


def reminder_kinds(lead) -> list[str]:
    """Reminders this lead's follow-up gets, ignoring timing."""
    setting = (getattr(lead, "follow_up_reminder", "") or "").strip()
    if setting == REMINDER_NONE:
        return []
    kinds = []
    if setting == REMINDER_THREE_DAYS:
        kinds.append(REMINDER_THREE_DAYS)
    kinds.append(REMINDER_ONE_DAY)
    if getattr(lead, "follow_up_has_time", False):
        kinds.append(REMINDER_ONE_HOUR)
    return kinds


def reminder_send_at(lead, kind: str) -> datetime | None:
    moment = follow_up_moment(lead)
    rule = REMINDER_RULES.get(kind)
    if moment is None or rule is None:
        return None
    return moment - rule.lead_time


def reminder_applies(lead, kind: str) -> bool:
    """Whether this follow-up gets the `kind` reminder at all (timing aside)."""
    if kind not in reminder_kinds(lead):
        return False
    send_at = reminder_send_at(lead, kind)
    if send_at is None:
        return False
    scheduled_at = getattr(lead, "follow_up_scheduled_at", None)
    if scheduled_at is None:
        # Scheduled outside the app's forms (import, integrations, older data).
        return True
    if scheduled_at > send_at:
        # Its moment had already passed when the follow-up was scheduled.
        return False
    if kind == REMINDER_ONE_DAY:
        zone = follow_up_zone(lead)
        moment = follow_up_moment(lead)
        if (_local_date(moment, zone) - _local_date(scheduled_at, zone)).days <= 1:
            # Scheduled for today or tomorrow: no "due tomorrow" reminder.
            return False
    return True


def is_reminder_due(lead, kind: str, *, now: datetime) -> bool:
    """True while `now` is inside the reminder's window and it applies to this lead."""
    if not getattr(lead, "assigned_to_id", None):
        return False
    if not reminder_applies(lead, kind):
        return False
    send_at = reminder_send_at(lead, kind)
    rule = REMINDER_RULES[kind]
    moment = follow_up_moment(lead)
    return send_at <= now < min(send_at + rule.window, moment)


def due_reminder_kinds(lead, *, now: datetime) -> list[str]:
    return [kind for kind in reminder_kinds(lead) if is_reminder_due(lead, kind, now=now)]


def reminder_idempotency_key(lead, kind: str) -> str:
    """
    One reminder per lead, kind and follow-up value. Rescheduling changes the
    value, so the old follow-up's reminders can never fire.
    """
    return f"lead.follow_up_reminder:{lead.id}:{kind}:{lead.next_follow_up_date.isoformat()}"


def follow_up_is_closed(lead, recipient_id) -> bool:
    """
    True when the follow-up was marked completed or cancelled.

    The assignee's own follow-up row decides; without one, the follow-up is
    closed when every row for this follow-up time is closed. Rescheduling the
    lead re-opens those rows (see sync_individual_follow_up_for_lead).
    """
    from apps.users.models import IndividualFollowUp

    closed = {IndividualFollowUp.STATUS_COMPLETED, IndividualFollowUp.STATUS_CANCELLED}
    rows = list(
        IndividualFollowUp.objects.filter(contact_id=lead.id).only(
            "owner_id", "status", "next_follow_up_at"
        )
    )
    own = [row for row in rows if str(row.owner_id) == str(recipient_id)]
    if own:
        return own[0].status in closed
    same_time = [row for row in rows if row.next_follow_up_at == lead.next_follow_up_date]
    return bool(same_time) and all(row.status in closed for row in same_time)


# ── Display ────────────────────────────────────────────────────────────────


def _time_label(value: datetime) -> str:
    hour = value.hour % 12 or 12
    suffix = "AM" if value.hour < 12 else "PM"
    return f"{hour}:{value.minute:02d} {suffix}"


def follow_up_zone_label(lead) -> str:
    moment = follow_up_moment(lead)
    if moment is None:
        return ""
    return moment.tzname() or ""


def format_follow_up(lead, *, with_time: bool | None = None) -> str:
    """
    The follow-up as the user picked it: "Nov 26, 2026", plus
    "at 2:30 PM IST" when a time was picked.
    """
    wall = follow_up_wall_clock(lead)
    if wall is None:
        return ""
    text = f"{wall:%b} {wall.day}, {wall.year}"
    if with_time is None:
        with_time = bool(getattr(lead, "follow_up_has_time", False))
    if with_time:
        zone = follow_up_zone_label(lead)
        text += f" at {_time_label(wall)}" + (f" {zone}" if zone else "")
    return text


def format_follow_up_time(lead) -> str:
    """Just the time, e.g. "2:30 PM IST" ("" for date-only follow-ups)."""
    wall = follow_up_wall_clock(lead)
    if wall is None or not getattr(lead, "follow_up_has_time", False):
        return ""
    zone = follow_up_zone_label(lead)
    return _time_label(wall) + (f" {zone}" if zone else "")
