"""Inbound integration webhook dedupe ledger."""

from django.db import models


class IntegrationWebhookEvent(models.Model):
    """
    Stores processed inbound webhook dedupe keys so retries are no-ops.
    Pattern mirrors billing.StripeWebhookEvent.
    """

    dedupe_key = models.CharField(primary_key=True, max_length=255)
    provider_key = models.CharField(max_length=64, db_index=True)
    workspace_id = models.UUIDField(null=True, blank=True, db_index=True)
    event_type = models.CharField(max_length=128, blank=True, default='')
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'integration_webhook_events'
        ordering = ['-received_at']

    def __str__(self):
        return f'{self.provider_key}:{self.dedupe_key}'
