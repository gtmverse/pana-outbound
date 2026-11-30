import uuid
from django.db import models
from django.conf import settings
from apps.workspaces.models import Workspace
from django.db.models import Q, UniqueConstraint


class Category(models.Model):
    """Category model for organizing events and items."""

    category_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, null=True)
    color = models.CharField(max_length=50, default="#3B82F6")  # Default blue
    icon = models.CharField(max_length=100, blank=True, null=True)  # Optional icon name
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="categories",
        null=True,  # 🔥 ADD
        blank=True, # 🔥 ADD
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_categories",
    )
    is_system_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    objective = models.ForeignKey(
        "events.EventObjective",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="categories",
        help_text="Linked event objective for goals and mobile category sync.",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "categories"
        ordering = ["-created_at"]
        unique_together = [["name", "workspace"]]  # Unique name per workspace

        constraints = [
            UniqueConstraint(
                fields=["name"],
                condition=Q(workspace__isnull=True),
                name="unique_default_category"
            )
    ]

    def __str__(self):
        return f"{self.name} ({self.workspace.name})" if self.workspace else self.name
