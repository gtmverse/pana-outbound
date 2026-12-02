import logging
import requests
from celery import shared_task
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.services.meta_api import send_whatsapp_message
from apps.whatsapp.utils import mask_phone

from django.conf import settings as django_settings
from django.db import IntegrityError

logger = logging.getLogger(__name__)

# Ceiling on how many enrolments one scheduler tick will dispatch. Leftovers
# stay due and the next tick takes them, so this is a pacing dial, not a limit
# on how many people a campaign can reach.
#
# It used to be a hardcoded 60, which at the default tick took days to reach a
# large audience. The throttle it was guarding against ("not delivered to maintain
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

def get_or_create_message_log(*, campaign_id, recipient_phone, template_name):
    """Find (or start) the log row this send de-duplicates against.

    Scoped to the campaign, so the same template in two campaigns reaches the
    person once per campaign.
    """
    return WhatsAppMessageLog.objects.get_or_create(
        campaign_id=campaign_id,
        recipient_phone=recipient_phone,
        template_name=template_name,
        defaults={'status': WhatsAppMessageLog.MessageStatus.QUEUED},
    )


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
    """Move an enrolment on from `step`, whether or not it actually sent."""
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

    enrollment.next_send_at = compute_step_send_time(next_step, now)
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
def send_campaign_step_task(self, enrollment_id, step_id):
    """Send one campaign step's template to the enrolled lead."""
    from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment, WhatsAppCampaignStep
    from apps.whatsapp.utils import format_phone_for_whatsapp, resolve_template_variables

    enrollment = (
        WhatsAppCampaignEnrollment.objects
        .select_related('campaign', 'lead')
        .filter(id=enrollment_id)
        .first()
    )
    step = WhatsAppCampaignStep.objects.filter(id=step_id).first()
    if enrollment is None or step is None:
        logger.error("Enrollment %s or step %s not found.", enrollment_id, step_id)
        return "Not found"

    lead = enrollment.lead
    campaign = enrollment.campaign
    recipient_phone_str = format_phone_for_whatsapp(lead.whatsapp_number)
    if not recipient_phone_str:
        logger.error("Lead %s has invalid or no WhatsApp number.", lead.id)
        return "Invalid or no phone number"

    try:
        log_entry, _ = get_or_create_message_log(
            campaign_id=campaign.id,
            recipient_phone=recipient_phone_str,
            template_name=step.template_name,
        )
    except IntegrityError:
        return "Already queued/sent (IntegrityError)"

    if log_entry.status in ALREADY_HANDLED_STATUSES:
        return f"Already {log_entry.status}"

    if log_entry.status == WhatsAppMessageLog.MessageStatus.FAILED:
        log_entry.status = WhatsAppMessageLog.MessageStatus.QUEUED
        log_entry.error_message = None
        log_entry.save(update_fields=['status', 'error_message'])

    # Only one caller can move the row off QUEUED, so a second runner arriving
    # while Meta is still answering stops here instead of sending twice.
    if not claim_for_send(log_entry):
        logger.info(
            "Idempotency skip: another sender already claimed this message to %s",
            mask_phone(recipient_phone_str),
        )
        return "Already claimed by another sender"

    return call_with_retry(
        self,
        send_whatsapp_message,
        template_name=step.template_name,
        recipient_phone=recipient_phone_str,
        variables=resolve_template_variables(step.body_variables, lead),
        header_text_variables=resolve_template_variables(step.header_variables, lead) or None,
        language_code=step.language_code or "en",
        workspace_id=campaign.workspace_id,
        log_entry=log_entry,
    )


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
def process_whatsapp_campaign_enrollments():
    """
    Periodic task to progress WhatsAppCampaignEnrollments.
    Finds due enrollments, dispatches each step's send, and advances steps.
    """
    from django.utils import timezone
    from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment

    now = timezone.now()

    # The campaign must be active too, so pausing a campaign stops its
    # in-flight enrollments; they become due again once it is resumed.
    due_enrollments = WhatsAppCampaignEnrollment.objects.filter(
        status='active',
        campaign__status='active',
        next_send_at__lte=now
    ).select_related('campaign', 'lead').order_by('next_send_at')

    due_total = due_enrollments.count()
    deferred_count = max(0, due_total - MAX_SENDS_PER_TICK)

    count = 0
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
        steps = steps_for(campaign)
        step = next(
            (x for x in steps if x.step_order == enrollment.current_step_order), None,
        )
        if not step:
            enrollment.status = 'completed'
            enrollment.save(update_fields=['status'])
            continue

        if step.is_enabled and step.template_name:
            send_campaign_step_task.delay(str(enrollment.id), str(step.id))
            count += 1

        _advance_enrollment(enrollment, steps, step, campaign, now)

    if deferred_count:
        logger.info(
            f"Deferred {deferred_count} due enrollments to the next tick "
            f"(cap {MAX_SENDS_PER_TICK}/tick)"
        )

    return f"Processed {count} enrollments, deferred {deferred_count}"
