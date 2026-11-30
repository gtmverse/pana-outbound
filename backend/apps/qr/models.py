import secrets
import string
import uuid

from django.conf import settings
from django.db import models


class QRType(models.TextChoices):
    REGISTRATION = "REGISTRATION", "Registration"
    BADGE = "BADGE", "Badge"
    BOOTH = "BOOTH", "Booth"
    SESSION = "SESSION", "Session"
    SPONSOR = "SPONSOR", "Sponsor"
    NETWORKING = "NETWORKING", "Networking"
    CUSTOM = "CUSTOM", "Custom"


def _generate_slug():
    chars = string.ascii_letters + string.digits
    for _ in range(10):
        slug = "".join(secrets.choice(chars) for _ in range(8))
        if not QRCode.objects.filter(slug=slug).exists():
            return slug
    raise ValueError("Slug generation failed after 10 retries")


class QRCode(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="qr_codes",
    )
    activation = models.ForeignKey(
        "events.EventActivation",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="qr_codes",
        help_text="Optional event activation this QR belongs to",
    )
    type = models.CharField(max_length=20, choices=QRType.choices)
    custom_type = models.CharField(max_length=50, blank=True, null=True)
    label = models.CharField(max_length=255)
    slug = models.CharField(max_length=20, unique=True, blank=True)
    destination = models.URLField(max_length=2000)
    is_enabled = models.BooleanField(default=True)
    gated = models.BooleanField(default=False)
    max_scans = models.PositiveIntegerField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    design_config = models.JSONField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "qr_codes"
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = _generate_slug()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.label} ({self.slug})"


class QRCodeActivity(models.Model):
    ACTION_CHOICES = [
        ("qr_created", "QR Created"),
        ("qr_updated", "QR Updated"),
        ("qr_reverted", "QR Reverted"),
        ("qr_disabled", "QR Disabled"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    qr_code = models.ForeignKey(
        QRCode,
        on_delete=models.CASCADE,
        related_name="activities",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="qr_code_activities",
    )
    action = models.CharField(max_length=50, choices=ACTION_CHOICES)
    details = models.TextField(blank=True)
    changes = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "qr_code_activities"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["qr_code", "created_at"]),
        ]

    def __str__(self):
        return f"{self.action} on {self.qr_code_id}"


class QRScan(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    qr_code = models.ForeignKey(
        QRCode,
        on_delete=models.CASCADE,
        related_name="scans",
    )
    scanned_at = models.DateTimeField(auto_now_add=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    city = models.CharField(max_length=100, null=True, blank=True)
    country = models.CharField(max_length=100, null=True, blank=True)
    device_type = models.CharField(max_length=20, null=True, blank=True)
    browser = models.CharField(max_length=100, null=True, blank=True)
    os = models.CharField(max_length=100, null=True, blank=True)
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="qr_scans",
    )
    is_unique = models.BooleanField(default=True)
    metadata = models.JSONField(null=True, blank=True)

    class Meta:
        db_table = "qr_scans"
        ordering = ["-scanned_at"]
