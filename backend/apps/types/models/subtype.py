# event-management/backend/apps/types/models/subtype.py
import uuid
from django.db import models
from django.conf import settings
from apps.workspaces.models import Workspace
from django.db.models import Q, UniqueConstraint


class EventSubType(models.Model):

    subtype_id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False
    )

    name = models.CharField(max_length=255)

    description = models.TextField(
        blank=True,
        null=True
    )

    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='event_subtypes',
        null=True,
        blank=True,
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_event_subtypes'
    )

    metadata = models.JSONField(
        default=dict,
        blank=True
    )

    is_system_default = models.BooleanField(default=False)

    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'event_subtypes'
        ordering = ['name']
        unique_together = [['workspace', 'name']]

        constraints = [
            UniqueConstraint(
                fields=["name"],
                condition=Q(workspace__isnull=True),
                name="unique_default_event_subtype"
            )
    ]

    def __str__(self):
        return self.name