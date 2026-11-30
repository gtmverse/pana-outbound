import uuid
from django.db import models


class LinkedInWebhookEvent(models.Model):
    """Store incoming Unipile webhooks for exact-once idempotent processing."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event_id = models.CharField(max_length=255, unique=True, db_index=True)
    event_type = models.CharField(max_length=128, db_index=True)
    account_id = models.CharField(max_length=255, blank=True, default='', db_index=True)
    payload = models.JSONField(default=dict, blank=True)

    is_processed = models.BooleanField(default=False, db_index=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    error_message = models.TextField(blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'linkedin_webhook_events'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['account_id', 'event_type'], name='li_wh_evt_acc_type_idx'),
            models.Index(fields=['is_processed', 'created_at'], name='li_wh_evt_proc_idx'),
        ]

    def __str__(self):
        return f'Webhook Event {self.event_id} ({self.event_type}) — Processed: {self.is_processed}'
