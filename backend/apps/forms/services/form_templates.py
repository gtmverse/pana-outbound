"""Built-in form templates for event registration and meetup RSVP."""

from __future__ import annotations

import copy
from typing import TYPE_CHECKING, Any

from apps.forms.models import Form, FormModule, FormStatus

if TYPE_CHECKING:
    from apps.events.models.event import Event
    from apps.workspaces.models import Workspace

FORM_TEMPLATE_KEYS = (
    "event_registration_full",
    "meetup_rsvp",
    "meetup_rsvp_approval",
    "webinar_registration",
)

_TEMPLATE_CATALOG: dict[str, dict[str, Any]] = {
    "event_registration_full": {
        "label": "Event registration",
        "description": "Open registration for conferences and full events — issues attendee pass on submit.",
        "module": FormModule.LEADS,
        "name": "Event registration",
        "fields": [
            {
                "id": "f_first_name",
                "type": "text",
                "label": "First name",
                "required": True,
                "placeholder": "Alex",
            },
            {
                "id": "f_last_name",
                "type": "text",
                "label": "Last name",
                "required": False,
                "placeholder": "Rivera",
            },
            {
                "id": "f_email",
                "type": "email",
                "label": "Work email",
                "required": True,
                "placeholder": "you@company.com",
            },
            {
                "id": "f_phone",
                "type": "phone",
                "label": "Phone number",
                "required": True,
                "placeholder": "+91 98765 43210",
            },
            {
                "id": "f_company",
                "type": "text",
                "label": "Company",
                "required": False,
                "placeholder": "Acme Inc.",
            },
            {
                "id": "f_job_title",
                "type": "text",
                "label": "Job title",
                "required": False,
                "placeholder": "Marketing Director",
            },
            {
                "id": "f_whatsapp",
                "type": "whatsapp",
                "label": "WhatsApp number",
                "required": False,
                "placeholder": "+91 98765 43210",
                "help_text": (
                    "Leave this blank if you would rather not be messaged on "
                    "WhatsApp. Often a different handset to the phone above."
                ),
            },
        ],
        "lead_mapping": {
            "f_first_name": "first_name",
            "f_last_name": "last_name",
            "f_email": "email",
            "f_company": "company",
            "f_job_title": "job_title",
            "f_phone": "phone",
            "f_whatsapp": "whatsapp_phone",
        },
        "settings": {
            "form_template_key": "event_registration_full",
            "registration_mode": "open",
            "form_title": "Register for the event",
            "form_description": "Complete the form below to secure your spot.",
            "submit_text": "Register",
            "success_message": "You're registered!",
            "success_followup_text": (
                "Check your email for your attendee pass and QR code. "
                "You can also save the pass shown on this page."
            ),
            "post_submit_action": "thank_you",
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
            "confetti_enabled": True,
            "alignment": "center",
            "vertical_position": "center",
        },
    },
    "meetup_rsvp": {
        "label": "Meetup RSVP",
        "description": "Lightweight RSVP for meetups — instant confirmation and attendee pass.",
        "module": FormModule.LEADS,
        "name": "Meetup RSVP",
        "fields": [
            {
                "id": "f_first_name",
                "type": "text",
                "label": "First name",
                "required": True,
            },
            {
                "id": "f_email",
                "type": "email",
                "label": "Email",
                "required": True,
            },
            {
                "id": "f_phone",
                "type": "phone",
                "label": "Phone number",
                "required": True,
                "placeholder": "+91 98765 43210",
            },
            {
                "id": "f_company",
                "type": "text",
                "label": "Company (optional)",
                "required": False,
            },
            {
                "id": "f_whatsapp",
                "type": "whatsapp",
                "label": "WhatsApp number",
                "required": False,
                "placeholder": "+91 98765 43210",
                "help_text": (
                    "Leave this blank if you would rather not be messaged on "
                    "WhatsApp. Often a different handset to the phone above."
                ),
            },
        ],
        "lead_mapping": {
            "f_first_name": "first_name",
            "f_email": "email",
            "f_company": "company",
            "f_phone": "phone",
            "f_whatsapp": "whatsapp_phone",
        },
        "settings": {
            "form_template_key": "meetup_rsvp",
            "registration_mode": "open",
            "form_title": "RSVP",
            "form_description": "Let us know you're coming.",
            "submit_text": "RSVP now",
            "success_message": "You're on the list!",
            "success_followup_text": (
                "We've sent your attendee pass by email. Save the QR code on this page for check-in."
            ),
            "post_submit_action": "thank_you",
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
            "confetti_enabled": True,
            "alignment": "center",
        },
    },
    "meetup_rsvp_approval": {
        "label": "Meetup RSVP (approval required)",
        "description": "RSVP requests reviewed by organizers — pass sent after approval.",
        "module": FormModule.LEADS,
        "name": "Meetup RSVP",
        "fields": [
            {
                "id": "f_first_name",
                "type": "text",
                "label": "First name",
                "required": True,
            },
            {
                "id": "f_email",
                "type": "email",
                "label": "Email",
                "required": True,
            },
            {
                "id": "f_phone",
                "type": "phone",
                "label": "Phone number",
                "required": True,
                "placeholder": "+91 98765 43210",
            },
            {
                "id": "f_company",
                "type": "text",
                "label": "Company",
                "required": False,
            },
            {
                "id": "f_linkedin",
                "type": "text",
                "label": "LinkedIn profile (optional)",
                "required": False,
                "placeholder": "https://linkedin.com/in/...",
            },
            {
                "id": "f_whatsapp",
                "type": "whatsapp",
                "label": "WhatsApp number",
                "required": False,
                "placeholder": "+91 98765 43210",
                "help_text": (
                    "Leave this blank if you would rather not be messaged on "
                    "WhatsApp. Often a different handset to the phone above."
                ),
            },
        ],
        "lead_mapping": {
            "f_first_name": "first_name",
            "f_email": "email",
            "f_company": "company",
            "f_linkedin": "linkedin_url",
            "f_phone": "phone",
            "f_whatsapp": "whatsapp_phone",
        },
        "settings": {
            "form_template_key": "meetup_rsvp_approval",
            "registration_mode": "approval_required",
            "form_title": "Request to attend",
            "form_description": "Submit your details — we'll confirm your spot by email.",
            "submit_text": "Submit RSVP",
            "success_message": "RSVP received",
            "success_followup_text": (
                "Thanks for your interest. The organizer will review your request "
                "and email you if you're approved."
            ),
            "post_submit_action": "thank_you",
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
            "confetti_enabled": False,
            "alignment": "center",
        },
    },
    "webinar_registration": {
        "label": "Webinar registration",
        "description": "Registration for online webinars with instant confirmation.",
        "module": FormModule.LEADS,
        "name": "Webinar registration",
        "fields": [
            {
                "id": "f_first_name",
                "type": "text",
                "label": "First name",
                "required": True,
            },
            {
                "id": "f_last_name",
                "type": "text",
                "label": "Last name",
                "required": False,
            },
            {
                "id": "f_email",
                "type": "email",
                "label": "Email",
                "required": True,
            },
            {
                "id": "f_phone",
                "type": "phone",
                "label": "Phone number",
                "required": True,
                "placeholder": "+91 98765 43210",
            },
            {
                "id": "f_company",
                "type": "text",
                "label": "Company",
                "required": False,
            },
            {
                "id": "f_whatsapp",
                "type": "whatsapp",
                "label": "WhatsApp number",
                "required": False,
                "placeholder": "+91 98765 43210",
                "help_text": (
                    "Leave this blank if you would rather not be messaged on "
                    "WhatsApp. Often a different handset to the phone above."
                ),
            },
        ],
        "lead_mapping": {
            "f_first_name": "first_name",
            "f_last_name": "last_name",
            "f_email": "email",
            "f_company": "company",
            "f_phone": "phone",
            "f_whatsapp": "whatsapp_phone",
        },
        "settings": {
            "form_template_key": "webinar_registration",
            "registration_mode": "open",
            "form_title": "Register for the webinar",
            "form_description": "Save your seat — we'll send joining details by email.",
            "submit_text": "Register",
            "success_message": "You're registered!",
            "success_followup_text": "Check your inbox for webinar access details.",
            "post_submit_action": "thank_you",
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
            "confetti_enabled": True,
            "alignment": "center",
        },
    },
}


def list_form_templates() -> list[dict[str, str]]:
    return [
        {
            "key": key,
            "label": row["label"],
            "description": row["description"],
            "module": row["module"],
        }
        for key, row in _TEMPLATE_CATALOG.items()
    ]


def get_form_template(template_key: str) -> dict[str, Any] | None:
    return _TEMPLATE_CATALOG.get(template_key)


def event_format_key(event: "Event") -> str:
    event_type = getattr(event, "event_type", None)
    if event_type and isinstance(getattr(event_type, "metadata", None), dict):
        return str(event_type.metadata.get("format_key") or "").strip().lower()
    return ""


def is_owned_event(event: "Event") -> bool:
    custom = event.custom_fields_data if isinstance(event.custom_fields_data, dict) else {}
    return custom.get("event_participation") == "owned"


def template_key_for_owned_event(event: "Event") -> str:
    """Pick the default registration template from event type."""
    fmt = event_format_key(event)
    if fmt == "meetup":
        return "meetup_rsvp_approval"
    if fmt == "webinar":
        return "webinar_registration"
    return "event_registration_full"


def _registration_form_display_name(event: "Event", template_key: str) -> str:
    base = (event.name or "Event").strip()
    if template_key in ("meetup_rsvp", "meetup_rsvp_approval"):
        suffix = "RSVP"
    elif template_key == "webinar_registration":
        suffix = "Webinar registration"
    else:
        suffix = "Registration"
    return f"{base} — {suffix}"[:200]


def create_form_from_template(
    workspace: "Workspace",
    template_key: str,
    *,
    event: "Event | None" = None,
    created_by=None,
    name: str | None = None,
    publish: bool = True,
) -> Form:
    """Clone a built-in template into a workspace form."""
    row = get_form_template(template_key)
    if not row:
        raise ValueError(f"Unknown form template: {template_key}")

    from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

    ensure_workspace_lead_statuses(workspace.id)

    settings = copy.deepcopy(row["settings"])
    if event:
        settings["default_event_id"] = str(event.id)

    form_name = (name or row["name"]).strip()
    if event and not name:
        form_name = _registration_form_display_name(event, template_key)

    form = Form.objects.create(
        workspace=workspace,
        name=form_name,
        description=row.get("description", ""),
        status=FormStatus.PUBLISHED if publish else FormStatus.DRAFT,
        module=row["module"],
        fields=copy.deepcopy(row["fields"]),
        settings=settings,
        lead_mapping=copy.deepcopy(row["lead_mapping"]),
        created_by=created_by,
    )
    return form


def provision_registration_form_for_event(
    event: "Event",
    *,
    created_by=None,
    template_key: str | None = None,
) -> Form | None:
    """
    Create and publish a registration form for an owned event.
    Returns None for sponsored/third-party events.
    """
    if not is_owned_event(event):
        return None

    if event.event_type_id and getattr(event, "event_type", None) is None:
        from apps.events.models.event import Event

        event = Event.objects.select_related("event_type").get(pk=event.pk)

    key = template_key or template_key_for_owned_event(event)
    return create_form_from_template(
        event.workspace,
        key,
        event=event,
        created_by=created_by,
        publish=True,
    )
