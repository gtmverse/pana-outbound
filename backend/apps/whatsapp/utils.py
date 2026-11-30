import re
from django.utils import timezone
import pytz
import datetime

def _default_country_code() -> str:
    from common.phone import default_country_code
    return default_country_code()


def mask_phone(phone: str | None) -> str:
    """A phone number safe to write to a log.

    Every send used to log the recipient's number in full, and those logs ship
    to Axiom — a third party — turning the log stream into a searchable list of
    the attendees of every event on the platform. Under GDPR and India's DPDP a
    phone number is personal data wherever it is written, not only in the
    database.

    Keeps the country code and the last two digits so a support question ("did
    anything go out to this number?") can still be answered by searching, while
    the log on its own identifies nobody. The full number stays in
    WhatsAppMessageLog, which is where it belongs and where access is controlled.
    """
    digits = re.sub(r'[^\d]', '', str(phone or ''))
    if not digits:
        return '<none>'
    if len(digits) <= 4:
        # Too short to mask meaningfully, and too short to be a real number.
        return '*' * len(digits)
    return f'{digits[:4]}{"*" * (len(digits) - 6)}{digits[-2:]}'


def format_phone_for_whatsapp(phone: str | None) -> str | None:
    """
    Validates and formats a phone number for WhatsApp.
    Returns None if invalid.

    The normalization itself lives in common.phone, shared with the CRM pushes
    so every channel agrees on what a stored number means. WhatsApp wants the
    digits without the leading '+'.
    """
    from common.phone import normalize_phone_digits

    return normalize_phone_digits(phone)


def phone_match_variants(phone: str | None) -> list[str]:
    """
    Every stored form the same number might appear as, for lookups against rows
    saved before normalization existed ('7550170459', '+91 77082 72266',
    '917708272266' are all the same person).
    """
    if not phone:
        return []

    raw = str(phone).strip()
    digits = re.sub(r'[^\d]', '', raw)
    variants = {raw}

    if digits:
        cc = _default_country_code()
        national = digits[len(cc):] if digits.startswith(cc) else digits
        for form in (digits, national, cc + national):
            if form:
                variants.add(form)
                variants.add('+' + form)

    return [v for v in variants if v]

def get_localized_event_date(event) -> str:
    """Returns human-readable localized date like '25 Aug 2026'."""
    if not getattr(event, 'start_datetime', None):
        return "TBD"
    dt = event.start_datetime
    if getattr(event, 'timezone', None):
        try:
            tz = pytz.timezone(event.timezone)
            dt = dt.astimezone(tz)
        except pytz.UnknownTimeZoneError:
            pass
    return dt.strftime("%d %b %Y")

def get_localized_event_time(event) -> str:
    """Returns human-readable localized time like '10:00 AM' or '2:30 PM'."""
    if not getattr(event, 'start_datetime', None):
        return "TBD"
    dt = event.start_datetime
    if getattr(event, 'timezone', None):
        try:
            tz = pytz.timezone(event.timezone)
            dt = dt.astimezone(tz)
        except pytz.UnknownTimeZoneError:
            pass
    # lstrip('0') removes leading zero from hour (e.g., 02:30 PM -> 2:30 PM)
    return dt.strftime("%I:%M %p").lstrip('0')

def step_window_missed(step, from_time, event=None) -> bool:
    """True when a step's moment had already gone by the time it was reached.

    Only "before the event starts" steps can miss their moment — a thank-you
    arriving late is still a thank-you, but a reminder is not a reminder once the
    event has begun.

    This is what the organiser configured, held to. `compute_step_send_time`
    clamps a passed anchor up to `from_time`, so a reminder set for "a day
    before" fired the instant somebody registered on the morning of the event:
    a confirmation, then seconds later a message telling them not to forget the
    thing they had just signed up for. Neither the organiser nor the recipient
    asked for that.
    """
    anchor = getattr(step, 'delay_anchor', None) or 'previous_step'
    if anchor != 'before_event_start':
        return False

    start = getattr(event, 'start_datetime', None)
    if not start or not from_time:
        return False

    delay = datetime.timedelta(
        days=step.delay_days or 0,
        hours=step.delay_hours or 0,
        minutes=step.delay_minutes or 0,
    )
    return (start - delay) < from_time


def compute_step_send_time(step, from_time, event=None):
    """
    When a step should fire, honouring its delay_anchor.

    'previous_step' counts the delay forward from from_time. The event-relative
    anchors count from the event's own start/end — these were previously ignored
    entirely, so "1 day before event start" behaved as "1 day after the previous
    message" and fired days early.

    Falls back to previous_step behaviour when the event has no date to anchor
    to, and never returns a time in the past (a step whose anchor has already
    passed sends now rather than silently stalling the sequence).
    """
    delay = datetime.timedelta(
        days=step.delay_days or 0,
        hours=step.delay_hours or 0,
        minutes=step.delay_minutes or 0,
    )
    anchor = getattr(step, 'delay_anchor', None) or 'previous_step'

    anchor_point = None
    if anchor == 'before_event_start':
        anchor_point = getattr(event, 'start_datetime', None)
        if anchor_point:
            return max(anchor_point - delay, from_time)
    elif anchor == 'after_event_end':
        anchor_point = getattr(event, 'end_datetime', None)
        if anchor_point:
            return max(anchor_point + delay, from_time)

    return from_time + delay


