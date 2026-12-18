"""Render campaign/sequence email content with lead variables."""

from __future__ import annotations

import re

from apps.emails.models import EmailTemplate
from apps.emails.services.trigger_service import (
    EmailTriggerService,
    _user_display_name,
)


# Editors sometimes store braces as entities, so the mail client still shows
# {sender_email} while the raw HTML no longer contains those characters.
_ENCODED_PLACEHOLDER = re.compile(
    r'(?:&#123;|&#x7b;)(\w+)(?:&#125;|&#x7d;)',
    re.IGNORECASE,
)
_INVISIBLE = re.compile(r'[\u200b\u200c\u200d\ufeff\u2060]')


def _substitute(text: str, context: dict) -> str:
    if not text:
        return text

    def replacer(match):
        var_name = match.group(1)
        value = context.get(var_name, match.group(0))
        return str(value) if value is not None else ''

    text = _INVISIBLE.sub('', text)
    text = _ENCODED_PLACEHOLDER.sub(r'{\1}', text)
    return re.sub(r'\{(\w+)\}', replacer, text)


def mailbox_sender_name(connection) -> str:
    """Name of the account that sends this message.

    Uses the mailbox display name (the identity on the connected account).
    Falls back to the app user who connected that mailbox. Does not use the
    lead assignee — that person may not be the one sending.
    """
    if connection is None:
        return ''
    name = (getattr(connection, 'display_name', None) or '').strip()
    if name:
        return name
    return _user_display_name(getattr(connection, 'connected_by', None))


def mailbox_sender_email(connection) -> str:
    """Address on the From line for this send.

    SMTP uses the configured from address. Gmail and Outlook use the connected
    mailbox address. Falls back to the user who connected the mailbox. Does not
    use the lead assignee.
    """
    if connection is None:
        return ''
    config = getattr(connection, 'config', None) or {}
    from_email = ''
    if isinstance(config, dict):
        from_email = (config.get('from_email') or '').strip()
    if from_email:
        return from_email
    mailbox_email = (getattr(connection, 'email_address', None) or '').strip()
    if mailbox_email:
        return mailbox_email
    connected_by = getattr(connection, 'connected_by', None)
    return (getattr(connected_by, 'email', None) or '').strip()


def step_content_for_lead(step, lead) -> tuple[str, str]:
    """(subject, body_html) of a sequence step for one lead.

    Autopilot writes every step per prospect and stores it on the lead
    (raw_payload.outbound.emails); fall back to the shared step otherwise.
    """
    payload = getattr(lead, 'raw_payload', None) if lead is not None else None
    outbound = payload.get('outbound') if isinstance(payload, dict) else None
    emails = outbound.get('emails') if isinstance(outbound, dict) else None
    if isinstance(emails, dict) and emails.get('sequence_id') == str(step.sequence_id):
        item = (emails.get('steps') or {}).get(str(step.step_order))
        if isinstance(item, dict) and item.get('subject') and item.get('body_html'):
            return item['subject'], item['body_html']
    return step.subject, step.body_html


def render_email_content(
    *,
    subject: str,
    body_html: str,
    lead,
    workspace=None,
    email_template: EmailTemplate | None = None,
    mailbox=None,
) -> tuple[str, str]:
    """Return (subject, body_html) with variables substituted.

    When ``mailbox`` is the connection selected for this send, ``{sender_name}``
    and ``{sender_email}`` come from that mailbox so they match the From account.
    """
    if email_template:
        subject = subject or email_template.subject
        body_html = body_html or email_template.body_html

    context = EmailTriggerService.get_context_for_lead(lead, workspace=workspace)
    if workspace:
        context['company_name'] = getattr(workspace, 'name', '') or ''
        context['workspace_name'] = context['company_name']

    if mailbox is not None:
        context['sender_name'] = mailbox_sender_name(mailbox)
        context['sender_email'] = mailbox_sender_email(mailbox)

    rendered_subject = _substitute(subject or '', context)
    rendered_body = _substitute(body_html or '', context)
    return rendered_subject, rendered_body


_VAR_PATTERN = re.compile(r'\{([a-zA-Z0-9_]+)\}')


def extract_variables(text: str) -> list[str]:
    return list(dict.fromkeys(_VAR_PATTERN.findall(text or '')))
