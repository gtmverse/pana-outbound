import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.integrations.credentials import EncryptedJSONField
from apps.workspaces.models import Workspace


class MailboxProvider(models.TextChoices):
    GMAIL = 'gmail', 'Gmail'
    OUTLOOK = 'outlook', 'Outlook'
    SMTP = 'smtp', 'SMTP'


class MailboxAuthType(models.TextChoices):
    OAUTH2 = 'oauth2', 'OAuth2'
    SMTP = 'smtp', 'SMTP'


class MailboxConnectionStatus(models.TextChoices):
    CONNECTED = 'connected', 'Connected'
    EXPIRED = 'expired', 'Expired'
    ERROR = 'error', 'Error'
    DISCONNECTED = 'disconnected', 'Disconnected'


MAILBOX_DAILY_SEND_LIMIT_MIN = 1
MAILBOX_DAILY_SEND_LIMIT_MAX = 80
MAILBOX_DAILY_SEND_LIMIT_DEFAULT = 30


class MailboxConnection(models.Model):
    """Workspace-managed mailbox used for customer-facing email delivery."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='mailbox_connections',
    )
    connected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='connected_mailboxes',
    )
    provider = models.CharField(max_length=32, choices=MailboxProvider.choices)
    auth_type = models.CharField(
        max_length=16,
        choices=MailboxAuthType.choices,
        default=MailboxAuthType.OAUTH2,
    )
    label = models.CharField(max_length=255, blank=True, default='')
    email_address = models.EmailField()
    display_name = models.CharField(max_length=255, blank=True, default='')
    # Non-secret SMTP/OAuth metadata (host, port, encryption, username, presets).
    config = models.JSONField(default=dict, blank=True)
    credentials = EncryptedJSONField(default=dict, db_column='credentials_encrypted')
    status = models.CharField(
        max_length=32,
        choices=MailboxConnectionStatus.choices,
        default=MailboxConnectionStatus.CONNECTED,
    )
    is_default = models.BooleanField(default=False)
    expires_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True, default='')
    daily_send_count = models.PositiveIntegerField(default=0)
    daily_send_reset_at = models.DateField(null=True, blank=True)
    daily_send_limit = models.PositiveIntegerField(default=MAILBOX_DAILY_SEND_LIMIT_DEFAULT)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'mailbox_connections'
        indexes = [
            models.Index(fields=['workspace', 'status'], name='mailbox_con_workspa_status_idx'),
            models.Index(fields=['workspace', 'is_default'], name='mailbox_con_ws_default_idx'),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['workspace'],
                condition=Q(is_default=True),
                name='unique_default_mailbox_per_workspace',
            ),
            models.UniqueConstraint(
                fields=['workspace', 'email_address'],
                condition=~Q(status='disconnected'),
                name='unique_active_mailbox_email_per_workspace',
            ),
        ]

    def __str__(self):
        return f'{self.email_address} ({self.provider}) — {self.workspace_id}'

    @property
    def normalized_email(self) -> str:
        return (self.email_address or '').strip().lower()

    def save(self, *args, **kwargs):
        if self.email_address:
            self.email_address = self.email_address.strip().lower()
        if self.provider == MailboxProvider.SMTP and not self.auth_type:
            self.auth_type = MailboxAuthType.SMTP
        elif self.provider in (MailboxProvider.GMAIL, MailboxProvider.OUTLOOK):
            self.auth_type = MailboxAuthType.OAUTH2
        super().save(*args, **kwargs)
