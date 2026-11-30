from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.workspaces.models import Workspace
from apps.workspaces.services.slug import assign_workspace_slug


@receiver(post_save, sender=Workspace)
def ensure_workspace_slug_on_create(sender, instance, created, **kwargs):
    if not instance.slug:
        assign_workspace_slug(instance)
