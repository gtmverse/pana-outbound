"""
Customer-facing email delivery via the workspace default mailbox.

Never falls back to Resend. Platform/internal mail continues to use
``send_platform_email`` / ``send_workspace_template_email``.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from django.utils import timezone

from apps.email_campaigns.models import EmailSendLog, SendLogSource, SendLogStatus
from apps.email_campaigns.services.mailbox_defaults import get_usable_mailbox
from apps.email_campaigns.services.mailbox_send import send_via_mailbox
from apps.emails.models import EmailTemplate
from apps.emails.services.platform_template_email import (
    build_platform_props,
    resolve_platform_template_id,
)
from apps.emails.services.template_service import EmailTemplateService
from common.email_renderer import EmailRenderError, render_platform_email

logger = logging.getLogger(__name__)


class CustomerDeliveryError(Exception):
    """Raised when customer email cannot be delivered via mailbox."""

    def __init__(self, message: str, *, code: str = 'delivery_failed'):
        super().__init__(message)
        self.code = code
        self.message = message


def _log_delivery(
    *,
    workspace_id,
    recipient: str,
    connection,
    source: str,
    success: bool,
    error: str = '',
    provider_message_id: str = '',
    lead=None,
) -> EmailSendLog:
    return EmailSendLog.objects.create(
        workspace_id=workspace_id,
        lead=lead,
        recipient_email=recipient,
        mailbox_connection=connection,
        source=source,
        provider_message_id=provider_message_id or '',
        status=SendLogStatus.SENT if success else SendLogStatus.FAILED,
        error_message=(error or '')[:2000],
        sent_at=timezone.now() if success else None,
    )


def render_workspace_template_content(
    template: EmailTemplate,
    context: Dict[str, Any],
    *,
    trigger_type: Optional[str] = None,
    subject_override: Optional[str] = None,
) -> Dict[str, str]:
    """
    Render subject/HTML/text for a workspace template without sending.

    Uses React Email when a platform template is configured; otherwise legacy HTML.
    """
    if not template.is_active:
        raise CustomerDeliveryError('Template is inactive', code='template_inactive')

    platform_id = resolve_platform_template_id(template, trigger_type)
    rendered_legacy = EmailTemplateService.render_template(template, context)
    subject = subject_override or rendered_legacy['subject']

    if platform_id:
        props = build_platform_props(platform_id, context)
        try:
            rendered = render_platform_email(
                platform_id,
                props,
                subject_override=subject,
            )
        except EmailRenderError as exc:
            raise CustomerDeliveryError(
                f'Failed to render email template: {exc}',
                code='render_failed',
            ) from exc
        return _with_hosted_badge_qr({
            'subject': rendered.get('subject') or subject,
            'html': rendered.get('html') or '',
            'text': rendered.get('text') or rendered_legacy.get('body_text') or '',
        }, context)

    return _with_hosted_badge_qr({
        'subject': subject,
        'html': rendered_legacy.get('body_html') or '',
        'text': rendered_legacy.get('body_text') or '',
    }, context)


def _with_hosted_badge_qr(content: Dict[str, str], context: Dict[str, Any]) -> Dict[str, str]:
    """
    Mailbox sends carry no inline attachments, so swap the cid: QR for the
    public PNG and make sure the plain-text part has the pass link too.
    """
    from apps.leads.services.badge_qr import use_hosted_badge_qr

    html = use_hosted_badge_qr(content.get('html') or '', context)
    text = content.get('text') or ''
    badge_url = (context.get('badge_url') or '').strip()
    if badge_url and badge_url in html and badge_url not in text:
        pass_line = f'Your check-in pass: {badge_url}'
        text = f'{text.rstrip()}\n\n{pass_line}' if text.strip() else pass_line
    return {**content, 'html': html, 'text': text}


def send_customer_email(
    workspace,
    *,
    to_email: str,
    subject: str,
    html: str,
    text: str = '',
    source: str = SendLogSource.OTHER,
    lead=None,
    reply_to: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Send a pre-rendered customer email through the workspace mailbox.

    Returns ``{'id': message_id}`` on success or ``{'id': None, 'error': ...}``
    on failure. Never uses Resend.
    """
    recipient = (to_email or '').strip()
    if not recipient:
        return {'id': None, 'error': 'No recipient email'}

    workspace_id = getattr(workspace, 'id', workspace)
    connection = get_usable_mailbox(workspace_id)
    if not connection:
        error = (
            'No connected mailbox. Connect a mailbox in Settings → Integrations '
            'to send customer emails.'
        )
        _log_delivery(
            workspace_id=workspace_id,
            recipient=recipient,
            connection=None,
            source=source,
            success=False,
            error=error,
            lead=lead,
        )
        logger.warning(
            'Customer email aborted (no mailbox) workspace=%s to=%s source=%s',
            workspace_id,
            recipient,
            source,
        )
        return {'id': None, 'error': error, 'code': 'no_mailbox'}

    # reply_to is not supported by all adapters yet; include in HTML footer if needed later.
    _ = reply_to

    result = send_via_mailbox(
        connection,
        to=recipient,
        subject=subject,
        html=html,
        text=text or None,
    )
    _log_delivery(
        workspace_id=workspace_id,
        recipient=recipient,
        connection=connection,
        source=source,
        success=result.success,
        error=result.error,
        provider_message_id=result.provider_message_id,
        lead=lead,
    )
    if not result.success:
        logger.error(
            'Customer mailbox send failed workspace=%s mailbox=%s to=%s: %s',
            workspace_id,
            connection.id,
            recipient,
            result.error,
        )
        return {
            'id': None,
            'error': result.error or 'Mailbox send failed',
            'code': 'mailbox_send_failed',
        }

    if lead is not None:
        from apps.leads.services.lead_email_activity import log_lead_email_contact

        log_lead_email_contact(
            lead,
            email_kind='',
            source=source,
            subject=subject,
            changes={
                'source': source,
                'provider_message_id': result.provider_message_id or '',
            },
        )

    return {'id': result.provider_message_id}


def send_customer_template_email(
    workspace,
    template: EmailTemplate,
    to_email: str,
    context: Dict[str, Any],
    *,
    trigger_type: Optional[str] = None,
    source: str = SendLogSource.OTHER,
    lead=None,
) -> Dict[str, Any]:
    """Render a workspace EmailTemplate and deliver via mailbox (no Resend)."""
    try:
        content = render_workspace_template_content(
            template,
            context,
            trigger_type=trigger_type,
        )
    except CustomerDeliveryError as exc:
        workspace_id = getattr(workspace, 'id', workspace)
        _log_delivery(
            workspace_id=workspace_id,
            recipient=(to_email or '').strip() or 'unknown',
            connection=None,
            source=source,
            success=False,
            error=exc.message,
            lead=lead,
        )
        return {'id': None, 'error': exc.message, 'code': exc.code}

    return send_customer_email(
        workspace,
        to_email=to_email,
        subject=content['subject'],
        html=content['html'],
        text=content.get('text') or '',
        source=source,
        lead=lead,
    )


def send_customer_platform_email(
    workspace,
    template_id: str,
    to_email: str,
    props: Optional[Dict[str, Any]] = None,
    *,
    subject: Optional[str] = None,
    source: str = SendLogSource.OTHER,
    lead=None,
    reply_to: Optional[str] = None,
) -> Dict[str, Any]:
    """Render a React Email platform template and deliver via mailbox."""
    try:
        rendered = render_platform_email(
            template_id,
            props,
            subject_override=subject,
        )
    except EmailRenderError as exc:
        workspace_id = getattr(workspace, 'id', workspace)
        error = f'Failed to render email template: {exc}'
        _log_delivery(
            workspace_id=workspace_id,
            recipient=(to_email or '').strip() or 'unknown',
            connection=None,
            source=source,
            success=False,
            error=error,
            lead=lead,
        )
        return {'id': None, 'error': error, 'code': 'render_failed'}

    return send_customer_email(
        workspace,
        to_email=to_email,
        subject=rendered.get('subject') or subject or '',
        html=rendered.get('html') or '',
        text=rendered.get('text') or '',
        source=source,
        lead=lead,
        reply_to=reply_to,
    )
