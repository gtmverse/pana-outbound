# Data migration: seed the default "Internal lead notification" email
# template + trigger for every existing workspace. Idempotent — skips any
# workspace that already has a lead_created_internal trigger.

from django.db import migrations


INTERNAL_LEAD_TEMPLATE_NAME = "New lead captured — Internal notification"


def _template_defaults(workspace_name: str) -> dict:
    return {
        "category": "lead",
        "subject": "New lead captured: {lead_name} ({lead_company})",
        "body_html": (
            "<h2 style=\"margin:0 0 12px 0;\">New lead captured</h2>"
            "<p>Hi team,</p>"
            "<p>A new lead was just captured in <strong>{workspace_name}</strong>.</p>"
            "<table cellpadding=\"6\" cellspacing=\"0\" "
            "style=\"border-collapse:collapse;margin:16px 0;font-size:14px;\">"
            "<tr><td><strong>Name:</strong></td><td>{lead_name}</td></tr>"
            "<tr><td><strong>Email:</strong></td><td>{lead_email}</td></tr>"
            "<tr><td><strong>Phone:</strong></td><td>{lead_phone}</td></tr>"
            "<tr><td><strong>Company:</strong></td><td>{lead_company}</td></tr>"
            "<tr><td><strong>Source:</strong></td><td>{lead_source}</td></tr>"
            "<tr><td><strong>Event:</strong></td><td>{event_name}</td></tr>"
            "<tr><td><strong>Captured by:</strong></td><td>{team_member_name}</td></tr>"
            "<tr><td><strong>Assigned to:</strong></td><td>{assigned_to_name}</td></tr>"
            "</table>"
            "<p><a href=\"{lead_url}\" "
            "style=\"display:inline-block;padding:10px 16px;background:#006aff;"
            "color:#fff;text-decoration:none;border-radius:6px;font-weight:600;\">"
            "Open lead in dashboard</a></p>"
            "<p style=\"color:#64748b;font-size:12px;margin-top:24px;\">"
            f"You're receiving this because you're an admin of {workspace_name}, "
            "the event owner, the capturer, the assignee, or on the CC list for "
            "this workspace notification.</p>"
        ),
        "body_text": (
            "New lead captured in {workspace_name}\n\n"
            "Name: {lead_name}\n"
            "Email: {lead_email}\n"
            "Phone: {lead_phone}\n"
            "Company: {lead_company}\n"
            "Source: {lead_source}\n"
            "Event: {event_name}\n"
            "Captured by: {team_member_name}\n"
            "Assigned to: {assigned_to_name}\n\n"
            "Open in dashboard: {lead_url}\n"
        ),
        "is_active": True,
        "is_default": True,
        "variables": [],
    }


def forwards(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    EmailTemplate = apps.get_model("emails", "EmailTemplate")
    EmailTrigger = apps.get_model("emails", "EmailTrigger")

    for workspace in Workspace.objects.all():
        # Skip if this workspace already has a lead_created_internal trigger.
        has_trigger = EmailTrigger.objects.filter(
            template__workspace=workspace,
            trigger_type="lead_created_internal",
        ).exists()
        if has_trigger:
            continue

        defaults = _template_defaults(workspace.name or "your workspace")
        template, _ = EmailTemplate.objects.get_or_create(
            workspace=workspace,
            name=INTERNAL_LEAD_TEMPLATE_NAME,
            defaults=defaults,
        )
        EmailTrigger.objects.get_or_create(
            template=template,
            trigger_type="lead_created_internal",
            defaults={
                "delay_minutes": 0,
                "is_enabled": True,
                "conditions": {"internal_cc": []},
            },
        )


def backwards(apps, schema_editor):
    EmailTrigger = apps.get_model("emails", "EmailTrigger")
    EmailTemplate = apps.get_model("emails", "EmailTemplate")

    EmailTrigger.objects.filter(trigger_type="lead_created_internal").delete()
    EmailTemplate.objects.filter(
        name=INTERNAL_LEAD_TEMPLATE_NAME, is_default=True
    ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("emails", "0001_initial"),
        ("workspaces", "0009_alter_workspaceicpconfig_company_size_range_and_more"),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
