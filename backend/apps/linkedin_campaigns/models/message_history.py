import uuid
from django.db import models
from django.utils import timezone

from apps.workspaces.models import Workspace
from .connection import LinkedInConnection
from .sequence import LinkedInSequence, LinkedInSequenceEnrollment, LinkedInSequenceStep


class LinkedInMessageDirection(models.TextChoices):
    OUTBOUND = 'outbound', 'Outbound (Sent)'
    INBOUND = 'inbound', 'Inbound (Received)'


class LinkedInMessageHistory(models.Model):
    """Exact text and timestamps of sent and received LinkedIn messages per sequence, lead & user connection."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_message_histories',
    )
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.CASCADE,
        related_name='linkedin_messages',
    )
    sequence = models.ForeignKey(
        LinkedInSequence,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='message_histories',
    )
    enrollment = models.ForeignKey(
        LinkedInSequenceEnrollment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='message_histories',
    )
    step = models.ForeignKey(
        LinkedInSequenceStep,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='message_histories',
    )
    sender_connection = models.ForeignKey(
        LinkedInConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='message_histories',
    )

    step_execution = models.ForeignKey(
        'LinkedInStepExecution',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='messages',
    )

    direction = models.CharField(
        max_length=16,
        choices=LinkedInMessageDirection.choices,
        default=LinkedInMessageDirection.OUTBOUND,
    )
    action_type = models.CharField(max_length=64, blank=True, default='')
    message_text = models.TextField(blank=True, default='')

    unipile_message_id = models.CharField(max_length=255, blank=True, default='')
    unipile_chat_id = models.CharField(max_length=255, blank=True, default='')

    timestamp = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'linkedin_message_histories'
        ordering = ['timestamp', 'created_at']
        indexes = [
            models.Index(fields=['workspace', 'lead'], name='li_msg_hist_ws_lead_idx'),
            models.Index(fields=['sequence', 'lead'], name='li_msg_hist_seq_lead_idx'),
        ]

    def __str__(self):
        return f"[{self.direction.upper()}] {self.action_type} for Lead {self.lead_id} @ {self.timestamp}"
