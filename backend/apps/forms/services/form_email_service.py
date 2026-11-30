"""Send form submission notification (Resend) and auto-reply (mailbox) emails."""
from __future__ import annotations

import html
import logging
from typing import Any, Dict, List, Optional, Tuple

from django.conf import settings

from apps.email_campaigns.models import SendLogSource
from apps.emails.services.customer_delivery import send_customer_platform_email
from apps.forms.models import Form, FormSubmission
from common.platform_email import send_platform_email

logger = logging.getLogger(__name__)


def is_resend_configured() -> bool:
    return bool(getattr(settings, "RESEND_API_KEY", ""))


def get_resend_from_email() -> str:
    return getattr(settings, "RESEND_FROM_EMAIL", "") or ""


def _submission_rows(form: Form, submission: FormSubmission) -> List[Tuple[str, str]]:
    rows: List[Tuple[str, str]] = []
    for fdef in form.fields or []:
        field_id = fdef.get("id")
        if not field_id or field_id not in (submission.data or {}):
            continue
        raw = submission.data.get(field_id)
        value = "" if raw is None else str(raw).strip()
        label = (fdef.get("label") or field_id).strip()
        rows.append((label, value))
    return rows


def build_submission_summary(
    form: Form,
    submission: FormSubmission,
) -> Tuple[str, str]:
    """Return plain-text and HTML summaries of submission field values."""
    rows = _submission_rows(form, submission)
    if not rows:
        plain = "(no fields)"
        body_html = "<p><em>No field values recorded.</em></p>"
        return plain, body_html

    plain_lines = [f"{label}: {value or '—'}" for label, value in rows]
    plain = "\n".join(plain_lines)

    table_rows = "".join(
        f"<tr><td style=\"padding:8px 12px;border-bottom:1px solid #eee;"
        f"font-weight:600;color:#374151;vertical-align:top;\">"
        f"{html.escape(label)}</td>"
        f"<td style=\"padding:8px 12px;border-bottom:1px solid #eee;color:#111827;\">"
        f"{html.escape(value or '—')}</td></tr>"
        for label, value in rows
    )
    body_html = (
        f"<p style=\"margin:0 0 16px;color:#374151;\">"
        f"New submission for <strong>{html.escape(form.name)}</strong>:</p>"
        f"<table style=\"border-collapse:collapse;width:100%;max-width:560px;"
        f"font-family:sans-serif;font-size:14px;\">{table_rows}</table>"
    )
    return plain, body_html


def resolve_organizer_email(form: Form, email_settings: Dict[str, Any]) -> str:
    explicit = (email_settings.get("organizer_email") or "").strip()
    if explicit:
        return explicit
    if form.created_by:
        return (getattr(form.created_by, "email", "") or "").strip()
    return ""


def send_organizer_notification(
    form: Form,
    submission: FormSubmission,
    *,
    organizer_email: str,
) -> Dict[str, Any]:
    """Organizer notifications remain on the platform/Resend path."""
    rows = _submission_rows(form, submission)
    submission_fields = [
        {'label': label, 'value': value or '—'}
        for label, value in rows
    ]
    return send_platform_email(
        'form_organizer_notification',
        organizer_email,
        {
            'form_name': form.name,
            'submission_fields': submission_fields,
        },
    )


def send_auto_reply(
    form: Form,
    submission: FormSubmission,
    *,
    respondent_email: str,
    email_settings: Dict[str, Any],
) -> Dict[str, Any]:
    """Respondent auto-replies go through the workspace mailbox (no Resend)."""
    subject = (
        email_settings.get('auto_reply_subject')
        or f'Thank you for submitting {form.name}'
    )
    message = (
        email_settings.get('auto_reply_body')
        or 'Thank you for your submission. We will be in touch soon.'
    )
    reply_to = resolve_organizer_email(form, email_settings) or None
    workspace = form.workspace
    return send_customer_platform_email(
        workspace,
        'form_auto_reply',
        respondent_email,
        {
            'form_name': form.name,
            'message': message,
        },
        subject=subject,
        source=SendLogSource.FORM_AUTO_REPLY,
        lead=getattr(submission, 'lead', None),
        reply_to=reply_to,
    )


def handle_form_submission_emails(form: Form, submission: FormSubmission) -> None:
    """Send organizer notification and/or respondent auto-reply when configured."""
    es = form.email_settings or {}
    notify_on = es.get("notify_organizer")
    organizer_email = resolve_organizer_email(form, es) if notify_on else ""

    auto_reply_on = es.get("send_auto_reply")
    reply_field_id = (es.get("reply_to_field_id") or "").strip()

    if not notify_on and not (auto_reply_on and reply_field_id):
        return

    try:
        if notify_on and organizer_email:
            if not is_resend_configured():
                logger.warning(
                    "RESEND_API_KEY is not configured; skipping organizer notification "
                    "for form=%s submission=%s",
                    form.pk,
                    submission.pk,
                )
            else:
                result = send_organizer_notification(
                    form,
                    submission,
                    organizer_email=organizer_email,
                )
                if result.get("error"):
                    logger.error(
                        "Organizer notification failed for form=%s submission=%s: %s",
                        form.pk,
                        submission.pk,
                        result["error"],
                    )
        elif notify_on:
            logger.warning(
                "Notify organizer enabled but no recipient email (form=%s submission=%s)",
                form.pk,
                submission.pk,
            )

        if auto_reply_on and reply_field_id:
            respondent_raw = (submission.data or {}).get(reply_field_id)
            respondent_email = (
                str(respondent_raw).strip() if respondent_raw is not None else ""
            )
            if respondent_email and "@" in respondent_email:
                result = send_auto_reply(
                    form,
                    submission,
                    respondent_email=respondent_email,
                    email_settings=es,
                )
                if result.get("error"):
                    logger.error(
                        "Auto-reply failed for form=%s submission=%s: %s",
                        form.pk,
                        submission.pk,
                        result["error"],
                    )
            else:
                logger.warning(
                    "Auto-reply enabled but no valid email in field %s (submission %s)",
                    reply_field_id,
                    submission.pk,
                )
    except Exception:
        logger.exception(
            "Form email dispatch failed for form=%s submission=%s",
            form.pk,
            submission.pk,
        )
