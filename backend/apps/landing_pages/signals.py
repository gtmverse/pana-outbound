from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.workspaces.models import Workspace


@receiver(post_save, sender=Workspace)
def seed_workspace_builtin_landing_pages(sender, instance, created, **kwargs):
    """Copy built-in landing templates into Settings when a workspace is created."""
    if not created:
        return
    try:
        from apps.landing_pages.services import ensure_workspace_default_landing_page

        ensure_workspace_default_landing_page(instance)
    except Exception as exc:
        print(f"[ERROR] Could not seed landing page templates: {exc}")
