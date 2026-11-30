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
            "<tr><td><strong>Event:</strong></td><td>{event_name}</td></tr>"
            "<tr><td><strong>Captured by:</strong></td><td>{team_member_name}</td></tr>"
            "<tr><td><strong>Assigned to:</strong></td><td>{assigned_to_name}</td></tr>"
            "</table>"
            "<p><a href=\"{lead_url}\" "
            "style=\"display:inline-block;padding:10px 16px;background:#006aff;"
            "color:#fff;text-decoration:none;border-radius:6px;font-weight:600;\">"
            "Open lead in dashboard</a></p>"
            "<p style=\"color:#64748b;font-size:12px;margin-top:24px;\">"
            "You're receiving this because you're an admin of "
            f"{workspace_name}, the event owner, the capturer, the assignee, "
            "or on the CC list for this workspace notification.</p>"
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


EVENT_REGISTRATION_TEMPLATE_NAME = "Event Registration Confirmation"

_EVENT_REGISTRATION_SUBJECT = 'Confirmation: Your registration for {event_name}'

_EVENT_REGISTRATION_HTML = '''
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
</head>
<body style="font-family: 'Inter', -apple-system, sans-serif; margin: 0; padding: 0; background-color: #f4f4f5; color: #1e293b; line-height: 1.5;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 48px 20px;">
        <tr>
            <td align="center">
                <!-- Top Logo -->
                <div style="margin-bottom: 32px; text-align: center;">
                    <span style="font-weight: 700; color: #006aff; font-size: 24px; letter-spacing: -0.02em;">{company_name}</span>
                </div>

                <!-- Main Content Box -->
                <table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                    <tr>
                        <td style="padding: 48px 40px; text-align: left;">
                            <h1 style="margin: 0 0 24px 0; color: #0f172a; font-size: 24px; font-weight: 700; text-align: center;">Registration Confirmed!</h1>
                            
                            <p style="margin: 0 0 20px 0; font-size: 16px;">Hello <strong>{attendee_name}</strong>,</p>
                            
                            <p style="margin: 0 0 24px 0; font-size: 16px;">We're excited to confirm your spot at <strong>{event_name}</strong>. Here are your event details:</p>
                            
                            <!-- Detail Card -->
                            <div style="background-color: #f8fafc; border-radius: 12px; padding: 24px; margin-bottom: 24px;">
                                <div style="margin-bottom: 12px; font-size: 15px;"><strong>📅 Date:</strong> {event_date}</div>
                                <div style="margin-bottom: 12px; font-size: 15px;"><strong>⏰ Time:</strong> {event_time}</div>
                                <div style="font-size: 15px;"><strong>📍 Location:</strong> {event_location}</div>
                            </div>
                            
                            <p style="margin: 0 0 32px 0; font-size: 16px; line-height: 1.6;">{event_description}</p>
                            
                            <div style="text-align: center; margin-bottom: 32px;">
                                {badge_pass_html}
                            </div>
                            
                            <div style="text-align: center; margin-bottom: 32px;">
                                <a href="#" style="display: inline-block; padding: 14px 32px; background-color: #f1f5f9; color: #334155; text-decoration: none; font-weight: 600; font-size: 16px; border-radius: 8px;">
                                    View Event Details
                                </a>
                            </div>
                            
                            <div style="margin-top: 40px; border-top: 1px solid #f1f5f9; padding-top: 24px; color: #64748b; font-size: 15px;">
                                Regards,<br>
                                <strong>The {company_name} Team</strong>
                            </div>
                        </td>
                    </tr>
                </table>

                <!-- Bottom Footer -->
                <div style="margin-top: 32px; text-align: center;">
                    <div style="margin-bottom: 16px; font-weight: 700; color: #94a3b8; font-size: 18px;">{company_name}</div>
                    
                    <!-- Social Links -->
                    <div style="margin-bottom: 16px;">
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124010.png" width="18" height="18" alt="FB"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124021.png" width="18" height="18" alt="TW"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" width="18" height="18" alt="LI"></a>
                    </div>

                    <p style="margin: 0; color: #94a3b8; font-size: 12px; line-height: 1.6;">
                        123 Business Street, City, State 12345<br>
                        &copy; 2026 {company_name}. All rights reserved.
                    </p>
                    <div style="margin-top: 12px;">
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Unsubscribe</a>
                        <span style="color: #cbd5e1; margin: 0 8px;">|</span>
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Privacy Policy</a>
                    </div>
                </div>
            </td>
        </tr>
    </table>
</body>
</html>
'''

_EVENT_REGISTRATION_TEXT = '''
Your Registration is Confirmed

Hello {attendee_name},

We are delighted to confirm your registration for {event_name}. We have reserved your spot and look forward to an exceptional experience.

Event Details:
- Date: {event_date}
- Time: {event_time}
- Location: {event_location}

{event_description}

We look forward to seeing you there.

Best regards,
{sender_name}
{company_name}
'''


def default_event_registration_template_fields() -> dict:
    """Content fields for the default attendee registration confirmation."""
    from apps.emails.models import EmailTemplate

    return {
        "category": "event",
        "subject": _EVENT_REGISTRATION_SUBJECT,
        "body_html": _EVENT_REGISTRATION_HTML,
        "body_text": _EVENT_REGISTRATION_TEXT,
        "variables": EmailTemplate.get_variables_for_category("event"),
        "is_default": True,
        "is_active": True,
    }


def ensure_event_registration_template(workspace) -> Tuple[object, bool]:
    """
    Ensure the workspace can send the attendee registration confirmation.

    Registration emails (with the check-in QR) only go out through an
    ``event_registration`` trigger, which used to exist only in workspaces
    someone had run ``seed_email_templates`` for — newer workspaces silently
    sent nothing. This creates the default template + trigger on first use.

    A workspace that already has any ``event_registration`` trigger (even a
    disabled one) is left alone, so an admin who switched it off stays off.
    Returns (trigger, created).
    """
    from apps.emails.models import EmailTemplate, EmailTrigger

    existing = (
        EmailTrigger.objects.filter(
            template__workspace=workspace,
            trigger_type="event_registration",
        )
        .order_by("created_at")
        .first()
    )
    if existing:
        return existing, False

    template, _ = EmailTemplate.objects.get_or_create(
        workspace=workspace,
        name=EVENT_REGISTRATION_TEMPLATE_NAME,
        defaults=default_event_registration_template_fields(),
    )
    trigger, created = EmailTrigger.objects.get_or_create(
        template=template,
        trigger_type="event_registration",
        defaults={"delay_minutes": 0, "is_enabled": True},
    )
    return trigger, created
