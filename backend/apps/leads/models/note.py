import uuid

from django.conf import settings
from django.db import models


class LeadNote(models.Model):
    """Chat-style internal notes on a lead."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.CASCADE,
        related_name="lead_notes",
    )
    body = models.TextField(blank=True, default="")
    mentioned_user_ids = models.JSONField(
        default=list,
        blank=True,
        help_text="Workspace member user UUIDs mentioned in this note.",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="lead_notes_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "lead_notes"
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["lead", "created_at"]),
        ]

    def __str__(self):
        return f"Note on {self.lead_id}"
