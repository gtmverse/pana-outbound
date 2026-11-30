import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.integrations.credentials import EncryptedJSONField
from apps.workspaces.models import Workspace


class LinkedInConnectionStatus(models.TextChoices):
    CONNECTED = 'connected', 'Connected'
    EXPIRED = 'expired', 'Expired'
    ERROR = 'error', 'Error'
    DISCONNECTED = 'disconnected', 'Disconnected'


class LinkedInConnection(models.Model):
    """Workspace LinkedIn account connected via Unipile."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_connections',
    )
    connected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='connected_linkedin_accounts',
    )
    unipile_account_id = models.CharField(max_length=255, db_index=True, blank=True, default='')
    label = models.CharField(max_length=255, blank=True, default='')
    linkedin_profile_url = models.URLField(max_length=500, blank=True, default='')
    linkedin_username = models.CharField(max_length=255, blank=True, default='')
    linkedin_provider_id = models.CharField(max_length=255, blank=True, default='')
    config = models.JSONField(default=dict, blank=True)
    credentials = EncryptedJSONField(default=dict, db_column='credentials_encrypted')
    status = models.CharField(
        max_length=32,
        choices=LinkedInConnectionStatus.choices,
        default=LinkedInConnectionStatus.CONNECTED,
    )
    is_default = models.BooleanField(default=False)
    last_error = models.TextField(blank=True, default='')
    daily_send_count = models.PositiveIntegerField(default=0)
    daily_send_reset_at = models.DateField(null=True, blank=True)
    daily_send_limit = models.PositiveIntegerField(
        default=50,
        help_text='Fallback daily cap for action types with no dedicated limit below (e.g. view_profile, follow).',
    )
    # Per-action-type global limits: these belong to the LinkedIn account itself and are
    # shared across every campaign/sequence that sends through this connection — never
    # per-campaign. All *_daily_send_count fields reset together via daily_send_reset_at.
    message_daily_limit = models.PositiveIntegerField(default=40, help_text='Direct message sends allowed per day.')
    message_daily_send_count = models.PositiveIntegerField(default=0)
    inmail_daily_limit = models.PositiveIntegerField(default=20, help_text='InMail sends allowed per day.')
    inmail_daily_send_count = models.PositiveIntegerField(default=0)
    connection_request_daily_limit = models.PositiveIntegerField(default=30, help_text='Connection requests allowed per day.')
    connection_request_daily_send_count = models.PositiveIntegerField(default=0)
    # Only the first few invites of the day may carry a note; every invite past that
    # is still sent, just without one. This is a sub-limit of
    # connection_request_daily_limit, not an extra allowance of invites.
    connection_request_note_daily_limit = models.PositiveIntegerField(
        default=3,
        help_text='Connection requests that may carry a note per day. Requests beyond this are sent without a note.',
    )
    connection_request_note_daily_send_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'linkedin_connections'
        indexes = [
            models.Index(fields=['workspace', 'status'], name='linkedin_con_ws_status_idx'),
            models.Index(fields=['workspace', 'is_default'], name='linkedin_con_ws_default_idx'),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['workspace'],
                condition=Q(is_default=True),
                name='unique_default_linkedin_per_workspace',
            ),
            models.UniqueConstraint(
                fields=['workspace', 'unipile_account_id'],
                condition=~Q(status='disconnected'),
                name='unique_active_linkedin_unipile_per_workspace',
            ),
        ]

    def __str__(self):
        return f'{self.linkedin_username or self.unipile_account_id} — {self.workspace_id}'
