from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.workspaces.models import Workspace


@receiver(post_save, sender=Workspace)
def seed_default_touchpoint_types(sender, instance, created, **kwargs):
    if not created:
        return
    from apps.events.services.default_touchpoint_types import (
        ensure_default_touchpoint_types,
    )

    ensure_default_touchpoint_types(instance)
