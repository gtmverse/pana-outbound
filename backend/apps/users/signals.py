from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.workspaces.models import Workspace, WorkspaceMembership


@receiver(post_save, sender=Workspace)
def seed_workspace_default_business_card_template(sender, instance, created, **kwargs):
    """Create a default business card template when a workspace is first created."""
    if not created:
        return
    try:
        from apps.users.services.default_business_card_template import (
            ensure_workspace_default_business_card_template,
        )

        ensure_workspace_default_business_card_template(instance)
    except Exception as exc:
        print(f"[ERROR] Could not seed default business card template: {exc}")


@receiver(post_save, sender=WorkspaceMembership)
def create_team_member_business_card(sender, instance, created, **kwargs):
    """A new active member of a team workspace (including its creator) gets their card."""
    if not created or not instance.user_id or not instance.is_active:
        return

    def create():
        from apps.users.services.default_business_card import ensure_team_member_business_card

        ensure_team_member_business_card(instance.user, instance.workspace)

    transaction.on_commit(create)
