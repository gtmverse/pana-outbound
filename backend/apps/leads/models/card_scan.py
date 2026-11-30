"""Bulk business-card / badge scan jobs (OCR → lead create/recapture + asset)."""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class LeadCardScanBatch(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        PARTIAL = "partial", "Partial"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="lead_card_scan_batches",
    )
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="lead_card_scan_batches",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    enrich = models.BooleanField(
        default=False,
        help_text="When true, run Apollo enrichment after each successful lead create/recapture.",
    )
    stats = models.JSONField(default=dict, blank=True)
    error_message = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="lead_card_scan_batches",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "lead_card_scan_batches"
        ordering = ["-created_at"]

    def __str__(self):
        return f"LeadCardScanBatch {self.id} ({self.status})"


class LeadCardScanItem(models.Model):
    class Status(models.TextChoices):
        AWAITING_UPLOAD = "awaiting_upload", "Awaiting Upload"
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped"

    class Outcome(models.TextChoices):
        CREATED = "created", "Created"
        RECAPTURED = "recaptured", "Recaptured"
        SKIPPED = "skipped", "Skipped"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    batch = models.ForeignKey(
        LeadCardScanBatch,
        on_delete=models.CASCADE,
        related_name="items",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    outcome = models.CharField(
        max_length=20,
        choices=Outcome.choices,
        blank=True,
        default="",
    )
    original_filename = models.CharField(max_length=255, blank=True, default="")
    content_type = models.CharField(max_length=100, blank=True, default="")
    file_size = models.PositiveIntegerField(null=True, blank=True)
    s3_key = models.CharField(max_length=1000, blank=True, default="")
    # Optional capture annotations from the client (presign files[]).
    notes = models.TextField(blank=True, default="")
    event_interest_level = models.CharField(
        max_length=10,
        choices=[
            ("cold", "Cold"),
            ("warm", "Warm"),
            ("hot", "Hot"),
        ],
        blank=True,
        null=True,
    )
    # Extra qualification / follow-up fields from mobile (same keys as lead create).
    capture_fields = models.JSONField(default=dict, blank=True)
    extracted = models.JSONField(default=dict, blank=True)
    confidence = models.FloatField(null=True, blank=True)
    ocr_method = models.CharField(max_length=32, blank=True, default="")
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="card_scan_items",
    )
    attachment = models.ForeignKey(
        "attachments.Attachment",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="card_scan_items",
    )
    error_message = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "lead_card_scan_items"
        ordering = ["created_at"]

    def __str__(self):
        return f"LeadCardScanItem {self.id} ({self.status})"
