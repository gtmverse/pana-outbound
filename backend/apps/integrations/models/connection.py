import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models

from apps.integrations.credentials import EncryptedJSONField, MAX_CREDENTIALS_JSON_BYTES
from apps.workspaces.models import Workspace


class AuthType(models.TextChoices):
    OAUTH2 = 'oauth2', 'OAuth 2'
    API_KEY = 'api_key', 'API Key'
    WEBHOOK_ONLY = 'webhook_only', 'Webhook Only'
    PLATFORM_KEY = 'platform_key', 'Platform Key'


class ConnectionStatus(models.TextChoices):
    CONNECTED = 'connected', 'Connected'
    EXPIRED = 'expired', 'Expired'
    ERROR = 'error', 'Error'
    DISCONNECTED = 'disconnected', 'Disconnected'


class ConnectionCardinality(models.TextChoices):
    ONE_PER_WORKSPACE = 'one_per_workspace', 'One per workspace'
    ONE_PER_USER = 'one_per_user', 'One per user'
    MANY_PER_WORKSPACE = 'many_per_workspace', 'Many per workspace'


class Connection(models.Model):
    """Unified integration connection row — replaces per-provider token tables."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='integration_connections',
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='integration_connections',
    )
    provider_key = models.CharField(max_length=64)
    auth_type = models.CharField(max_length=32, choices=AuthType.choices)
    credentials = EncryptedJSONField(default=dict, db_column='credentials_encrypted')
    config = models.JSONField(default=dict, blank=True)
    scopes = models.JSONField(default=list, blank=True)
    status = models.CharField(
        max_length=32,
        choices=ConnectionStatus.choices,
        default=ConnectionStatus.CONNECTED,
    )
    external_account_id = models.CharField(max_length=255, blank=True, default='')
    expires_at = models.DateTimeField(null=True, blank=True)
    last_sync_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'integration_connections'
        unique_together = [('workspace', 'provider_key', 'external_account_id')]
        indexes = [
            models.Index(fields=['workspace', 'provider_key']),
            models.Index(fields=['workspace', 'status']),
            models.Index(fields=['workspace', 'last_sync_at']),
        ]
        ordering = ['-created_at']

    def __str__(self):
        account = self.external_account_id or 'default'
        return f'{self.provider_key} ({account}) — {self.workspace_id}'

    def clean(self):
        super().clean()
        if isinstance(self.credentials, dict):
            import json

            raw = json.dumps(self.credentials, separators=(',', ':')).encode('utf-8')
            if len(raw) > MAX_CREDENTIALS_JSON_BYTES:
                raise ValidationError(
                    {'credentials': f'Payload exceeds {MAX_CREDENTIALS_JSON_BYTES} bytes'}
                )
