"""What a campaign achieved per person, beyond raw send counts.

Outcomes are read from the message log (delivered / read / failed) and the
enrolment status (opted out). Each outcome can also be listed as the people
behind it, which is what a sales team actually acts on.
"""

from __future__ import annotations


def _phones_with_log(campaign, statuses=None) -> set:
    """Numbers this campaign has a log row for, optionally in given statuses.

    `recipient_phone` is stored in Meta's wire format, which is what
    `format_phone_for_whatsapp` produces, so both sides match directly.
    """
    from apps.whatsapp.models.message_log import WhatsAppMessageLog

    qs = WhatsAppMessageLog.objects.filter(campaign=campaign)
    if statuses:
        qs = qs.filter(status__in=statuses)
    return set(qs.values_list('recipient_phone', flat=True))


def _enrollment_ids_by_phone(enrollments, phones) -> list:
    """Enrolment ids whose normalised number is in `phones`."""
    from apps.whatsapp.utils import format_phone_for_whatsapp

    return [
        enrollment_id
        for enrollment_id, phone, whatsapp_phone in enrollments.values_list(
            'id', 'lead__phone', 'lead__whatsapp_phone',
        )
        if format_phone_for_whatsapp(whatsapp_phone or phone or '') in phones
    ]


def _status_sets():
    from apps.whatsapp.models.message_log import WhatsAppMessageLog

    status = WhatsAppMessageLog.MessageStatus
    return {
        'delivered': [status.DELIVERED, status.READ],
        'read': [status.READ],
        'failed': [status.FAILED],
    }


def build_campaign_outcomes(campaign, enrollments) -> dict:
    """The outcome block for the analytics endpoint."""
    total = enrollments.count()
    outcomes = {'opted_out': enrollments.filter(status='unsubscribed').count()}
    for key, statuses in _status_sets().items():
        phones = _phones_with_log(campaign, statuses)
        count = len(_enrollment_ids_by_phone(enrollments, phones)) if phones else 0
        outcomes[key] = count
        outcomes[f'{key}_pct'] = round(count * 100 / total, 1) if total else 0
    return outcomes


#: The outcomes a person can be listed under.
OUTCOME_KEYS = ('opted_out', 'delivered', 'read', 'failed')


def enrollments_for_outcome(campaign, enrollments, outcome: str):
    """The enrolments behind one outcome tile, or None for an unknown key."""
    if outcome == 'opted_out':
        return enrollments.filter(status='unsubscribed')

    statuses = _status_sets().get(outcome)
    if statuses is None:
        return None
    phones = _phones_with_log(campaign, statuses)
    if not phones:
        return enrollments.none()
    return enrollments.filter(id__in=_enrollment_ids_by_phone(enrollments, phones))
