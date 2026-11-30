import uuid

from django.conf import settings
from django.db import models


class PlatformAgentWebhook(models.Model):
    """Platform-wide outgoing webhook for the research agent. Not per workspace."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    target_url = models.URLField(max_length=2048, blank=True, default="")
    signing_secret_encrypted = models.TextField(blank=True, default="")
    enabled = models.BooleanField(default=False)
    event_types = models.JSONField(default=list, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="agent_webhook_updates",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "platform_agent_webhooks"

    def __str__(self):
        return self.target_url or "agent webhook"


class PlatformAgentWebhookDelivery(models.Model):
    STATUS_PENDING = "pending"
    STATUS_SUCCESS = "success"
    STATUS_FAILED = "failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event_id = models.UUIDField(default=uuid.uuid4, db_index=True)
    event_type = models.CharField(max_length=64)
    payload = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=16, default=STATUS_PENDING)
    response_status_code = models.PositiveIntegerField(null=True, blank=True)
    error_message = models.TextField(blank=True, default="")
    attempt_count = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "platform_agent_webhook_deliveries"
        ordering = ["-created_at"]


class ServiceToken(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120)
    token_prefix = models.CharField(max_length=16, db_index=True)
    token_hash = models.CharField(max_length=64, unique=True)
    scopes = models.JSONField(default=list, blank=True)
    allowed_ips = models.JSONField(default=list, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    last_used_at = models.DateTimeField(null=True, blank=True)
    revoked = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="service_tokens_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "platform_service_tokens"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.name} ({self.token_prefix})"


class AgentIngestAudit(models.Model):
    STATUS_PROCESSING = "processing"
    STATUS_DONE = "done"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    token = models.ForeignKey(
        ServiceToken,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="ingest_audits",
    )
    kind = models.CharField(max_length=16, default="ingest")
    idempotency_key = models.CharField(max_length=128, blank=True, default="")
    request_hash = models.CharField(max_length=64, blank=True, default="")
    status = models.CharField(max_length=16, default=STATUS_DONE)
    http_status = models.PositiveIntegerField(default=200)
    client_ip = models.CharField(max_length=64, blank=True, default="")
    created_count = models.PositiveIntegerField(default=0)
    duplicate_count = models.PositiveIntegerField(default=0)
    rejected_count = models.PositiveIntegerField(default=0)
    response = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "platform_agent_ingest_audits"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["token", "idempotency_key"],
                condition=models.Q(idempotency_key__gt=""),
                name="agent_ingest_idempotency",
            )
        ]


class AgentWebhookDebounce(models.Model):
    key = models.CharField(max_length=80, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "platform_agent_webhook_debounce"


class AgentAdminAudit(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="agent_admin_audits",
    )
    action = models.CharField(max_length=64)
    target_id = models.CharField(max_length=64, blank=True, default="")
    detail = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "platform_agent_admin_audits"
        ordering = ["-created_at"]


class AgentOpsCounter(models.Model):
    key = models.CharField(max_length=64, unique=True)
    value = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "platform_agent_ops_counters"
