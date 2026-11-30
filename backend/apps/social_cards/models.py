import uuid

from django.conf import settings
from django.db import models


class EventSocialCard(models.Model):
    STATUS_CHOICES = [
        ("draft", "Draft"),
        ("generating_images", "Generating images"),
        ("ready", "Ready"),
        ("error", "Error"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="social_cards",
    )
    composition = models.JSONField(default=dict, blank=True)
    status = models.CharField(
        max_length=24,
        choices=STATUS_CHOICES,
        default="ready",
    )
    error_message = models.TextField(blank=True)
    template_id = models.CharField(max_length=64, blank=True, default="")
    variant = models.CharField(max_length=16, default="dark")
    content = models.JSONField(default=dict, blank=True)
    branding = models.JSONField(default=dict, blank=True)
    export_size = models.CharField(max_length=32, default="1080x1080")
    prompt = models.TextField(blank=True)
    ai_provider = models.CharField(max_length=32, blank=True)
    ai_chat_history = models.JSONField(default=list, blank=True)
    preview_image_url = models.URLField(max_length=1000, blank=True, null=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="social_cards_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_social_cards"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.template_id} ({self.event_id})"
