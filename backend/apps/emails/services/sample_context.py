"""Sample variable context for template test sends."""

from __future__ import annotations

from typing import Any, Dict, Optional, Tuple

from django.conf import settings

from apps.emails.models import EmailTemplate

BADGE_PLACEHOLDERS = (
    "badge_url",
    "badge_qr_url",
    "badge_qr_html",
    "badge_link_html",
    "badge_pass_html",
)

SAMPLE_BADGE_URL = "https://share.example.com/badge/sample-event-id/SAMPLE01"
SAMPLE_BADGE_QR_URL = (
    "https://api.example.com/api/public/badges/sample-event-id/SAMPLE01/qr/"
)


def template_uses_badge_placeholders(template: EmailTemplate) -> bool:
    blob = " ".join(
        str(part or "")
        for part in (template.subject, template.body_html, template.body_text)
    )
    return any(f"{{{key}}}" in blob for key in BADGE_PLACEHOLDERS)


def should_include_badge_sample(template: EmailTemplate) -> bool:
    """Fill check-in pass sample data only when the template uses those variables."""
    return template_uses_badge_placeholders(template)


def build_badge_sample_fields() -> Dict[str, Any]:
    return {
        "badge_url": SAMPLE_BADGE_URL,
        "badge_code": "SAMPLE01",
        "badge_qr_url": SAMPLE_BADGE_QR_URL,
        "badge_qr_html": (
            '<img src="cid:attendee-pass-qr" '
            'alt="Check-in QR code" width="180" height="180" '
            'style="display:block;margin:16px auto;border-radius:12px;'
            'border:1px solid #e2e8f0;" />'
        ),
        "badge_link_html": (
            f'<p style="text-align:center;"><a href="{SAMPLE_BADGE_URL}">'
            "View your check-in pass</a></p>"
        ),
        "badge_pass_html": (
            '<p style="text-align:center;font-weight:600;">Your check-in pass</p>'
            '<img src="cid:attendee-pass-qr" alt="Check-in QR code" '
            'width="180" height="180" />'
            f'<p style="text-align:center;"><a href="{SAMPLE_BADGE_URL}">'
            "View your check-in pass</a></p>"
        ),
    }


def build_email_template_test_context(
    template: EmailTemplate,
    workspace,
    user,
    to_email: str,
) -> Tuple[Dict[str, Any], Optional[str]]:
    """
    Build sample substitution context for a test send.

    Check-in pass sample fields are included only when the template uses
    a badge placeholder. Trigger type alone never injects a pass.
    """
    trigger_type = (
        template.triggers.filter(is_enabled=True)
        .values_list("trigger_type", flat=True)
        .first()
    )
    display_name = getattr(user, "name", None) or getattr(user, "email", "") or "Sales Rep"
    app_domain = getattr(settings, "APP_DOMAIN", "https://app.pana.space").rstrip("/")

    context: Dict[str, Any] = {
        "workspace_name": workspace.name,
        "sender_name": display_name,
        "sender_email": getattr(user, "email", "") or "",
        "company_name": workspace.name,
        "event_name": "Sample Event",
        "event_date": "March 15, 2026",
        "event_time": "10:00 AM",
        "event_location": "Virtual",
        "event_description": "This is a sample event description.",
        "attendee_name": display_name if getattr(user, "name", None) else "Test User",
        "attendee_email": to_email,
        "lead_name": "Sample Lead",
        "lead_first_name": "Sample",
        "lead_last_name": "Lead",
        "lead_email": to_email,
        "lead_company": "Sample Company",
        "lead_phone": "+1 555 0100",
        "lead_source": "Website",
        "assigned_to": display_name,
        "assigned_to_name": display_name,
        "team_member_name": display_name,
        "lead_status": "New",
        "lead_url": f"{app_domain}/events/{workspace.id}/leads/sample",
    }
    if should_include_badge_sample(template):
        context.update(build_badge_sample_fields())
    return context, trigger_type
