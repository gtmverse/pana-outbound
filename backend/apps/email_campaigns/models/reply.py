import uuid

from django.db import models

from apps.workspaces.models import Workspace

from .mailbox_connection import MailboxConnection
from .send_log import EmailSendLog
from .sequence import SequenceEnrollment


class EmailReply(models.Model):
    """
    Inbound reply to a campaign/sequence send.

    Stored for analytics today and a future inbox / conversation view.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='email_replies',
    )
    send_log = models.ForeignKey(
        EmailSendLog,
        on_delete=models.CASCADE,
        related_name='replies',
    )
    sequence_enrollment = models.ForeignKey(
        SequenceEnrollment,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='replies',
    )
    mailbox_connection = models.ForeignKey(
        MailboxConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='replies',
    )
    provider_message_id = models.CharField(max_length=255, blank=True, default='')
    mime_message_id = models.CharField(max_length=255, blank=True, default='')
    from_email = models.EmailField(blank=True, default='')
    from_name = models.CharField(max_length=255, blank=True, default='')
    subject = models.CharField(max_length=998, blank=True, default='')
    snippet = models.TextField(blank=True, default='')
    body_text = models.TextField(blank=True, default='')
    body_html = models.TextField(blank=True, default='')
    received_at = models.DateTimeField(null=True, blank=True)
    detected_at = models.DateTimeField(auto_now_add=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'email_replies'
        ordering = ['-received_at', '-detected_at']
        indexes = [
            models.Index(
                fields=['workspace', 'detected_at'],
                name='email_reply_ws_det_idx',
            ),
            models.Index(
                fields=['sequence_enrollment', 'detected_at'],
                name='email_reply_enr_det_idx',
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['send_log', 'provider_message_id'],
                condition=~models.Q(provider_message_id=''),
                name='unique_reply_per_send_provider_msg',
            ),
        ]

    def __str__(self):
        return f'Reply from {self.from_email or "unknown"} — {self.subject[:40]}'
