# event-management/backend/apps/types/models/type.py
import uuid
from django.db import models
from django.conf import settings
from apps.workspaces.models import Workspace
from django.db.models import Q, UniqueConstraint

class EventType(models.Model):
    """Event Type model - can be linked to a category."""

    type_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, null=True)
    workspace = models.ForeignKey(
        Workspace, on_delete=models.CASCADE, related_name="event_types", null=True, blank=True,
    )
    subtypes = models.ManyToManyField(
        "EventSubType", blank=True, related_name="event_types"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_event_types",
    )
    metadata = models.JSONField(default=dict, blank=True)  # For custom fields
    is_system_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_types"
        ordering = ["-created_at"]
        unique_together = [["name", "workspace"]]  # Unique name per workspace

        constraints = [
            UniqueConstraint(
                fields=["name"],
                condition=Q(workspace__isnull=True),
                name="unique_default_event_type"
            )
        ]

    def __str__(self):
        return f"{self.name} ({self.workspace.name})" if self.workspace else self.name
