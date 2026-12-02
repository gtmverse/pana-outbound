"""
Idempotent default-template seeders.

These helpers are safe to call multiple times: they only create rows that
are missing, and they never overwrite admin-edited content.
"""
from typing import Tuple


INTERNAL_LEAD_TEMPLATE_NAME = "New lead captured — Internal notification"


def _default_internal_lead_template_fields(workspace_name: str) -> dict:
    """Content fields for the default internal-notification template."""
    return {
        "category": "lead",
        "subject": "New lead captured: {lead_name} ({lead_company})",
        "body_html": (
            "<h2 style=\"margin:0 0 12px 0;\">New lead captured</h2>"
            "<p>Hi team,</p>"
            f"<p>A new lead was just captured in <strong>{{workspace_name}}</strong>.</p>"
            "<table cellpadding=\"6\" cellspacing=\"0\" "
            "style=\"border-collapse:collapse;margin:16px 0;font-size:14px;\">"
            "<tr><td><strong>Name:</strong></td><td>{lead_name}</td></tr>"
            "<tr><td><strong>Email:</strong></td><td>{lead_email}</td></tr>"
            "<tr><td><strong>Phone:</strong></td><td>{lead_phone}</td></tr>"
            "<tr><td><strong>Company:</strong></td><td>{lead_company}</td></tr>"
            "<tr><td><strong>Source:</strong></td><td>{lead_source}</td></tr>"
            "<tr><td><strong>Captured by:</strong></td><td>{team_member_name}</td></tr>"
            "<tr><td><strong>Assigned to:</strong></td><td>{assigned_to_name}</td></tr>"
            "</table>"
            "<p><a href=\"{lead_url}\" "
            "style=\"display:inline-block;padding:10px 16px;background:#006aff;"
            "color:#fff;text-decoration:none;border-radius:6px;font-weight:600;\">"
            "Open lead in dashboard</a></p>"
            "<p style=\"color:#64748b;font-size:12px;margin-top:24px;\">"
            "You're receiving this because you're an admin of "
            f"{workspace_name}, the capturer, the assignee, "
            "or on the CC list for this workspace notification.</p>"
        ),
        "body_text": (
            "New lead captured in {workspace_name}\n\n"
            "Name: {lead_name}\n"
            "Email: {lead_email}\n"
            "Phone: {lead_phone}\n"
            "Company: {lead_company}\n"
            "Source: {lead_source}\n"
            "Captured by: {team_member_name}\n"
            "Assigned to: {assigned_to_name}\n\n"
            "Open in dashboard: {lead_url}\n"
        ),
        "is_active": True,
        "is_default": True,
        "platform_template_id": "lead_created_internal",
    }


def ensure_internal_lead_notification_template(workspace) -> Tuple[object, bool]:
    """
    Ensure the workspace has a default internal lead-notification template
    wired to an enabled ``lead_created_internal`` trigger.

    Safe to call many times. Returns (trigger, created) where ``created`` is
    True if the trigger row was created on this call.
    """
    # Imported lazily so this module is safe to import from migrations.
    from apps.emails.models import EmailTemplate, EmailTrigger

    fields = _default_internal_lead_template_fields(workspace.name or "your workspace")
    fields["variables"] = EmailTemplate.get_variables_for_category("lead")

    template, _ = EmailTemplate.objects.get_or_create(
        workspace=workspace,
        name=INTERNAL_LEAD_TEMPLATE_NAME,
        defaults=fields,
    )

    trigger, created = EmailTrigger.objects.get_or_create(
        template=template,
        trigger_type="lead_created_internal",
        defaults={
            "delay_minutes": 0,
            "is_enabled": True,
            "conditions": {
                "internal_cc": [],
                "selected_members": [],
            },
        },
    )

    return trigger, created
