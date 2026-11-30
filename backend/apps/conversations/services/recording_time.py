"""
When a conversation was recorded, in the recorder's own timezone: what the analysis needs to turn
"next Tuesday at 3" into a date, and what checks such a date before it reaches a lead or a demo.
No timezone means no dates: a wrong day is worse than an empty field.
"""
import re
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone

MAX_DAYS_AHEAD = 365
# An event's timezone defaults to UTC whether or not anyone set it, so UTC there says nothing.
UNSET_EVENT_TIMEZONES = {'', 'UTC'}
DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
TIME_RE = re.compile(r'^([01]?\d|2[0-3]):([0-5]\d)$')


def valid_timezone(name):
    """The IANA name if it is one ("Asia/Kolkata"), else ''."""
    name = str(name or '').strip()
    if not name or len(name) > 64:
        return ''
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return ''
    return name


def conversation_zone(conversation):
    """The recorder's timezone, else the event's when someone set one, else None."""
    name = valid_timezone(conversation.timezone)
    if not name and conversation.event_id:
        event_zone = valid_timezone(conversation.event.timezone)
        name = '' if event_zone in UNSET_EVENT_TIMEZONES else event_zone
    return ZoneInfo(name) if name else None


def recorded_local(conversation):
    """When it was recorded (a voice note's phone time, else the start), in its zone; None without one."""
    zone = conversation_zone(conversation)
    moment = conversation.recorded_at or conversation.started_at
    return moment.astimezone(zone) if zone and moment else None


def prompt_line(recorded):
    """The line the analysis prompt reads relative dates from, e.g. "Recorded: Friday 2026-10-10 14:05 (Asia/Kolkata)"."""
    return f'Recorded: {recorded:%A %Y-%m-%d %H:%M} ({recorded.tzinfo.key})'


CALENDAR_DAYS = 14


def calendar_line(recorded):
    """
    The next CALENDAR_DAYS dates with their weekdays, for the model to look a said day up in rather
    than count: left to count, it put "next week, Wednesday" on the Monday in one run of two.
    "Next week" is the week starting the coming Monday.
    """
    today = recorded.date()
    days = ', '.join(f'{today + timedelta(days=offset):%a %Y-%m-%d}' for offset in range(1, CALENDAR_DAYS + 1))
    next_monday = today + timedelta(days=7 - today.weekday())
    return (f'Calendar: {days}. "Next week" is the week starting {next_monday:%a %Y-%m-%d}; '
            f'"next <weekday>" is that weekday in next week.')


def parse_date(value):
    text = str(value or '').strip()
    if not DATE_RE.match(text):
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def parse_time(value):
    match = TIME_RE.match(str(value or '').strip())
    return time(int(match.group(1)), int(match.group(2))) if match else None


def plausible_day(day, recorded):
    """A day said in the conversation: not before the recording, at most a year after it."""
    return bool(day and recorded and recorded.date() <= day <= recorded.date() + timedelta(days=MAX_DAYS_AHEAD))


def local_moment(day, at, zone):
    return datetime.combine(day, at).replace(tzinfo=zone)


def now_in(zone):
    return timezone.now().astimezone(zone)
