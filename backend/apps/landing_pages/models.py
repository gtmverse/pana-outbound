import uuid

from django.conf import settings
from django.db import models


class LandingPageStatus(models.TextChoices):
    DRAFT = "draft", "Draft"
    PUBLISHED = "published", "Published"


class LandingPage(models.Model):
    """Workspace landing template, or a named per-event copy of a template."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="landing_pages",
    )
    event = models.OneToOneField(
        "events.Event",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="owned_landing_page",
        help_text="When set, this row is that event's named landing page, not a reusable template.",
    )
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")
    is_default = models.BooleanField(
        default=False,
        help_text="New events copy this template's schema into their landing_document when created.",
    )
    status = models.CharField(
        max_length=20,
        choices=LandingPageStatus.choices,
        default=LandingPageStatus.DRAFT,
    )
    # Page document: version, sections[], branding{}, theme fields — see services.default_landing_schema()
    schema = models.JSONField(default=dict, blank=True)

    # AI editor chat — [{ id, role, content, created_at }]
    ai_chat_history = models.JSONField(default=list, blank=True)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_landing_pages",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "landing_pages"
        ordering = ["-updated_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace"],
                condition=models.Q(is_default=True),
                name="unique_default_landing_page_per_workspace",
            ),
        ]

    def __str__(self):
        return self.name
