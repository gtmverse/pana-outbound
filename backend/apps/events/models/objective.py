import uuid

from django.conf import settings
from django.db import models


class EventObjective(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="event_objectives",
        null=True,
        blank=True,
    )
    slug = models.CharField(
        max_length=64,
        blank=True,
        null=True,
        help_text="Stable key for system objectives (e.g. demand_generation).",
    )
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    color = models.CharField(max_length=50, default="#3B82F6")
    icon = models.CharField(max_length=100, blank=True)
    is_system_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_event_objectives",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_objectives"
        ordering = ["sort_order", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["slug"],
                condition=models.Q(workspace__isnull=True, slug__isnull=False),
                name="unique_system_event_objective_slug",
            ),
            models.UniqueConstraint(
                fields=["workspace", "name"],
                condition=models.Q(workspace__isnull=False),
                name="unique_workspace_event_objective_name",
            ),
        ]

    def __str__(self):
        return self.name

    @property
    def goal_key(self) -> str:
        if self.slug:
            return self.slug
        return str(self.id)


class EventKeyResult(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    objective = models.ForeignKey(
        EventObjective,
        on_delete=models.CASCADE,
        related_name="key_results",
    )
    slug = models.CharField(
        max_length=64,
        blank=True,
        null=True,
        help_text="Stable key for system key results.",
    )
    name = models.CharField(max_length=255)
    is_system_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_key_results"
        ordering = ["sort_order", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["objective", "slug"],
                condition=models.Q(slug__isnull=False),
                name="unique_event_key_result_slug_per_objective",
            ),
        ]

    def __str__(self):
        return self.name

    @property
    def goal_key(self) -> str:
        if self.slug:
            return self.slug
        return str(self.id)
