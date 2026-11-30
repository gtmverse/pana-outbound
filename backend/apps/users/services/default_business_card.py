"""
Create a default business card for a user when they join a workspace (active template).
"""
from __future__ import annotations

import logging

from apps.users.models import BusinessCard, BusinessCardTemplate, User
from apps.workspaces.models import Workspace

logger = logging.getLogger(__name__)


def ensure_default_business_card_for_new_member(
    user: User, workspace: Workspace, render_image: bool = True
) -> BusinessCard | None:
    """
    If the workspace has no card for this user yet, create one from the active template
    (or the first template). Returns the card if created or existing, else None.
    `render_image=False` skips the PNG render (slow); it is regenerated on the next save.
    """
    if not user or not getattr(user, "email", None):
        return None

    existing = BusinessCard.objects.filter(user=user, workspace=workspace).first()
    if existing:
        return existing

    from apps.billing.entitlements import check_digital_cards

    if not check_digital_cards(workspace, delta=1).allowed:
        logger.info(
            "ensure_default_business_card_for_new_member: skip create, "
            "digital_cards quota reached for workspace %s",
            workspace.id,
        )
        return None

    template = (
        BusinessCardTemplate.objects.filter(workspace=workspace, is_active=True)
        .order_by("-created_at")
        .first()
    )
    if not template:
        template = (
            BusinessCardTemplate.objects.filter(workspace=workspace)
            .order_by("-created_at")
            .first()
        )
    if not template:
        logger.info(
            "ensure_default_business_card_for_new_member: no template for workspace %s",
            workspace.id,
        )
        return None

    full_name = (getattr(user, "name", None) or "").strip()
    if not full_name:
        local = (user.email or "").split("@")[0].replace(".", " ").replace("_", " ")
        full_name = local.title() if local.strip() else "Member"

    card = BusinessCard.objects.create(
        user=user,
        workspace=workspace,
        template=template,
        full_name=full_name,
        work_email=user.email,
        company_name=workspace.name,
        layout_id=template.layout_id,
        colors=template.colors or {},
        social_links=[],
        template_config_version=template.config_version,
    )

    from apps.users.services.apply_workspace_template import (
        merge_template_common_links_into_card,
    )

    merge_template_common_links_into_card(card, template)
    card.save(update_fields=["social_links", "updated_at"])

    if not render_image:
        return card

    from apps.users.services.apply_workspace_template import (
        regenerate_business_card_image,
    )

    try:
        regenerate_business_card_image(card, workspace, str(workspace.id))
    except Exception as e:
        logger.warning("ensure_default_business_card_for_new_member image: %s", e)

    return card


def ensure_team_member_business_card(user: User, workspace: Workspace) -> BusinessCard | None:
    """
    Every member of a team (Pana Outbound) workspace has a business card from the workspace's
    default template: created when they sign up or join, and on first visit for older accounts.
    """
    if getattr(workspace, "plan_segment", "") != "team":
        return None
    try:
        from apps.users.services.default_business_card_template import (
            ensure_workspace_default_business_card_template,
        )

        ensure_workspace_default_business_card_template(workspace)
        return ensure_default_business_card_for_new_member(user, workspace, render_image=False)
    except Exception as exc:
        logger.warning("ensure_team_member_business_card %s/%s: %s", workspace.id, getattr(user, "id", None), exc)
        return None
