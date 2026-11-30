import secrets
import uuid

from django.db import models
from django.db.models import Q


class PublicHostServiceType(models.TextChoices):
    SHARE = "share", "All public pages"
    FORMS = "forms", "Forms"
    EVENTS = "events", "Events & landing pages"
    BUSINESS_CARDS = "business_cards", "Business cards"


class PublicHostStatus(models.TextChoices):
    PENDING_DNS = "pending_dns", "Pending DNS"
    VERIFYING = "verifying", "Verifying"
    ACTIVE = "active", "Active"
    FAILED = "failed", "Failed"
    DISABLED = "disabled", "Disabled"


class WorkspacePublicHost(models.Model):
    """Custom hostname for workspace public share surfaces (forms, events, cards)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="public_hosts",
    )
    hostname = models.CharField(max_length=253, unique=True)
    service_type = models.CharField(
        max_length=32,
        choices=PublicHostServiceType.choices,
        default=PublicHostServiceType.SHARE,
    )
    is_primary = models.BooleanField(
        default=False,
        help_text="Primary hostname used in share links for this service type.",
    )
    status = models.CharField(
        max_length=20,
        choices=PublicHostStatus.choices,
        default=PublicHostStatus.PENDING_DNS,
    )
    verification_token = models.CharField(max_length=64, blank=True, default="")
    verified_at = models.DateTimeField(null=True, blank=True)
    provider = models.CharField(max_length=32, default="vercel")
    provider_domain_id = models.CharField(max_length=128, blank=True, default="")
    last_error = models.TextField(blank=True, default="")
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "workspace_public_hosts"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "service_type"],
                condition=Q(is_primary=True),
                name="unique_primary_public_host_per_service",
            ),
        ]
        indexes = [
            models.Index(fields=["hostname"]),
            models.Index(fields=["workspace", "service_type"]),
        ]

    def __str__(self):
        return f"{self.hostname} ({self.service_type})"

    def save(self, *args, **kwargs):
        if not self.verification_token:
            self.verification_token = secrets.token_urlsafe(24)[:48]
        super().save(*args, **kwargs)
