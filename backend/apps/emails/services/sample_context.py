"""Sample variable context for template test sends."""

from __future__ import annotations

from typing import Any, Dict, Optional, Tuple

from django.conf import settings

from apps.emails.models import EmailTemplate

def build_email_template_test_context(
    template: EmailTemplate,
    workspace,
    user,
    to_email: str,
) -> Tuple[Dict[str, Any], Optional[str]]:
    """
    Build sample substitution context for a test send.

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
        "lead_name": "Sample Lead",
        "lead_first_name": "Sample",
        "lead_last_name": "Lead",
        "lead_email": to_email,
        "lead_company": "Sample Company",
        "lead_title": "Head of Sales",
        "account_name": "Sample Company",
        "personalized_line": "Saw your team is hiring SDRs — congrats on the growth.",
        "lead_phone": "+1 555 0100",
        "lead_source": "Website",
        "assigned_to": display_name,
        "assigned_to_name": display_name,
        "team_member_name": display_name,
        "lead_status": "New",
        "lead_url": f"{app_domain}/w/{workspace.id}/leads/sample",
    }
    return context, trigger_type
