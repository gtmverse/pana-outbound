"""Workspace catalog of activation / touchpoint types (defaults + custom)."""

import uuid

from django.db import models


class TouchpointType(models.Model):
    """
    Taxonomy for event activations (Booth, Demo Room, …).

    Seeded platform defaults use is_default=True; workspaces may add custom types.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="touchpoint_types",
    )
    name = models.CharField(max_length=100)
    slug = models.SlugField(max_length=100, blank=True)
    description = models.TextField(blank=True)
    color = models.CharField(max_length=7, default="#6B7280")
    sort_order = models.PositiveSmallIntegerField(default=100)
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(
        default=False,
        help_text="True when seeded as a platform default",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "touchpoint_types"
        ordering = ["sort_order", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "name"],
                name="unique_touchpoint_type_per_workspace",
            ),
        ]
        indexes = [
            models.Index(fields=["workspace", "is_active"]),
        ]

    def __str__(self):
        return f"{self.name} ({self.workspace_id})"
