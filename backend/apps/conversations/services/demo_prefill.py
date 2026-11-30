"""
What the "Book demo" button on a conversation pre-fills, and whether the lead already has an
upcoming demo (then the page shows that instead). Read-only: nothing is booked here; the
existing demo form books it.
"""
from datetime import timedelta

from django.utils import timezone

from apps.conversations.services import recording_time
from apps.leads.models import DemoBooking

MIN_CONFIDENCE = 0.8
DEFAULT_MINUTES = 30
NOTES_CHARS = 1000
# A booking still to happen; "demo_booked" is the legacy name for scheduled.
UPCOMING_STATUSES = ('scheduled', 'rescheduled', 'demo_booked')


def upcoming_demo(lead_id):
    """The lead's next demo that has not started yet, or None."""
    if not lead_id:
        return None
    booking = (
        DemoBooking.objects.filter(lead_id=lead_id, status__in=UPCOMING_STATUSES, start_time__gt=timezone.now())
        .order_by('start_time')
        .only('id', 'start_time', 'end_time', 'timezone', 'mode', 'status')
        .first()
    )
    if booking is None:
        return None
    return {
        'id': str(booking.id),
        'start_time': booking.start_time.isoformat(),
        'end_time': booking.end_time.isoformat(),
        'timezone': booking.timezone or 'UTC',
        'mode': booking.mode or '',
        'status': booking.status,
    }


def _notes(demo):
    lines = [demo.get('notes') or '']
    if demo.get('attendees'):
        lines.append('Attendees: ' + ', '.join(demo['attendees']))
    if demo.get('said_as'):
        lines.append(f'Said: "{demo["said_as"]}"')
    return '\n'.join(line for line in lines if line)[:NOTES_CHARS]


def demo_prefill(conversation):
    """
    {"requested", "date", "start", "end", "duration_minutes", "timezone", "notes"} for the demo
    form, or None without a lead or an analysis. date/start/end stay null unless the visitor
    clearly agreed a day (and, for start/end, a time) that is still ahead, read in the
    recorder's timezone; without one there is no date at all.
    """
    analysis = conversation.analysis or {}
    if not conversation.lead_id or not analysis.get('summary') or analysis.get('nothing_to_summarise'):
        return None
    demo = analysis.get('demo') or {}
    zone = recording_time.conversation_zone(conversation)
    recorded = recording_time.recorded_local(conversation)
    minutes = demo.get('duration_minutes')
    day = start = end = None

    confidence = demo.get('confidence')
    sure = confidence is None or confidence >= MIN_CONFIDENCE
    if demo.get('requested') and sure and zone and recorded:
        day = recording_time.parse_date(demo.get('date'))
        if not recording_time.plausible_day(day, recorded) or day < recording_time.now_in(zone).date():
            day = None
        at = recording_time.parse_time(demo.get('time')) if day else None
        if at:
            start = recording_time.local_moment(day, at, zone)
            if start <= timezone.now():
                start = None  # earlier today: the date still helps, the time doesn't
            else:
                end = start + timedelta(minutes=minutes or DEFAULT_MINUTES)

    return {
        'requested': bool(demo.get('requested')),
        'date': day.isoformat() if day else None,
        'start': start.isoformat() if start else None,
        'end': end.isoformat() if end else None,
        'duration_minutes': minutes,
        'timezone': zone.key if zone else None,
        'notes': _notes(demo),
    }
