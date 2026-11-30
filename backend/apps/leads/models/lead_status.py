import uuid

from django.conf import settings
from django.db import models
from django.utils.text import slugify

from apps.workspaces.models import Workspace


class LeadStatus(models.Model):
    """Workspace-configurable lead pipeline status (stored slug on Lead.status)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="lead_statuses",
    )
    name = models.CharField(max_length=100)
    slug = models.SlugField(max_length=50)
    color = models.CharField(max_length=50, default="#3B82F6")
    order = models.IntegerField(default=0)
    is_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_system = models.BooleanField(
        default=False,
        help_text="Seeded defaults; cannot be deleted",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_lead_statuses",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "lead_statuses"
        ordering = ["order", "name"]
        unique_together = [["workspace", "slug"]]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace"],
                condition=models.Q(is_default=True),
                name="unique_default_lead_status_per_workspace",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.slug})"

    @staticmethod
    def slug_from_name(name: str) -> str:
        base = slugify(name or "")[:50]
        return base or "status"
