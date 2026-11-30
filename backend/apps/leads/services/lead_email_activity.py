"""Record outbound customer emails on the lead activity timeline."""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)

# LeadActivity.action values (shown in the lead activity UI).
SEQUENCE_EMAIL_ACTION = 'sequence_email_sent'
CAMPAIGN_EMAIL_ACTION = 'campaign_email_sent'
LEAD_TRIGGER_EMAIL_ACTION = 'lead_trigger_email_sent'
EVENT_TRIGGER_EMAIL_ACTION = 'event_trigger_email_sent'
FORM_AUTO_REPLY_EMAIL_ACTION = 'form_auto_reply_email_sent'
CONNECTION_FOLLOW_UP_EMAIL_ACTION = 'connection_follow_up_email_sent'
CUSTOMER_EMAIL_ACTION = 'customer_email_sent'


def _action_for_source(source: str | None) -> str:
    from apps.email_campaigns.models import SendLogSource

    mapping = {
        SendLogSource.SEQUENCE: SEQUENCE_EMAIL_ACTION,
        SendLogSource.CAMPAIGN: CAMPAIGN_EMAIL_ACTION,
        SendLogSource.LEAD_TRIGGER: LEAD_TRIGGER_EMAIL_ACTION,
        SendLogSource.EVENT_TRIGGER: EVENT_TRIGGER_EMAIL_ACTION,
        SendLogSource.FORM_AUTO_REPLY: FORM_AUTO_REPLY_EMAIL_ACTION,
        SendLogSource.CONNECTION_FOLLOW_UP: CONNECTION_FOLLOW_UP_EMAIL_ACTION,
    }
    return mapping.get(source or '', CUSTOMER_EMAIL_ACTION)


def log_lead_email_contact(
    lead,
    *,
    email_kind: str,
    subject: str = '',
    details: str = '',
    changes: dict[str, Any] | None = None,
    user=None,
    source: str | None = None,
) -> None:
    """
    Append a lead activity row so the timeline shows the lead was contacted by email.

    Never raises — activity logging must not break delivery.
    """
    if lead is None:
        return
    try:
        from apps.leads.models.activity import LeadActivity

        action = email_kind or _action_for_source(source)
        payload = {
            'subject': (subject or '')[:500],
            'email_kind': action,
        }
        if changes:
            payload.update(changes)

        if not details:
            subject_bit = f' — “{(subject or "").strip()}”' if (subject or '').strip() else ''
            labels = {
                SEQUENCE_EMAIL_ACTION: 'Sequence email sent',
                CAMPAIGN_EMAIL_ACTION: 'Broadcast email sent',
                LEAD_TRIGGER_EMAIL_ACTION: 'Lead email sent',
                EVENT_TRIGGER_EMAIL_ACTION: 'Event email sent',
                FORM_AUTO_REPLY_EMAIL_ACTION: 'Form auto-reply sent',
                CONNECTION_FOLLOW_UP_EMAIL_ACTION: 'Connection follow-up sent',
            }
            details = f"{labels.get(action, 'Email sent')}{subject_bit}"

        LeadActivity.objects.create(
            lead=lead,
            user=user,
            action=action,
            details=details[:2000],
            changes=payload,
        )
    except Exception:
        logger.exception(
            'Failed to log lead email activity lead=%s kind=%s',
            getattr(lead, 'id', None),
            email_kind,
        )
