from django.db import models
from apps.workspaces.models import Workspace


class CalendlyEventType(models.Model):
    """
    Cached Calendly event type. scheduling_url is the source of truth for QR.
    Only "Sync Calendly" updates these rows; between syncs the same event type
    always yields the same scheduling_url and thus the same QR.
    """
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="calendly_event_types",
    )
    calendly_event_type_uri = models.CharField(max_length=500)
    name = models.CharField(max_length=255, blank=True)
    slug = models.CharField(max_length=255, blank=True)
    scheduling_url = models.URLField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "calendly_event_types"
        ordering = ["name"]
        unique_together = [["workspace", "calendly_event_type_uri"]]

    def __str__(self):
        return f"{self.name or self.calendly_event_type_uri} ({self.workspace})"
