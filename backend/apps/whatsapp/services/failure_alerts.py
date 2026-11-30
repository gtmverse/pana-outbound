"""Tell somebody when WhatsApp sending is broken.

Every failure mode in this app was silent. A rejected template fails 100% of a
campaign's sends with a generic error nobody reads; an expired access token does
the same across every workspace. The message log recorded it faithfully and the
analytics tab would have shown it — but only to someone who already suspected
something was wrong and went looking. In practice the organiser found out when an
attendee asked why they never got the reminder.

Only failures that mean *nothing is getting through* raise an alert. A single
undeliverable number is normal and is not worth a notification; a paused template
is not, because every remaining send will fail the same way until somebody acts.
"""

from __future__ import annotations

import logging

from django.core.cache import cache

logger = logging.getLogger(__name__)

#: Meta template errors. The 132xxx family all mean the template cannot be used
#: as-is — missing, paused, disabled, or its parameters no longer match. Every
#: send of that template fails identically until it is fixed or re-approved.
TEMPLATE_ERROR_CODES = frozenset({
    132000,  # number of parameters does not match
    132001,  # template does not exist in this language
    132005,  # translated text too long
    132007,  # format character policy violated
    132012,  # parameter format does not match
    132015,  # template is paused
    132016,  # template is disabled
    132068,  # flow is blocked
    132069,  # flow is throttled
})

#: Credential / account level failures — nothing sends for anyone until fixed.
CONFIG_ERROR_CODES = frozenset({
    0,       # auth exception
    3,       # api method / permission
    10,      # permission denied
    190,     # access token expired or invalid
    200,     # permission error
    131031,  # account has been locked
    133010,  # phone number not registered
})

#: One alert per campaign per reason per window. A 10,000-person campaign hitting
#: a paused template produces 10,000 failures; the organiser needs to be told
#: once. Notification-level idempotency dedups the rest, but short-circuiting
#: here also avoids queueing 10,000 events and 10,000 outbound webhooks.
ALERT_COOLDOWN_SECONDS = 6 * 60 * 60

REASON_TEMPLATE = 'template'
REASON_CONFIG = 'config'


def classify_failure(meta_code, error_message: str = '') -> str | None:
    """Which kind of "everything is broken" this is, or None if it is routine.

    None means the send failed for a reason specific to one recipient — a bad
    number, a block, a transient hiccup. Those are expected in any campaign and
    alerting on them would train people to ignore the alerts.
    """
    try:
        code = int(meta_code)
    except (TypeError, ValueError):
        code = None

    if code in TEMPLATE_ERROR_CODES:
        return REASON_TEMPLATE
    if code in CONFIG_ERROR_CODES:
        return REASON_CONFIG

    # A missing token never reaches Meta, so it has no code — it is raised
    # locally before the request. Recognise it by what the sender wrote.
    text = (error_message or '').lower()
    if 'configuration missing' in text or 'is not configured' in text:
        return REASON_CONFIG
    return None


def _cooldown_key(workspace_id, campaign_id, reason: str) -> str:
    return f'wa-failure-alert:{workspace_id}:{campaign_id or "none"}:{reason}'


def _recently_alerted(workspace_id, campaign_id, reason: str) -> bool:
    """True when this alert has already gone out inside the cooldown window.

    Cache-based, so an eviction costs a duplicate alert rather than a missed
    one — the safer direction to fail in. The notification layer's idempotency
    key is what actually prevents duplicates reaching a person.
    """
    key = _cooldown_key(workspace_id, campaign_id, reason)
    try:
        if cache.get(key):
            return True
        cache.set(key, 1, ALERT_COOLDOWN_SECONDS)
    except Exception:
        # Never let a cache problem swallow the alert.
        logger.exception('WhatsApp alert cooldown check failed; alerting anyway')
    return False


def _workspace_id_for(log_entry):
    campaign = getattr(log_entry, 'campaign', None)
    if campaign is not None and campaign.workspace_id:
        return campaign.workspace_id
    event = getattr(log_entry, 'event', None)
    if event is not None:
        return event.workspace_id
    return None


def alert_on_send_failure(log_entry, *, meta_code=None, error_message: str = '') -> bool:
    """Raise a notification when this failure means sending is broken.

    Returns True when an alert was emitted. Deliberately swallows its own
    errors: an alert that cannot be delivered must not take down the send path
    that noticed the problem.
    """
    try:
        reason = classify_failure(meta_code, error_message)
        if reason is None:
            return False

        workspace_id = _workspace_id_for(log_entry)
        if not workspace_id:
            logger.warning(
                'WhatsApp %s failure with no workspace to notify (log %s)',
                reason, getattr(log_entry, 'id', '?'),
            )
            return False

        campaign_id = getattr(log_entry, 'campaign_id', None)
        if _recently_alerted(workspace_id, campaign_id, reason):
            return False

        from apps.notifications.emitters import emit_notification_event

        event_type = (
            'whatsapp.template_error' if reason == REASON_TEMPLATE
            else 'whatsapp.config_error'
        )
        emit_notification_event(
            workspace_id=workspace_id,
            event_type=event_type,
            payload={
                'campaign_id': str(campaign_id) if campaign_id else '',
                'event_id': str(log_entry.event_id) if log_entry.event_id else '',
                'template_name': log_entry.template_name or '',
                'meta_code': meta_code,
                'error_message': (error_message or '')[:500],
            },
        )
        logger.warning(
            'WhatsApp %s failure alert raised for workspace %s (template=%s, code=%s)',
            reason, workspace_id, log_entry.template_name, meta_code,
        )
        return True
    except Exception:
        logger.exception('Failed to raise a WhatsApp failure alert')
        return False
