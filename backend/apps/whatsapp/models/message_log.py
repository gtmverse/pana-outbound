import uuid
from django.db import models

class WhatsAppMessageLog(models.Model):
    class MessageStatus(models.TextChoices):
        QUEUED = 'queued', 'Queued'
        # Claimed by one sender and handed to Meta. The row exists before the
        # call and only becomes SENT after it returns, so without this a second
        # runner arriving in that gap saw QUEUED and sent the message again —
        # two messages to the recipient, one row in the log, and analytics
        # reporting the one.
        SENDING = 'sending', 'Sending'
        SENT = 'sent', 'Sent'
        DELIVERED = 'delivered', 'Delivered'
        READ = 'read', 'Read'
        FAILED = 'failed', 'Failed'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        'events.Event',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='whatsapp_message_logs',
        db_index=True,
    )
    # Null for sends that do not belong to a campaign — the standalone
    # reminder/thank-you tasks driven off the event's own toggles.
    campaign = models.ForeignKey(
        'whatsapp.WhatsAppCampaign',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='message_logs',
        db_index=True,
    )
    recipient_phone = models.CharField(max_length=50)
    template_name = models.CharField(max_length=255)
    status = models.CharField(
        max_length=20,
        choices=MessageStatus.choices,
        default=MessageStatus.QUEUED,
        db_index=True
    )
    message_id = models.CharField(max_length=255, blank=True, null=True, db_index=True)
    error_message = models.TextField(blank=True, null=True)
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            # De-duplication is per campaign, not per event. Scoping it to the
            # event meant a second campaign on the same event silently sent
            # nothing, because the first campaign's log already existed.
            models.UniqueConstraint(
                fields=['campaign', 'recipient_phone', 'template_name'],
                condition=models.Q(campaign__isnull=False),
                name='unique_wa_message_log_per_campaign',
            ),
            # Campaign-less sends still need the old event-wide guard.
            models.UniqueConstraint(
                fields=['event', 'recipient_phone', 'template_name'],
                condition=models.Q(campaign__isnull=True),
                name='unique_wa_message_log_no_campaign',
            ),
        ]

    def __str__(self):
        return f"{self.template_name} to {self.recipient_phone} ({self.status})"
