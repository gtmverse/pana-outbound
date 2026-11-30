"""
Apply a workspace BusinessCardTemplate to members (Popl-style bulk assign).
"""
from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from apps.teams.models import Team, TeamMembership
from apps.users.models import BusinessCard, BusinessCardTemplate, User
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)


def merge_template_common_links_into_card(
    card: BusinessCard, template: BusinessCardTemplate
) -> None:
    """Append template common_social_links to card.social_links (dedupe by url)."""
    common = getattr(template, "common_social_links", None) or []
    if not common:
        return
    existing = list(card.social_links or [])
    seen = {
        str(x.get("url", "")).strip().lower()
        for x in existing
        if isinstance(x, dict) and x.get("url")
    }
    for link in common:
        if not isinstance(link, dict) or not link.get("url"):
            continue
        key = str(link["url"]).strip().lower()
        if key and key not in seen:
            existing.append(
                {"type": link.get("type", "website"), "url": link["url"]}
            )
            seen.add(key)
    card.social_links = existing


def regenerate_business_card_image(
    business_card: BusinessCard,
    workspace: Workspace,
    workspace_id: str,
) -> None:
    """Regenerate PNG from template + card fields (matches batch_workspace_cards_view)."""
    from apps.users.api.business_card import resolve_business_card_avatar_url
    from .business_card_image_service import business_card_image_service

    old_image_url = business_card.image_url
    try:
        render_data = {
            "full_name": business_card.full_name,
            "card_title": business_card.card_title or "",
            "designation": business_card.designation,
            "company_name": business_card.company_name,
            "location": business_card.location or "",
            "bio": business_card.bio or "",
            "work_email": business_card.work_email,
            "phone_number": business_card.phone_number,
            "phone_country_code": business_card.phone_country_code or "",
            "website": business_card.website or "",
            "address": business_card.address or "",
            "social_links": business_card.social_links or [],
            "avatar_url": resolve_business_card_avatar_url(business_card),
            "company_logo": business_card.company_logo
            or (workspace.logo.preview_url if workspace.logo else None),
            "content_alignment": "center",
        }
        layout_id = business_card.layout_id or "template-13"
        colors = business_card.colors
        banner_url = None
        tpl_row = BusinessCardTemplate.objects.filter(
            pk=business_card.template_id,
        ).only(
            "banner_image_url",
            "layout_id",
            "colors",
            "content_alignment",
        ).first()
        if tpl_row:
            banner_url = tpl_row.banner_image_url
            layout_id = tpl_row.layout_id or layout_id
            if not colors and tpl_row.colors:
                colors = tpl_row.colors
            render_data["content_alignment"] = tpl_row.content_alignment or "center"

        image_url = business_card_image_service.generate_image_from_template(
            card_data=render_data,
            card_id=str(business_card.id),
            layout_id=layout_id,
            colors=colors,
            banner_image_url=banner_url,
            app_domain=None,
            workspace_id=str(workspace_id),
        )
        if old_image_url:
            business_card_image_service.delete_image(old_image_url)
        business_card.image_url = image_url
        business_card.save(update_fields=["image_url"])
    except Exception as e:
        logger.warning("regenerate_business_card_image failed: %s", e)


def _card_defaults_for_new_user(
    user: User, workspace: Workspace
) -> dict[str, Any]:
    full_name = (getattr(user, "name", None) or "").strip()
    if not full_name:
        local = (user.email or "").split("@")[0].replace(".", " ").replace("_", " ")
        full_name = local.title() if local.strip() else "Member"
    designation = ""
    membership = WorkspaceMembership.objects.filter(
        user=user, workspace=workspace, is_active=True
    ).first()
    if membership:
        designation = membership.role.replace("_", " ").title()
    return {
        "full_name": full_name,
        "work_email": user.email or "",
        "designation": designation,
        "company_name": workspace.name,
        "social_links": [],
    }


def apply_template_to_user(
    *,
    workspace: Workspace,
    template: BusinessCardTemplate,
    user: User,
    create_missing: bool,
) -> tuple[str, BusinessCard | None]:
    """
    Returns ("created"|"updated"|"skipped", card or None).
    """
    card = BusinessCard.objects.filter(user=user, workspace=workspace).first()
    if not card:
        if not create_missing:
            return "skipped", None
        from apps.billing.entitlements import check_digital_cards

        if not check_digital_cards(workspace, delta=1).allowed:
            return "skipped", None
        defaults = _card_defaults_for_new_user(user, workspace)
        card = BusinessCard.objects.create(
            user=user,
            workspace=workspace,
            template=template,
            layout_id=template.layout_id,
            colors=template.colors or {},
            template_config_version=template.config_version,
            **defaults,
        )
        merge_template_common_links_into_card(card, template)
        card.save(update_fields=["social_links", "updated_at"])
        regenerate_business_card_image(card, workspace, str(workspace.id))
        return "created", card

    card.template = template
    card.layout_id = template.layout_id
    card.colors = template.colors or {}
    card.template_config_version = template.config_version
    merge_template_common_links_into_card(card, template)
    card.save(
        update_fields=[
            "template",
            "layout_id",
            "colors",
            "template_config_version",
            "social_links",
            "updated_at",
        ]
    )
    regenerate_business_card_image(card, workspace, str(workspace.id))
    return "updated", card


def resolve_target_user_ids(
    *,
    workspace_id: UUID,
    scope: str,
    user_ids: list[str] | None,
    team_id: str | None,
) -> tuple[list[UUID], str | None]:
    """
    Returns (ordered unique user UUIDs, error message or None).
    """
    ws = str(workspace_id)

    if scope == "users":
        if not user_ids:
            return [], "user_ids is required for scope=users"
        raw = [UUID(str(u)) for u in user_ids]
        # Must be active workspace members with a real user account
        valid = set(
            WorkspaceMembership.objects.filter(
                workspace_id=workspace_id,
                is_active=True,
                user_id__in=raw,
            )
            .exclude(user_id__isnull=True)
            .values_list("user_id", flat=True)
        )
        out = [u for u in raw if u in valid]
        if len(out) != len(raw):
            return [], "One or more users are not active members of this workspace"
        return out, None

    if scope == "team":
        if not team_id:
            return [], "team_id is required for scope=team"
        try:
            tid = UUID(str(team_id))
        except ValueError:
            return [], "Invalid team_id"
        try:
            team = Team.objects.get(team_id=tid, workspace_id=workspace_id)
        except Team.DoesNotExist:
            return [], "Team not found in this workspace"
        users = list(
            TeamMembership.objects.filter(
                team=team,
                is_active=True,
            ).values_list("user_id", flat=True)
        )
        return users, None

    if scope == "workspace":
        users = list(
            WorkspaceMembership.objects.filter(
                workspace_id=workspace_id,
                is_active=True,
            )
            .exclude(user_id__isnull=True)
            .values_list("user_id", flat=True)
        )
        return users, None

    return [], "scope must be one of: users, team, workspace"
