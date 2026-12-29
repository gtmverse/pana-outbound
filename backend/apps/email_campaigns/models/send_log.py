import uuid

from django.db import models

from apps.workspaces.models import Workspace

from .campaign import EmailCampaign
from .mailbox_connection import MailboxConnection
from .sequence import SequenceEnrollment, SequenceStep


class SendLogStatus(models.TextChoices):
    QUEUED = 'queued', 'Queued'
    SENT = 'sent', 'Sent'
    FAILED = 'failed', 'Failed'
    SKIPPED = 'skipped', 'Skipped'


class SendLogSource(models.TextChoices):
    CAMPAIGN = 'campaign', 'Campaign'
    SEQUENCE = 'sequence', 'Sequence'
    LEAD_TRIGGER = 'lead_trigger', 'Lead trigger'
    EVENT_TRIGGER = 'event_trigger', 'Event trigger'
    FORM_AUTO_REPLY = 'form_auto_reply', 'Form auto-reply'
    CONNECTION_FOLLOW_UP = 'connection_follow_up', 'Connection follow-up'
    MAILBOX_TEST = 'mailbox_test', 'Mailbox test'
    MANUAL_REPLY = 'manual_reply', 'Manual reply'
    OTHER = 'other', 'Other'


class EmailSendLog(models.Model):
    """Audit trail for campaign, sequence, and customer mailbox email sends."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='email_send_logs',
    )
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='email_send_logs',
    )
    recipient_email = models.EmailField()
    campaign = models.ForeignKey(
        EmailCampaign,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='send_logs',
    )
    sequence_enrollment = models.ForeignKey(
        SequenceEnrollment,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='send_logs',
    )
    sequence_step = models.ForeignKey(
        SequenceStep,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='send_logs',
    )
    mailbox_connection = models.ForeignKey(
        MailboxConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='send_logs',
    )
    source = models.CharField(
        max_length=32,
        choices=SendLogSource.choices,
        blank=True,
        default='',
    )
    provider_message_id = models.CharField(max_length=255, blank=True, default='')
    provider_thread_id = models.CharField(max_length=255, blank=True, default='')
    mime_message_id = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(
        max_length=32,
        choices=SendLogStatus.choices,
        default=SendLogStatus.QUEUED,
    )
    error_message = models.TextField(blank=True, default='')
    tracking_token = models.CharField(max_length=64, blank=True, default='', db_index=True)
    opened_at = models.DateTimeField(null=True, blank=True)
    clicked_at = models.DateTimeField(null=True, blank=True)
    unsubscribed_at = models.DateTimeField(null=True, blank=True)
    replied_at = models.DateTimeField(null=True, blank=True)
    bounced_at = models.DateTimeField(null=True, blank=True)
    bounce_type = models.CharField(
        max_length=16,
        blank=True,
        default='',
        help_text='hard | soft when bounced_at is set',
    )
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'email_send_logs'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['workspace', 'status'], name='email_send_log_ws_st_idx'),
            models.Index(fields=['campaign', 'lead'], name='email_send_log_camp_lead_idx'),
            models.Index(
                fields=['sequence_enrollment', 'sequence_step'],
                name='email_send_log_enr_step_idx',
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['campaign', 'lead'],
                condition=models.Q(campaign__isnull=False),
                name='unique_campaign_lead_send',
            ),
            models.UniqueConstraint(
                fields=['sequence_enrollment', 'sequence_step'],
                condition=models.Q(sequence_enrollment__isnull=False),
                name='unique_enrollment_step_send',
            ),
        ]

    def __str__(self):
        return f'{self.recipient_email} — {self.status}'
