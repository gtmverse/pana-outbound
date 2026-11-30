import uuid

from django.db import models


class WhatsAppWebhookEvent(models.Model):
    """One row per webhook payload Meta has already delivered.

    Meta redelivers a batch whenever it does not get a prompt 200 — a slow
    worker, a deploy, a timeout — and there was nothing here to notice. Status
    updates survive being replayed, but the RSVP branch does not: it fires a
    signal that advances a campaign, so a redelivered accept could advance the
    same person twice.

    Billing already has exactly this table for Chargebee
    (`ChargebeeWebhookEvent`); WhatsApp was the one webhook without it.

    Keyed on a hash of the payload rather than an id, because Meta's status
    callbacks carry no envelope id of their own — the message id inside is not
    unique per delivery either, since 'sent', 'delivered' and 'read' all arrive
    under the same one.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payload_hash = models.CharField(
        max_length=64,
        unique=True,
        db_index=True,
        help_text='SHA-256 of the raw payload, hex encoded.',
    )
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'whatsapp_webhook_events'
        ordering = ['-received_at']

    def __str__(self):
        return f'{self.payload_hash[:12]}… at {self.received_at}'
