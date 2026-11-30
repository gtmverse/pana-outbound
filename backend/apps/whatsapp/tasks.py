import logging
import requests
from celery import shared_task
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.services.meta_api import send_whatsapp_message
from apps.whatsapp.utils import mask_phone

from django.conf import settings as django_settings
from django.db import IntegrityError

logger = logging.getLogger(__name__)

# How long an enrollment can sit in waiting_for_condition before it's flagged
# as possibly stuck (e.g. a lost RSVP webhook) rather than just "not replied yet".
STALE_WAITING_THRESHOLD_HOURS = 6

# Ceiling on how many enrolments one scheduler tick will dispatch. Leftovers
# stay due and the next tick takes them, so this is a pacing dial, not a limit
# on how many people a campaign can reach.
#
# It used to be a hardcoded 60. At the default */5 tick that is 720 an hour, so
# a 10,000-person event took a fortnight of ticks and a reminder timed for two
# hours before the doors opened reached the back of the list long after they
# had closed. The throttle it was guarding against ("not delivered to maintain
# healthy ecosystem engagement") is a per-recipient marketing cap and a
# messaging-tier limit — neither is a function of how fast we dispatch — while
# Meta's actual rate limit is 80 messages a second, ~400x what this allows.
# Genuine rate-limit replies are already handled by the backoff in
# call_with_retry, which is the right place for them.
#
# Tune with WHATSAPP_MAX_SENDS_PER_TICK, and the tick itself with
# WHATSAPP_ENROLLMENT_CRON_MINUTE.
MAX_SENDS_PER_TICK = getattr(django_settings, 'WHATSAPP_MAX_SENDS_PER_TICK', 500)

# Meta error codes that mean "slow down" rather than "this message is bad".
META_RATE_LIMIT_CODES = {4, 80007, 130429, 131048, 131056}

#: How much of a retry delay is randomised. A rate limit throttles the whole
#: tick at once, so without this every one of those tasks counted the same
#: deterministic backoff and hit Meta again in the same instant — the same
#: thundering herd that caused the throttle, arriving on schedule. Jitter
#: spreads them, which is the entire point of backing off.
RETRY_JITTER_RATIO = 0.25


def backoff_with_jitter(base_seconds, retries, *, ceiling):
    """Exponential backoff, spread so simultaneous failures do not resynchronise.

    Full delay is kept as the floor and jitter only ever adds: a retry must not
    come back sooner than the backoff intended, or a rate limit would be hit
    again before it had time to clear.
    """
    import random

    delay = min(base_seconds * (2 ** max(retries, 0)), ceiling)
    return round(delay + random.uniform(0, delay * RETRY_JITTER_RATIO))

def event_for_send(lead, campaign_id):
    """The event a message is actually about.

    A campaign belongs to exactly one event, so everything it sends is about that
    event. `lead.event` is where the person was first captured, which is a
    different thing — and for an RSVP campaign it usually *is* different, because
    that audience is picked out of Contacts rather than from this event's form.

    Reading the event off the lead sent people a confirmation naming an event
    they registered for months ago, with that event's date. The invitation step
    was already fixed for this; the other three still trusted the lead.

    Falls back to the lead's own event for campaign-less sends (the standalone
    reminder and thank-you sweeps pass no campaign at all).
    """
    if campaign_id:
        from apps.whatsapp.models.campaign import WhatsAppCampaign

        campaign = (
            WhatsAppCampaign.objects
            .select_related('event')
            .filter(id=campaign_id)
            .first()
        )
        if campaign and campaign.event_id:
            return campaign.event
    return lead.event


def get_or_create_message_log(*, event_id, campaign_id, recipient_phone, template_name):
    """
    Find (or start) the log row this send de-duplicates against.

    Scoped to the campaign when there is one, so a second campaign on the same
    event is not silently skipped because the first already messaged this person.
    Campaign-less sends keep the original event-wide scope.
    """
    lookup = {
        'recipient_phone': recipient_phone,
        'template_name': template_name,
    }
    if campaign_id:
        lookup['campaign_id'] = campaign_id
        defaults = {'event_id': event_id}
    else:
        lookup['event_id'] = event_id
        lookup['campaign_id'] = None
        defaults = {}
    defaults['status'] = WhatsAppMessageLog.MessageStatus.QUEUED
    return WhatsAppMessageLog.objects.get_or_create(**lookup, defaults=defaults)


#: Statuses that mean this message is already somebody else's job.
ALREADY_HANDLED_STATUSES = (
    WhatsAppMessageLog.MessageStatus.SENDING,
    WhatsAppMessageLog.MessageStatus.SENT,
    WhatsAppMessageLog.MessageStatus.DELIVERED,
    WhatsAppMessageLog.MessageStatus.READ,
)


def claim_for_send(log_entry) -> bool:
    """Take ownership of this log row, or report that somebody else has it.

    Reading the status and then sending is two steps, and the row sits at
    QUEUED for the whole of the Meta call in between. Two runners arriving in
    that gap both read QUEUED and both send — the recipient gets the message
    twice while the log, which is one row under a unique constraint, records a
    single send. That is exactly the shape of duplicate nobody notices, because
    every dashboard reads the log.

    One conditional UPDATE decides it: whoever flips QUEUED to SENDING owns the
    send, and everybody else is told to stand down. `meta_api` moves the row on
    to SENT or FAILED when the call returns.
    """
    claimed = WhatsAppMessageLog.objects.filter(
        pk=log_entry.pk,
        status=WhatsAppMessageLog.MessageStatus.QUEUED,
    ).update(status=WhatsAppMessageLog.MessageStatus.SENDING)
    if claimed:
        log_entry.status = WhatsAppMessageLog.MessageStatus.SENDING
    return bool(claimed)


def _advance_enrollment(enrollment, steps, step, campaign, now):
    """Move an enrolment on from `step`, whether or not it actually sent.

    A step that was skipped still has to hand the sequence forward — a reminder
    whose moment had passed must not take the thank-you down with it.
    """
    from apps.whatsapp.utils import compute_step_send_time

    next_step = next(
        (x for x in steps if x.step_order > step.step_order), None,
    )
    if not next_step:
        enrollment.status = 'completed'
        enrollment.last_sent_at = now
        enrollment.save(update_fields=['status', 'last_sent_at'])
        return

    enrollment.current_step_order = next_step.step_order
    enrollment.last_sent_at = now

    if next_step.wait_for_condition:
        enrollment.status = 'waiting_for_condition'
        enrollment.next_send_at = None
        enrollment.save(update_fields=[
            'current_step_order', 'status', 'next_send_at', 'last_sent_at',
        ])
        return

    enrollment.next_send_at = compute_step_send_time(next_step, now, campaign.event)
    enrollment.save(update_fields=[
        'current_step_order', 'next_send_at', 'last_sent_at',
    ])


def call_with_retry(task_instance, func, *args, **kwargs):
    """
    Executes a function (like send_whatsapp_message) and handles requests exceptions
    by triggering Celery retries for transient errors and failing fast for permanent errors.
    """
    try:
        return func(*args, **kwargs)
        
    except requests.exceptions.HTTPError as e:
        response = getattr(e, 'response', None)
        status_code = response.status_code if response is not None else None

        # Meta reports throttling as a 400 with a rate-limit code, not a 429, so
        # status alone would file it under "permanent" and drop the message.
        meta_code = None
        if response is not None:
            try:
                meta_code = (response.json() or {}).get('error', {}).get('code')
            except ValueError:
                meta_code = None

        is_rate_limited = meta_code in META_RATE_LIMIT_CODES

        if status_code == 429 or is_rate_limited or (status_code and status_code >= 500):
            reason = f"Meta code {meta_code}" if is_rate_limited else f"HTTP {status_code}"
            # Rate limits need a longer, wider-spaced backoff than a blip.
            base = 30 if is_rate_limited else 2
            countdown = backoff_with_jitter(
                base, task_instance.request.retries, ceiling=900,
            )
            logger.warning(f"Transient error ({reason}). Retrying in {countdown}s...")
            raise task_instance.retry(exc=e, countdown=countdown)

        # Permanent 4xx errors (e.g., 400 Bad Request, 403 Forbidden) should NOT be retried
        logger.error(f"Permanent error (HTTP {status_code}, Meta code {meta_code}). Not retrying.")
        raise

    except requests.exceptions.RequestException as e:
        # Network-level errors (ConnectionError, Timeout) are transient, retry safely
        logger.warning(f"Network error ({type(e).__name__}). Retrying...")
        countdown = backoff_with_jitter(1, task_instance.request.retries, ceiling=600)
        raise task_instance.retry(exc=e, countdown=countdown)

@shared_task(
    bind=True,
    max_retries=5
)
def send_registration_confirmation_task(self, event_id, recipient_phone, registration_data, campaign_id=None):
    """
    Celery task to send a WhatsApp registration confirmation message.

    campaign_id is optional so the standalone (non-campaign) senders keep working;
    when present it attributes the log to that campaign.
    """
    template_name = "registration_confirmation"
    meta_template = "registration_confirmation"
    recipient_phone_str = str(recipient_phone).replace('+', '')
    
    if not recipient_phone_str or recipient_phone_str.lower() == 'none':
        logger.warning(f"Skipping registration confirmation for event {event_id}: Invalid or missing phone number ({mask_phone(recipient_phone)})")
        return f"Skipped: Invalid phone number"
    
    # 1. Idempotency Check & Get-or-Create
    try:
        log_entry, created = get_or_create_message_log(
            event_id=event_id,
            campaign_id=campaign_id,
            recipient_phone=recipient_phone_str,
            template_name=template_name,
        )
    except IntegrityError:
        logger.info(f"Idempotency skip (IntegrityError): Message already queued/sent to {mask_phone(recipient_phone_str)} for event {event_id}")
        return "Already queued/sent (IntegrityError)"
    
    if log_entry.status in ALREADY_HANDLED_STATUSES:
        logger.info(f"Idempotency skip: Message already {log_entry.status} to {mask_phone(recipient_phone_str)} for event {event_id}")
        return f"Already {log_entry.status}"
        
    if log_entry.status == WhatsAppMessageLog.MessageStatus.FAILED:
        log_entry.status = WhatsAppMessageLog.MessageStatus.QUEUED
        log_entry.error_message = None
        log_entry.save(update_fields=['status', 'error_message'])

    # The status check above is a read; this is the decision. Only one caller
    # can move the row off QUEUED, so a second one arriving while Meta is still
    # answering stops here instead of sending the message a second time.
    if not claim_for_send(log_entry):
        logger.info(
            "Idempotency skip: another sender already claimed this message to %s",
            mask_phone(recipient_phone_str),
        )
        return "Already claimed by another sender"

    first_name = registration_data.get('first_name', 'Guest')
    event_name = registration_data.get('event_name', 'Event')
    qr_url = registration_data.get('qr_url')

    from apps.events.models.event import Event
    from apps.whatsapp.utils import get_localized_event_date
    try:
        event = Event.objects.get(id=event_id)
        event_date = get_localized_event_date(event)
        venue = getattr(event, 'venue_name', None) or "TBD"
    except Event.DoesNotExist:
        event_date = "TBD"
        venue = "TBD"

    # [attendee_name, event_name, event_date, venue]
    real_variables = [first_name, event_name, event_date, venue]
    
    variables = real_variables
    media_url = qr_url
    media_type = "image" if media_url else None

    # Variable *values* are the attendee's name, the venue and the date —
    # personal data that used to be written verbatim to a log stream that
    # ships to a third party. The count is what actually helps debugging a
    # template parameter mismatch.
    logger.info(
        f"Registration Confirmation: {len(real_variables)} body variables, "
        f"media={'yes' if media_url else 'no'}"
    )

    # 2. Call the service and catch specific exceptions for retry logic
    response = call_with_retry(
        self,
        send_whatsapp_message,
        template_name=meta_template,
        recipient_phone=recipient_phone_str,
        variables=variables,
        media_url=media_url,
        media_type=media_type,
        button_variables={0: str(event_id)}, # Pass event ID as button param for the URL
        language_code="en",
        event_id=event_id,
        log_entry=log_entry
    )
    return response

@shared_task(
    bind=True,
    max_retries=5
)
def send_event_invitation_task(self, invitation_id, campaign_id=None):
    """
    Celery task to send a WhatsApp event invitation message.
    Saves the returned message_id to EventInvitation.last_message_id.
    """
    from apps.events.models.invitation import EventInvitation
    template_name = "event_invitation"
    meta_template = "rsvp_event_invitation"
    
    try:
        invitation = EventInvitation.objects.select_related('event').get(id=invitation_id)
    except EventInvitation.DoesNotExist:
        logger.error(f"EventInvitation {invitation_id} not found.")
        return "Not found"
        
    recipient_phone_str = str(invitation.phone).replace('+', '')
    if not recipient_phone_str or recipient_phone_str.lower() == 'none':
        logger.error(f"EventInvitation {invitation_id} has no valid phone number.")
        return "No phone number"

    # 1. Idempotency Check & Get-or-Create
    try:
        log_entry, created = get_or_create_message_log(
            event_id=invitation.event_id,
            campaign_id=campaign_id,
            recipient_phone=recipient_phone_str,
            template_name=template_name,
        )
    except IntegrityError:
        logger.info(f"Idempotency skip (IntegrityError): Message already queued/sent to {mask_phone(recipient_phone_str)} for invitation {invitation_id}")
        return "Already queued/sent (IntegrityError)"
    
    if log_entry.status in ALREADY_HANDLED_STATUSES:
        logger.info(f"Idempotency skip: Message already {log_entry.status} to {mask_phone(recipient_phone_str)} for invitation {invitation_id}")
        return f"Already {log_entry.status}"
        
    if log_entry.status == WhatsAppMessageLog.MessageStatus.FAILED:
        log_entry.status = WhatsAppMessageLog.MessageStatus.QUEUED
        log_entry.error_message = None
        log_entry.save(update_fields=['status', 'error_message'])

    # The status check above is a read; this is the decision. Only one caller
    # can move the row off QUEUED, so a second one arriving while Meta is still
    # answering stops here instead of sending the message a second time.
    if not claim_for_send(log_entry):
        logger.info(
            "Idempotency skip: another sender already claimed this message to %s",
            mask_phone(recipient_phone_str),
        )
        return "Already claimed by another sender"

    # For testing, we compute the real variables we WOULD send:
    event_date = invitation.event.start_datetime
    event_date_str = event_date.strftime('%d %b %Y') if event_date else "TBD"
    event_location = invitation.event.venue_name or "TBD"
    # Template body is "Hi {{1}}, You're invited to {{2}}" — invitee first,
    # event second. These were reversed, so messages read "Hi <event>, you're
    # invited to <person>".
    real_variables = [invitation.name, invitation.event.name, event_date_str, event_location]
    header_variables = [invitation.event.name]
    variables = real_variables
    header_text_variables = header_variables

    # 2. Call the service and catch specific exceptions for retry logic
    response = call_with_retry(
        self,
        send_whatsapp_message,
        template_name=meta_template,
        recipient_phone=recipient_phone_str,
        variables=variables,
        header_text_variables=header_text_variables,
        language_code="en",
        event_id=invitation.event_id,
        log_entry=log_entry
    )
    
    # Extract message_id from response and save to EventInvitation
    if response and "messages" in response and len(response["messages"]) > 0:
        msg_id = response["messages"][0].get("id")
        if msg_id:
            invitation.last_message_id = msg_id
            invitation.save(update_fields=['last_message_id'])
            
    return response

@shared_task(
    bind=True,
    max_retries=5
)
def send_pre_event_reminder_task(self, lead_id, campaign_id=None):
    """
    Celery task to send a WhatsApp pre-event reminder message.
    """
    from apps.leads.models.lead import Lead
    from apps.whatsapp.utils import format_phone_for_whatsapp, get_localized_event_date, get_localized_event_time
    template_name = "pre_event_reminder"
    
    try:
        lead = Lead.objects.select_related('event').get(id=lead_id)
    except Lead.DoesNotExist:
        logger.error(f"Lead {lead_id} not found.")
        return "Not found"

    recipient_phone_str = format_phone_for_whatsapp(lead.whatsapp_number)
    if not recipient_phone_str:
        logger.error(f"Lead {lead_id} has invalid or no phone number.")
        return "Invalid or no phone number"

    event = event_for_send(lead, campaign_id)
    if not event:
        logger.error(f"Lead {lead_id} has no associated event.")
        return "No event associated"

    # 1. Idempotency Check & Get-or-Create
    try:
        log_entry, created = get_or_create_message_log(
            event_id=event.id,
            campaign_id=campaign_id,
            recipient_phone=recipient_phone_str,
            template_name=template_name,
        )
    except IntegrityError:
        logger.info(f"Idempotency skip (IntegrityError): Reminder already queued/sent to {mask_phone(recipient_phone_str)} for lead {lead_id}")
        return "Already queued/sent (IntegrityError)"

    if log_entry.status in ALREADY_HANDLED_STATUSES:
        logger.info(f"Idempotency skip: Reminder already {log_entry.status} to {mask_phone(recipient_phone_str)} for lead {lead_id}")
        return f"Already {log_entry.status}"
        
    if log_entry.status == WhatsAppMessageLog.MessageStatus.FAILED:
        log_entry.status = WhatsAppMessageLog.MessageStatus.QUEUED
        log_entry.error_message = None
        log_entry.save(update_fields=['status', 'error_message'])

    # The status check above is a read; this is the decision. Only one caller
    # can move the row off QUEUED, so a second one arriving while Meta is still
    # answering stops here instead of sending the message a second time.
    if not claim_for_send(log_entry):
        logger.info(
            "Idempotency skip: another sender already claimed this message to %s",
            mask_phone(recipient_phone_str),
        )
        return "Already claimed by another sender"

    # 2. Prepare variables
    first_name = lead.first_name or "Guest"
    event_name = lead.event_name or event.name or "Event"
    event_date = get_localized_event_date(event)
    event_time = get_localized_event_time(event)
    venue = getattr(event, 'venue_name', None) or "TBD"

    real_variables = [first_name, event_date, venue, event_time]
    real_header_text_variables = [event_name]
    real_button_variables = {0: str(event.id), 1: str(event.id)}

    logger.info(
        f"Pre-Event Reminder: {len(real_variables)} body, "
        f"{len(real_header_text_variables)} header, "
        f"{len(real_button_variables)} button variables"
    )

    meta_template = "pre_event_reminder_for_event"
    
    variables = real_variables
    header_text_variables = real_header_text_variables
    button_variables = real_button_variables

    # 3. Call the service and catch specific exceptions for retry logic
    response = call_with_retry(
        self,
        send_whatsapp_message,
        template_name=meta_template,
        recipient_phone=recipient_phone_str,
        variables=variables,
        header_text_variables=header_text_variables,
        button_variables=button_variables,
        language_code="en",
        event_id=event.id,
        log_entry=log_entry
    )
    
    return response

@shared_task(
    bind=True,
    max_retries=5
)
def send_post_event_thankyou_task(self, lead_id, campaign_id=None):
    """
    Celery task to send a WhatsApp post-event thank you message.
    """
    from apps.leads.models.lead import Lead
    from apps.whatsapp.utils import format_phone_for_whatsapp
    template_name = "post_event_thank_you"
    meta_template = "post_event_thank_you"
    
    try:
        lead = Lead.objects.select_related('event').get(id=lead_id)
    except Lead.DoesNotExist:
        logger.error(f"Lead {lead_id} not found.")
        return "Not found"

    recipient_phone_str = format_phone_for_whatsapp(lead.whatsapp_number)
    if not recipient_phone_str:
        logger.error(f"Lead {lead_id} has invalid or no phone number.")
        return "Invalid or no phone number"

    event = event_for_send(lead, campaign_id)
    if not event:
        logger.error(f"Lead {lead_id} has no associated event.")
        return "No event associated"

    # 1. Idempotency Check & Get-or-Create
    try:
        log_entry, created = get_or_create_message_log(
            event_id=event.id,
            campaign_id=campaign_id,
            recipient_phone=recipient_phone_str,
            template_name=template_name,
        )
    except IntegrityError:
        logger.info(f"Idempotency skip (IntegrityError): Thank You already queued/sent to {mask_phone(recipient_phone_str)} for lead {lead_id}")
        return "Already queued/sent (IntegrityError)"

    if log_entry.status in ALREADY_HANDLED_STATUSES:
        logger.info(f"Idempotency skip: Thank You already {log_entry.status} to {mask_phone(recipient_phone_str)} for lead {lead_id}")
        return f"Already {log_entry.status}"
        
    if log_entry.status == WhatsAppMessageLog.MessageStatus.FAILED:
        log_entry.status = WhatsAppMessageLog.MessageStatus.QUEUED
        log_entry.error_message = None
        log_entry.save(update_fields=['status', 'error_message'])

    # The status check above is a read; this is the decision. Only one caller
    # can move the row off QUEUED, so a second one arriving while Meta is still
    # answering stops here instead of sending the message a second time.
    if not claim_for_send(log_entry):
        logger.info(
            "Idempotency skip: another sender already claimed this message to %s",
            mask_phone(recipient_phone_str),
        )
        return "Already claimed by another sender"

    # 2. Prepare variables
    first_name = lead.first_name or "Guest"
    event_name = lead.event_name or event.name or "Event"

    real_variables = [event_name, first_name]
    real_header_text_variables = [event_name]
    real_button_variables = {0: str(event.id), 1: str(event.id)}

    logger.info(
        f"Post-Event Thank You: {len(real_variables)} body, "
        f"{len(real_header_text_variables)} header, "
        f"{len(real_button_variables)} button variables"
    )
    
    variables = real_variables
    header_text_variables = real_header_text_variables
    button_variables = real_button_variables

    # 3. Call the service and catch specific exceptions for retry logic
    response = call_with_retry(
        self,
        send_whatsapp_message,
        template_name=meta_template,
        recipient_phone=recipient_phone_str,
        variables=variables,
        header_text_variables=header_text_variables,
        button_variables=button_variables,
        language_code="en",
        event_id=event.id,
        log_entry=log_entry
    )
    
    return response


@shared_task(bind=True, max_retries=3)
def process_webhook_payload_task(self, payload):
    """
    Meta expects a fast 200 and retries the whole delivery if the request is slow
    or errors, so the view only verifies the signature and hands the body here.
    """
    from apps.whatsapp.services.webhook import process_webhook_payload
    try:
        process_webhook_payload(payload)
    except Exception as exc:
        logger.exception("Failed to process WhatsApp webhook payload")
        raise self.retry(exc=exc, countdown=min(2 ** self.request.retries, 300))


@shared_task
def check_and_dispatch_pre_event_reminders():
    """
    Periodic task to check for upcoming events within their reminder window
    and dispatch individual reminder tasks for eligible leads.
    """
    from datetime import timedelta
    from django.utils import timezone
    from django.db.models import F, ExpressionWrapper, DateTimeField, Q
    from apps.events.models import Event
    from apps.leads.models.lead import Lead
    from apps.whatsapp.utils import format_phone_for_whatsapp

    now = timezone.now()
    # Wider than the tick on purpose. At a */5 tick and a 6-minute window there
    # was one minute of slack: a single missed tick — a restart, a deploy, a
    # busy worker — and that event's reminders were gone for good, with nothing
    # to retry them. Eleven minutes means three consecutive ticks each get a
    # chance at the same event. The repeat passes are near-free because
    # numbers_already_messaged takes the people who have already had it out of
    # the query.
    lookback = now - timedelta(
        minutes=getattr(django_settings, 'WHATSAPP_EVENT_LOOKBACK_MINUTES', 11),
    )

    events_in_window = Event.objects.annotate(
        reminder_time=ExpressionWrapper(
            F('start_datetime') - F('whatsapp_reminder_offset'),
            output_field=DateTimeField()
        )
    ).filter(
        status='active',
        whatsapp_reminder_enabled=True,
        reminder_time__lte=now,
        reminder_time__gt=lookback,
        start_datetime__gt=now
    )

    count = 0
    for event in events_in_window:
        eligible_leads = Lead.objects.filter(
            event=event,
            status='qualified',
            whatsapp_opt_out=False
        ).filter(Q(phone__gt='') | Q(whatsapp_phone__gt='')).only('id')

        # Anyone an active campaign is already reminding must not be reminded
        # again here — the two paths log under different keys, so nothing
        # downstream would catch the duplicate.
        from apps.whatsapp.services.campaign_enrollment import (
            leads_a_campaign_will_message,
            numbers_already_messaged,
        )
        covered = leads_a_campaign_will_message(event.id, 'pre_event_reminder')
        done = numbers_already_messaged(event.id, 'pre_event_reminder')

        # .iterator() so a 10,000-person event does not build the whole list in
        # memory before the first message is queued, and .only('id') because the
        # id is all that is dispatched.
        for lead in eligible_leads.iterator(chunk_size=500):
            if lead.id in covered:
                continue
            if format_phone_for_whatsapp(lead.whatsapp_number or '') in done:
                continue
            send_pre_event_reminder_task.delay(lead.id)
            count += 1

    return f"Dispatched reminders for {count} leads across {events_in_window.count()} events"

@shared_task
def check_and_dispatch_post_event_thankyou():
    """
    Periodic task to check for ended events within their thank you window
    and dispatch individual thank you tasks for checked-in leads.
    """
    from datetime import timedelta
    from django.utils import timezone
    from django.db.models import F, ExpressionWrapper, DateTimeField, Q
    from apps.events.models import Event
    from apps.leads.models.lead import Lead
    from apps.whatsapp.utils import format_phone_for_whatsapp

    now = timezone.now()
    # Wider than the tick on purpose. At a */5 tick and a 6-minute window there
    # was one minute of slack: a single missed tick — a restart, a deploy, a
    # busy worker — and that event's reminders were gone for good, with nothing
    # to retry them. Eleven minutes means three consecutive ticks each get a
    # chance at the same event. The repeat passes are near-free because
    # numbers_already_messaged takes the people who have already had it out of
    # the query.
    lookback = now - timedelta(
        minutes=getattr(django_settings, 'WHATSAPP_EVENT_LOOKBACK_MINUTES', 11),
    )
    
    events_in_window = Event.objects.annotate(
        trigger_time=ExpressionWrapper(
            F('end_datetime') + F('whatsapp_thankyou_offset'),
            output_field=DateTimeField()
        )
    ).filter(
        whatsapp_thankyou_enabled=True,
        trigger_time__lte=now,
        trigger_time__gt=lookback,
        end_datetime__lte=now
    )

    count = 0
    for event in events_in_window:
        eligible_leads = Lead.objects.filter(
            event=event,
            status='qualified',
            whatsapp_opt_out=False,
            activities__action='event_checkin',
            activities__changes__event_id=str(event.id)
        ).filter(Q(phone__gt='') | Q(whatsapp_phone__gt='')).only('id').distinct()

        from apps.whatsapp.services.campaign_enrollment import (
            leads_a_campaign_will_message,
            numbers_already_messaged,
        )
        covered = leads_a_campaign_will_message(event.id, 'post_event_thank_you')
        done = numbers_already_messaged(event.id, 'post_event_thank_you')

        # Streamed for the same reason as the reminder sweep above: the whole
        # attendee list does not need to be in memory to queue one task each.
        for lead in eligible_leads.iterator(chunk_size=500):
            if lead.id in covered:
                continue
            if format_phone_for_whatsapp(lead.whatsapp_number or '') in done:
                continue
            send_post_event_thankyou_task.delay(lead.id)
            count += 1

    return f"Dispatched thank you for {count} leads across {events_in_window.count()} events"

@shared_task
def process_whatsapp_campaign_enrollments():
    """
    Periodic task to progress WhatsAppCampaignEnrollments.
    Finds due enrollments, respects send windows, dispatches tasks, and advances steps.
    """
    from django.utils import timezone
    from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment
    from apps.whatsapp.utils import format_phone_for_whatsapp
    from apps.events.models.invitation import EventInvitation
    
    now = timezone.now()
    
    # 1. Find active enrollments where next_send_at <= now.
    # The campaign itself must be active too: this only filtered on the
    # enrollment, so pausing or archiving a campaign did not actually stop its
    # in-flight enrollments, and anyone added to a draft campaign started
    # receiving messages without it ever being activated. Paused enrollments
    # simply become due again once the campaign is resumed.
    due_enrollments = WhatsAppCampaignEnrollment.objects.filter(
        status='active',
        campaign__status='active',
        next_send_at__lte=now
    ).select_related('campaign', 'lead', 'lead__event').order_by('next_send_at')

    # Take the tick's share in the query rather than reading every due row and
    # skipping most of them — at 10,000 due that was 10,000 rows fetched to
    # dispatch a few hundred. Ordering by next_send_at makes it a queue: the
    # longest-waiting go first, instead of an arbitrary slice each tick.
    due_total = due_enrollments.count()
    deferred_count = max(0, due_total - MAX_SENDS_PER_TICK)
    
    count = 0
    # One row per (campaign, step_order), fetched once. The two step lookups in
    # this loop are per-enrolment, so at 10,000 due they were 20,000 queries
    # against a table with a handful of rows per campaign.
    steps_by_campaign = {}

    def steps_for(campaign):
        if campaign.id not in steps_by_campaign:
            steps_by_campaign[campaign.id] = list(
                campaign.steps.order_by('step_order')
            )
        return steps_by_campaign[campaign.id]

    # Everything past the cap stays due; the next tick takes it.
    for enrollment in due_enrollments[:MAX_SENDS_PER_TICK].iterator(chunk_size=500):
        campaign = enrollment.campaign
        lead = enrollment.lead

        # 2. Look up current step
        steps = steps_for(campaign)
        step = next(
            (x for x in steps if x.step_order == enrollment.current_step_order), None,
        )
        if not step:
            enrollment.status = 'completed'
            enrollment.save(update_fields=['status'])
            continue

        # 3. No send window. Every template here is either transactional or
        # anchored to the event: a confirmation carries the QR pass someone just
        # registered for, and holding it to Monday 9am is worse than sending it
        # at 11pm; a reminder and a thank-you are timed off the event itself and
        # never honoured a window in the first place. Each step's own delay is
        # the only schedule.

        # A reminder set for "a day before" that is only reached on the morning
        # of the event has missed its moment. Sending it anyway told somebody who
        # had just registered not to forget the thing they signed up for seconds
        # earlier — and it was not what the organiser set. Skipped, not halted:
        # the thank-you afterwards is still owed.
        from apps.whatsapp.utils import step_window_missed

        reached_at = enrollment.last_sent_at or enrollment.enrolled_at
        if step_window_missed(step, reached_at, campaign.event):
            logger.info(
                "Skipping %s for enrollment %s — its moment (%s before the "
                "event) had already passed when the sequence reached it",
                step.template_type, enrollment.id, step.delay_anchor,
            )
            _advance_enrollment(enrollment, steps, step, campaign, now)
            continue

        if step.is_enabled:
            # Dispatch task based on template_type
            if step.template_type == 'registration_confirmation':
                # The message is about the campaign's event, not wherever this
                # person was first captured — see event_for_send.
                send_event = campaign.event or lead.event

                # The pass, though, belongs to the lead's own registration: the
                # badge endpoint looks a lead up by (event, slug) together, so a
                # URL built from another event's id is a 404, and Meta fails the
                # whole message on a media header it cannot fetch. Only attach
                # the QR when the lead really is registered for this event.
                from apps.qr.utils import build_badge_qr_public_url

                qr_url = ''
                if send_event and str(lead.event_id) == str(send_event.id):
                    # The template has a media header, so Meta fetches this URL
                    # itself — it must be publicly reachable (API_BASE_URL).
                    qr_url = build_badge_qr_public_url(
                        lead.event_id, getattr(lead, 'slug', ''),
                    )
                else:
                    logger.info(
                        "No attendee pass for lead %s on event %s — sending the "
                        "confirmation without a QR rather than another event's.",
                        lead.id, getattr(send_event, 'id', None),
                    )

                reg_data = {
                    'first_name': lead.first_name,
                    'event_name': getattr(send_event, 'name', None),
                    'qr_url': qr_url,
                }
                # Every dispatch carries its campaign so the message log can be
                # attributed to it — analytics counted by event alone, so two
                # campaigns on one event reported each other's numbers.
                send_registration_confirmation_task.delay(
                    str(send_event.id) if send_event else lead.event_id,
                    format_phone_for_whatsapp(lead.whatsapp_number),
                    reg_data,
                    campaign.id,
                )

            elif step.template_type == 'event_invitation':
                from apps.whatsapp.utils import phone_match_variants
                # The invitation belongs to the *campaign's* event, which is
                # what ensure_event_invitations_for_leads creates it against.
                # Keying off lead.event_id sent the wrong event's invitation
                # whenever the two differed — and an RSVP audience is picked
                # out of Contacts, so they usually do. With no lead event at
                # all it found nothing, sent nothing, and still moved the
                # enrollment on to wait for an RSVP that could never arrive.
                invitation = EventInvitation.objects.filter(
                    event_id=campaign.event_id,
                    phone__in=phone_match_variants(lead.whatsapp_number),
                ).order_by('-created_at').first()
                if invitation:
                    send_event_invitation_task.delay(invitation.id, campaign.id)
                else:
                    logger.warning(f"No invitation found for lead {lead.id} to send event_invitation")

            elif step.template_type == 'pre_event_reminder':
                send_pre_event_reminder_task.delay(lead.id, campaign.id)

            elif step.template_type == 'post_event_thank_you':
                send_post_event_thankyou_task.delay(lead.id, campaign.id)
                
            count += 1
            
        # 4. Advance to next step
        _advance_enrollment(enrollment, steps, step, campaign, now)


    # 5. Cleanup expired waiting_for_condition enrollments
    expired_count = WhatsAppCampaignEnrollment.objects.filter(
        status='waiting_for_condition',
        campaign__event__end_date__lt=now
    ).update(status='expired')
    if expired_count > 0:
        logger.info(f"Marked {expired_count} waiting enrollments as expired (event ended)")

    # 6. Flag enrollments stuck waiting_for_condition well past the event-end
    # cutoff above. Meta's webhook delivery is push-only — there is no API to
    # re-ask "did this ever get a reply" — so nothing here can self-heal a
    # lost webhook. This only makes the stuck state visible in the logs.
    stale_cutoff = now - timezone.timedelta(hours=STALE_WAITING_THRESHOLD_HOURS)
    stale_waiting = list(
        WhatsAppCampaignEnrollment.objects.filter(
            status='waiting_for_condition',
            last_sent_at__lt=stale_cutoff,
        ).select_related('campaign', 'lead')
    )
    for enrollment in stale_waiting:
        logger.warning(
            f"Enrollment {enrollment.id} (lead {enrollment.lead_id}, campaign "
            f"'{enrollment.campaign.name}') has been waiting_for_condition since "
            f"{enrollment.last_sent_at} — no rsvp_accepted/rsvp_declined signal "
            f"received in over {STALE_WAITING_THRESHOLD_HOURS}h. Possible lost "
            f"webhook delivery — check manually."
        )

    if deferred_count:
        logger.info(
            f"Deferred {deferred_count} due enrollments to the next tick "
            f"(cap {MAX_SENDS_PER_TICK}/tick)"
        )

    return (
        f"Processed {count} enrollments, "
        f"deferred {deferred_count}, expired {expired_count}, "
        f"stale_waiting {len(stale_waiting)}"
    )
@shared_task
def enroll_existing_leads_in_campaign(campaign_id):
    """
    Backfills existing leads into an EVENT_SCHEDULED campaign.
    Finds leads for the campaign's event that are not already enrolled.
    """
    from apps.whatsapp.models.campaign import WhatsAppCampaign, WhatsAppCampaignEnrollment
    from apps.leads.models.lead import Lead
    from django.db import IntegrityError
    from django.utils import timezone
    import logging

    logger = logging.getLogger(__name__)
    
    try:
        campaign = WhatsAppCampaign.objects.get(id=campaign_id)
    except WhatsAppCampaign.DoesNotExist:
        logger.error(f'Campaign {campaign_id} not found for backfill.')
        return 'Campaign not found'

    # rsvp_accepted stays manual-only: its first step *sends* an invitation, so
    # backfilling would re-invite the whole event.
    if campaign.trigger_type not in ('form_submitted', 'event_scheduled'):
        logger.info(f'Campaign {campaign_id} ({campaign.trigger_type}) is not backfillable. Skipping.')
        return 'Not a backfillable campaign'

    # The event lives on the campaign FK (null=False). Reading it out of
    # trigger_conditions meant this aborted for every real campaign, because
    # nothing ever wrote an event_id in there.
    if not campaign.event_id:
        logger.error(f'Campaign {campaign_id} has no event.')
        return 'No event'

    from apps.whatsapp.services.campaign_enrollment import (
        get_campaign_preview_leads,
        ensure_event_invitations_for_leads,
    )

    # We only enroll those who are Ready and not already enrolled
    eligible_leads = get_campaign_preview_leads(campaign).filter(
        preview_status='Ready',
        is_enrolled=False
    )

    count = 0
    now = timezone.now()
    
    first_step = campaign.steps.filter(step_order=1).first()
    if not first_step:
        logger.warning(f'Campaign {campaign_id} has no step 1.')
        return 'No step 1 found'
        
    from apps.whatsapp.utils import compute_step_send_time
    next_send = compute_step_send_time(first_step, now, campaign.event)

    eligible_leads = list(eligible_leads)
    ensure_event_invitations_for_leads(campaign, eligible_leads)

    enrollments_to_create = []
    for lead in eligible_leads:
        enrollments_to_create.append(
            WhatsAppCampaignEnrollment(
                campaign=campaign,
                lead=lead,
                current_step_order=1,
                next_send_at=next_send,
                status='active'
            )
        )

    if enrollments_to_create:
        WhatsAppCampaignEnrollment.objects.bulk_create(enrollments_to_create, ignore_conflicts=True)
        count = len(enrollments_to_create)

    logger.info(f'Backfilled {count} leads into campaign {campaign_id}')
    return f'Backfilled {count} leads'



@shared_task
def reschedule_event_whatsapp_sends(event_id):
    """Move an event's pending WhatsApp sends after its date changed.

    Dispatched from Event.save() rather than run inline: a postponed event can
    have thousands of enrolments behind it, and editing an event should not
    block on rescheduling them.
    """
    from apps.events.models.event import Event
    from apps.whatsapp.services.reschedule import reschedule_event_enrollments

    try:
        event = Event.objects.get(pk=event_id)
    except Event.DoesNotExist:
        logger.info('Event %s is gone; nothing to reschedule', event_id)
        return 'Event not found'

    moved = reschedule_event_enrollments(event)
    return f'Rescheduled {moved} enrollment(s) for event {event_id}'
