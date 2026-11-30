"""
Submit Olai lifecycle forms to HubSpot, at most once per user and email type.

The two HubSpot forms carry only ``email``; each submission triggers that
form's simple automation email. "Submitted" means HubSpot accepted the form,
not that the email was delivered — delivery belongs to HubSpot.

Flow for one LifecycleEmailSend row:
  1. Skip if terminal, in flight, or not yet due.
  2. If an earlier attempt's outcome is unknown (timeout / 5xx), look the
     email up in the form's submissions; if it is there, record it and stop.
  3. Read the contact's unsubscribe status. HubSpot's own subscription and
     suppression rules still apply on its side; we never change them.
  4. Lock the row, recheck eligibility against the latest database state, and
     claim it with a fresh dispatch_id before calling HubSpot.
  5. Submit and record submitted / failed / retry / unknown.
"""

from __future__ import annotations

import datetime as dt
import logging
import uuid

from django.db import transaction
from django.utils import timezone

from apps.olai_lifecycle.models import LifecycleEmailSend, ProductSignal
from apps.olai_lifecycle.services import hubspot_client as hubspot
from apps.olai_lifecycle.services.config import (
    FIELD_EMAIL,
    FIELD_FIRST_NAME,
    FIELD_RESUME_STEP,
    FIELD_RESUME_URL,
    FIELD_USER_ID,
    HUBSPOT_OPTOUT_PROPERTY,
    form_id_for,
    ready_to_send,
    sync_contact_properties_enabled,
)
from apps.olai_lifecycle.services.eligibility import (
    REMINDER_DELAY,
    evaluate,
    evaluate_welcome,
    lifecycle_exclusion,
)

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 6
RETRY_BACKOFF = [
    dt.timedelta(minutes=5),
    dt.timedelta(minutes=15),
    dt.timedelta(hours=1),
    dt.timedelta(hours=3),
    dt.timedelta(hours=6),
]
# A claimed row older than this is treated as a crashed worker.
STALE_DISPATCH = dt.timedelta(minutes=15)
# Time for a submission to appear in the form's submission list before we
# conclude that an ambiguous attempt did not go through.
RECONCILE_GRACE = dt.timedelta(minutes=10)
# Allowance for clock difference between us and HubSpot's submittedAt.
CLOCK_SKEW = dt.timedelta(minutes=2)
AWAITING_CONFIG_RECHECK = dt.timedelta(hours=1)


def queue_send(user, email_type: str) -> tuple[LifecycleEmailSend, bool]:
    """Create the single send record for this user and type if it does not exist."""
    # next_attempt_at stays empty: due immediately.
    return LifecycleEmailSend.objects.get_or_create(user=user, email_type=email_type)


def queue_welcome_if_eligible(user) -> LifecycleEmailSend | None:
    if not evaluate_welcome(user).send:
        return None
    send, _ = queue_send(user, LifecycleEmailSend.WELCOME)
    return send


def _backoff(attempts: int) -> dt.timedelta:
    return RETRY_BACKOFF[min(max(attempts - 1, 0), len(RETRY_BACKOFF) - 1)]


def _update(send_id, expect_dispatch_id, **fields) -> None:
    """Write the outcome only if no other worker has since re-claimed the row."""
    LifecycleEmailSend.objects.filter(pk=send_id, dispatch_id=expect_dispatch_id).update(
        updated_at=timezone.now(), **fields
    )


def _defer(send, now, error: str) -> None:
    LifecycleEmailSend.objects.filter(
        pk=send.pk, status=send.status, dispatch_id=send.dispatch_id
    ).update(
        last_error=error[:2000],
        next_attempt_at=now + _backoff(send.attempts or 1),
        updated_at=now,
    )


def _in_flight(send: LifecycleEmailSend, now) -> bool:
    return (
        send.status == LifecycleEmailSend.DISPATCHING
        and send.dispatched_at is not None
        and send.dispatched_at > now - STALE_DISPATCH
    )


def _page_uri() -> str:
    from common.frontend_origin import individual_frontend_origin

    return f'{individual_frontend_origin()}/onboarding'


def process_send(send_id, *, now=None) -> str:
    now = now or timezone.now()

    send = LifecycleEmailSend.objects.select_related('user').filter(pk=send_id).first()
    if send is None:
        return 'missing'
    if send.status in LifecycleEmailSend.TERMINAL_STATUSES or _in_flight(send, now):
        return send.status
    if send.next_attempt_at and send.next_attempt_at > now:
        return send.status
    if not ready_to_send(send.email_type):
        LifecycleEmailSend.objects.filter(pk=send.pk, status=send.status).update(
            reason='awaiting_config',
            next_attempt_at=now + AWAITING_CONFIG_RECHECK,
            updated_at=now,
        )
        return send.status

    user = send.user
    form_id = form_id_for(send.email_type)
    seen_status, seen_dispatch = send.status, send.dispatch_id

    # Step 2: settle an unknown outcome before any retry.
    if seen_status in (LifecycleEmailSend.UNKNOWN, LifecycleEmailSend.DISPATCHING) and send.dispatched_at:
        try:
            found = hubspot.form_submission_exists(
                form_id,
                user.email,
                since_ms=int((send.dispatched_at - CLOCK_SKEW).timestamp() * 1000),
            )
        except hubspot.HubSpotError as exc:
            _defer(send, now, f'reconcile: {exc}')
            return send.status
        if found:
            _update(
                send.pk,
                seen_dispatch,
                status=LifecycleEmailSend.SUBMITTED,
                submitted_at=send.dispatched_at,
                reason='reconciled',
                next_attempt_at=None,
            )
            return LifecycleEmailSend.SUBMITTED
        if now < send.dispatched_at + RECONCILE_GRACE:
            _update(send.pk, seen_dispatch, next_attempt_at=send.dispatched_at + RECONCILE_GRACE)
            return send.status
        # Grace passed and the form has no such submission: it did not go in.

    # Step 3: unsubscribe / suppression status lives on the HubSpot contact.
    try:
        contact = hubspot.get_contact(user.email, [HUBSPOT_OPTOUT_PROPERTY])
    except hubspot.HubSpotError as exc:
        _defer(send, now, f'contact lookup: {exc}')
        return send.status

    # Step 4: lock, recheck, claim.
    with transaction.atomic():
        send = LifecycleEmailSend.objects.select_for_update().select_related('user').get(pk=send_id)
        if send.status != seen_status or send.dispatch_id != seen_dispatch:
            return send.status  # another worker moved it on
        user = send.user
        user.refresh_from_db()

        decision = evaluate(send.email_type, user, now=now)
        if decision.reason == 'not_due':
            send.status = LifecycleEmailSend.PENDING
            send.next_attempt_at = user.created_at + REMINDER_DELAY
            send.save(update_fields=['status', 'next_attempt_at', 'updated_at'])
            return send.status

        suppress_reason = ''
        if not decision.send:
            suppress_reason = decision.reason
        elif str((contact or {}).get(HUBSPOT_OPTOUT_PROPERTY) or '').lower() == 'true':
            suppress_reason = 'hubspot_unsubscribed'

        if suppress_reason:
            send.status = LifecycleEmailSend.SUPPRESSED
            send.reason = suppress_reason
            send.next_attempt_at = None
            send.save(update_fields=['status', 'reason', 'next_attempt_at', 'updated_at'])
            return send.status

        if send.attempts >= MAX_ATTEMPTS:
            send.status = LifecycleEmailSend.FAILED
            send.reason = 'max_attempts'
            send.next_attempt_at = None
            send.save(update_fields=['status', 'reason', 'next_attempt_at', 'updated_at'])
            return send.status

        dispatch_id = uuid.uuid4()
        send.status = LifecycleEmailSend.DISPATCHING
        send.dispatch_id = dispatch_id
        send.dispatched_at = now
        send.attempts += 1
        send.reason = decision.reason
        send.resume_step = decision.resume_step
        send.resume_url = decision.resume_url
        send.next_attempt_at = None
        send.save()

    # Step 5: submit outside the lock.
    try:
        if sync_contact_properties_enabled():
            # Optional: per-user resume link as a contact property for the
            # email template. Idempotent, so safe before the submit.
            hubspot.upsert_contact(user.email, _send_properties(user, send))
        hubspot.submit_form(
            form_id,
            {FIELD_EMAIL: user.email},
            page_uri=_page_uri(),
        )
    except hubspot.HubSpotRejected as exc:
        _update(
            send.pk,
            dispatch_id,
            status=LifecycleEmailSend.FAILED,
            reason='hubspot_rejected',
            last_error=str(exc)[:2000],
        )
        logger.error('olai lifecycle: HubSpot rejected send=%s: %s', send.pk, exc)
        return LifecycleEmailSend.FAILED
    except hubspot.HubSpotRetryable as exc:
        _update(
            send.pk,
            dispatch_id,
            status=LifecycleEmailSend.PENDING,
            last_error=str(exc)[:2000],
            next_attempt_at=now + _backoff(send.attempts),
        )
        return LifecycleEmailSend.PENDING
    except hubspot.HubSpotAmbiguous as exc:
        _update(
            send.pk,
            dispatch_id,
            status=LifecycleEmailSend.UNKNOWN,
            last_error=str(exc)[:2000],
            next_attempt_at=now + RECONCILE_GRACE,
        )
        return LifecycleEmailSend.UNKNOWN

    _update(
        send.pk,
        dispatch_id,
        status=LifecycleEmailSend.SUBMITTED,
        submitted_at=now,
        last_error='',
    )
    return LifecycleEmailSend.SUBMITTED


def _first_name(user) -> str:
    first = ((user.metadata or {}).get('first_name') or '').strip()
    if first:
        return first
    return (user.name or '').strip().split(' ')[0]


def _send_properties(user, send) -> dict:
    props = {FIELD_USER_ID: str(user.pk), FIELD_FIRST_NAME: _first_name(user)}
    if send.email_type == LifecycleEmailSend.INCOMPLETE_SIGNUP:
        props[FIELD_RESUME_STEP] = send.resume_step
        props[FIELD_RESUME_URL] = send.resume_url
    return props


# ---------------------------------------------------------------------------
# Contact milestone sync (optional; idempotent)
# ---------------------------------------------------------------------------

def milestone_properties(user) -> dict:
    signals = list(
        ProductSignal.objects.filter(user=user).order_by('occurred_at', 'created_at')
    )
    props = {
        FIELD_USER_ID: str(user.pk),
        FIELD_FIRST_NAME: _first_name(user),
    }
    for sig in signals:
        props[f'olai_{sig.signal_type}_at'] = str(int(sig.occurred_at.timestamp() * 1000))
    if signals:
        props['olai_last_event_id'] = str(signals[-1].pk)
        props['olai_last_event_type'] = signals[-1].signal_type
    return props


def sync_milestones(user) -> bool:
    """Push Olai-only properties to the user's contact. False when off or out of scope."""
    from apps.olai_lifecycle.services.config import hubspot_configured, lifecycle_enabled

    if not (lifecycle_enabled() and hubspot_configured() and sync_contact_properties_enabled()):
        return False
    if lifecycle_exclusion(user):
        return False
    hubspot.upsert_contact(user.email, milestone_properties(user))
    ProductSignal.objects.filter(user=user, hubspot_synced_at__isnull=True).update(
        hubspot_synced_at=timezone.now()
    )
    return True
