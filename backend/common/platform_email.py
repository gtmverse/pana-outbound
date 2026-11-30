"""
Send platform transactional emails rendered from React Email templates.
"""
from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional, Union

import resend
from django.conf import settings

from common.email_renderer import EmailRenderError, render_platform_email

logger = logging.getLogger(__name__)

Recipient = Union[str, List[str]]


def _normalize_recipients(value: Recipient) -> List[str]:
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []
    return [e.strip() for e in value if e and str(e).strip()]


def send_platform_email(
    template_id: str,
    to: Recipient,
    props: Optional[Dict[str, Any]] = None,
    *,
    subject: Optional[str] = None,
    cc: Optional[List[str]] = None,
    bcc: Optional[List[str]] = None,
    reply_to: Optional[str] = None,
    from_email: Optional[str] = None,
    attachments: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Render a React Email template and send via Resend.

    Returns Resend API response dict (may include error key).
    """
    recipients = _normalize_recipients(to)
    if not recipients:
        return {'id': None, 'error': 'No recipients'}

    if not getattr(settings, 'RESEND_API_KEY', None):
        logger.warning(
            'RESEND_API_KEY not configured; skipping platform email %s to %s',
            template_id,
            recipients,
        )
        return {'id': None, 'error': 'RESEND_API_KEY not configured'}

    try:
        rendered = render_platform_email(
            template_id,
            props,
            subject_override=subject,
        )
    except EmailRenderError as exc:
        logger.exception('Platform email render failed: %s', template_id)
        return {'id': None, 'error': str(exc)}

    resend.api_key = settings.RESEND_API_KEY
    params: Dict[str, Any] = {
        'from': from_email or settings.RESEND_FROM_EMAIL,
        'to': recipients,
        'subject': rendered['subject'],
        'html': rendered['html'],
    }
    if rendered.get('text'):
        params['text'] = rendered['text']
    if cc:
        params['cc'] = [e.strip() for e in cc if e and str(e).strip()]
    if bcc:
        params['bcc'] = [e.strip() for e in bcc if e and str(e).strip()]
    if reply_to:
        params['reply_to'] = reply_to.strip()
    if attachments:
        params['attachments'] = attachments

    try:
        response = resend.Emails.send(params)
        logger.info(
            'Platform email sent template=%s to=%s id=%s',
            template_id,
            recipients,
            response.get('id') if isinstance(response, dict) else response,
        )
        return response if isinstance(response, dict) else {'id': response}
    except Exception as exc:
        logger.exception('Resend send failed template=%s', template_id)
        return {'id': None, 'error': str(exc)}
