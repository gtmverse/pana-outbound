"""
Seed a default business card template when a workspace is first created.
"""
from __future__ import annotations

import logging

from django.db import transaction

from apps.users.models import BusinessCardTemplate
from apps.workspaces.models import Workspace

logger = logging.getLogger(__name__)

DEFAULT_TEMPLATE_NAME = "Default Template"
DEFAULT_LAYOUT_ID = "template-13"

DEFAULT_ENABLED_FIELDS = [
    "full_name",
    "designation",
    "company_name",
    "location",
    "bio",
    "phone_number",
    "work_email",
    "website",
    "address",
    "social_links",
]

DEFAULT_REQUIRED_FIELDS = ["full_name", "work_email"]

DEFAULT_TEMPLATE_COLORS = {
    "background": "#FFFFFF",
    "primary": "#1e3a8a",
    "secondary": "#0f172a",
    "tertiary": "#dbeafe",
}

DEFAULT_TEMPLATE_LEAD_CAPTURE = {
    "enabled": False,
    "form_first": False,
    "header": {"title": ""},
    "cta_label": "Connect",
    "disclaimer": "",
    "follow_up_email_enabled": True,
    "fields": [
        {
            "id": "name",
            "type": "text",
            "label": "Full name",
            "required": True,
            "maps_to": "display_name",
        },
        {
            "id": "email",
            "type": "email",
            "label": "Work email",
            "required": True,
            "maps_to": "email",
        },
    ],
}


def _workspace_logo_url(workspace: Workspace) -> str | None:
    metadata = getattr(workspace, "metadata", None) or {}
    if not isinstance(metadata, dict):
        return None
    logo = (metadata.get("logo") or "").strip()
    return logo or None


def ensure_workspace_default_business_card_template(
    workspace: Workspace,
) -> tuple[BusinessCardTemplate | None, bool]:
    """
    Create the active default business card template for a new workspace.

    Idempotent — skips if the workspace already has templates.
    Also ensures the workspace owner gets a card from that template.
    """
    if BusinessCardTemplate.objects.filter(workspace=workspace).exists():
        return None, False

    colors = dict(DEFAULT_TEMPLATE_COLORS)
    sample_company_logo_url = _workspace_logo_url(workspace)

    template = BusinessCardTemplate.objects.create(
        workspace=workspace,
        name=DEFAULT_TEMPLATE_NAME,
        layout_id=DEFAULT_LAYOUT_ID,
        colors=colors,
        enabled_fields=list(DEFAULT_ENABLED_FIELDS),
        required_fields=list(DEFAULT_REQUIRED_FIELDS),
        is_active=True,
        content_alignment="left",
        lead_capture_config=dict(DEFAULT_TEMPLATE_LEAD_CAPTURE),
        sample_company_logo_url=sample_company_logo_url,
    )

    owner = getattr(workspace, "owner", None)
    if owner is not None:
        from apps.users.services.default_business_card import (
            ensure_default_business_card_for_new_member,
        )

        try:
            # A failed card query must not abort the signup transaction.
            with transaction.atomic():
                ensure_default_business_card_for_new_member(owner, workspace)
        except Exception as exc:
            logger.warning(
                "ensure_workspace_default_business_card_template owner card: %s",
                exc,
            )

    return template, True
