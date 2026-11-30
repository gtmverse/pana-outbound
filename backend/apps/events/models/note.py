import uuid

from django.conf import settings
from django.db import models


class EventNote(models.Model):
    """Chat-style internal notes on a workspace event."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="event_notes",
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
        related_name="event_notes_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_notes"
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["event", "created_at"]),
        ]

    def __str__(self):
        return f"Note on {self.event_id}"
