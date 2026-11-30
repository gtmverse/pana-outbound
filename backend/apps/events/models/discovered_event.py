import re
import uuid

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone


class DiscoveredEventStatus(models.TextChoices):
    SUGGESTED = "suggested", "Suggested"
    STALE = "stale", "Stale"
    CONVERTED = "converted", "Converted"
    DISMISSED = "dismissed", "Dismissed"


class DiscoveredEvent(models.Model):
    """AI-suggested external B2B event, cached per workspace."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="discovered_events",
    )
    dedupe_key = models.CharField(max_length=512, db_index=True)

    payload = models.JSONField(default=dict, blank=True)
    schema_version = models.PositiveSmallIntegerField(default=1)

    event_name = models.CharField(max_length=512, blank=True, default="", db_index=True)
    icp_fit_score = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(0), MaxValueValidator(100)],
    )
    region = models.CharField(max_length=64, blank=True, default="")
    category = models.CharField(max_length=255, blank=True, default="")
    event_type = models.CharField(max_length=128, blank=True, default="")
    city = models.CharField(max_length=128, blank=True, default="")
    country = models.CharField(max_length=128, blank=True, default="")
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)

    status = models.CharField(
        max_length=20,
        choices=DiscoveredEventStatus.choices,
        default=DiscoveredEventStatus.SUGGESTED,
        db_index=True,
    )
    staleness_count = models.PositiveSmallIntegerField(default=0)

    converted_event = models.ForeignKey(
        "events.Event",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="source_discovered_events",
    )
    converted_at = models.DateTimeField(null=True, blank=True)
    converted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    data_freshness_date = models.DateField(null=True, blank=True)
    fetched_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "discovered_events"
        ordering = ["-icp_fit_score", "start_date"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "dedupe_key"],
                name="unique_discovered_event_per_workspace",
            ),
        ]
        indexes = [
            models.Index(fields=["workspace", "start_date"], name="evdisc_ws_start_dt_idx"),
            models.Index(fields=["workspace", "status"], name="evdisc_ws_status_idx"),
            models.Index(fields=["workspace", "icp_fit_score"], name="evdisc_ws_score_idx"),
            models.Index(fields=["workspace", "region"], name="evdisc_ws_region_idx"),
        ]

    def __str__(self):
        name = self.event_name or (self.payload or {}).get("event_name") or str(self.id)
        return f"{name} ({self.workspace.name})"

    @staticmethod
    def make_dedupe_key(workspace_id, event_name: str, start_date) -> str:
        slug = re.sub(r"[^a-z0-9]+", "-", (event_name or "").lower()).strip("-")[:200]
        date_str = str(start_date) if start_date else "unknown"
        return f"{workspace_id}::{slug}::{date_str}"

    def mark_converted(self, event, user):
        self.status = DiscoveredEventStatus.CONVERTED
        self.converted_event = event
        self.converted_at = timezone.now()
        self.converted_by = user
        self.save(
            update_fields=[
                "status",
                "converted_event",
                "converted_at",
                "converted_by",
                "updated_at",
            ]
        )


class SavedDiscoveredEvent(models.Model):
    """User watchlist for a discovered event."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="saved_discovered_events",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="saved_discovered_events",
    )
    discovered_event = models.ForeignKey(
        DiscoveredEvent,
        on_delete=models.CASCADE,
        related_name="saves",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "saved_discovered_events"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "discovered_event"],
                name="unique_user_saved_discovered",
            ),
        ]


class SavedDirectoryEntry(models.Model):
    """User watchlist for a curated EventDirectoryEntry."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="saved_directory_entries",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="saved_directory_entries",
    )
    directory_entry = models.ForeignKey(
        "platform.EventDirectoryEntry",
        on_delete=models.CASCADE,
        related_name="saves",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "saved_directory_entries"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "directory_entry", "workspace"],
                name="unique_user_workspace_saved_directory",
            ),
        ]
