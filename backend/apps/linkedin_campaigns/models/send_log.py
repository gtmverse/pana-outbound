import uuid

from django.db import models

from apps.workspaces.models import Workspace
from .connection import LinkedInConnection
from .sequence import LinkedInSequenceEnrollment, LinkedInSequenceStep


class LinkedInSendLogStatus(models.TextChoices):
    QUEUED = 'queued', 'Queued'
    SENT = 'sent', 'Sent'
    FAILED = 'failed', 'Failed'
    SKIPPED = 'skipped', 'Skipped'


class LinkedInSendLogSource(models.TextChoices):
    SEQUENCE = 'sequence', 'Sequence'
    LEAD_TRIGGER = 'lead_trigger', 'Lead trigger'
    CONNECTION_FOLLOW_UP = 'connection_follow_up', 'Connection follow-up'
    OTHER = 'other', 'Other'


class LinkedInSendLog(models.Model):
    """Audit trail for sequence LinkedIn message sends."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_send_logs',
    )
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='linkedin_send_logs',
    )
    recipient_linkedin_url = models.URLField(max_length=500)
    sequence_enrollment = models.ForeignKey(
        LinkedInSequenceEnrollment,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='send_logs',
    )
    sequence_step = models.ForeignKey(
        LinkedInSequenceStep,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='send_logs',
    )
    sender_connection = models.ForeignKey(
        LinkedInConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='send_logs',
    )
    source = models.CharField(
        max_length=32,
        choices=LinkedInSendLogSource.choices,
        blank=True,
        default='',
    )
    unipile_message_id = models.CharField(max_length=255, blank=True, default='')
    unipile_chat_id = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(
        max_length=32,
        choices=LinkedInSendLogStatus.choices,
        default=LinkedInSendLogStatus.QUEUED,
    )
    error_message = models.TextField(blank=True, default='')
    replied_at = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'linkedin_send_logs'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['workspace', 'status'], name='li_send_log_ws_st_idx'),
            models.Index(
                fields=['sequence_enrollment', 'sequence_step'],
                name='li_send_log_enr_step_idx',
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['sequence_enrollment', 'sequence_step'],
                condition=models.Q(sequence_enrollment__isnull=False),
                name='unique_li_enrollment_step_send',
            ),
        ]

    def __str__(self):
        return f'{self.recipient_linkedin_url} — {self.status}'
