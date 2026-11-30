import uuid
from django.db import models
from django.conf import settings
from django.utils import timezone


class NotificationEvent(models.Model):
    """
    Queued notification event — the source of truth for what happened.
    Processed asynchronously by Celery to fan out into per-user Notification rows.
    """

    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('processing', 'Processing'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='notification_events',
    )
    event_type = models.CharField(max_length=100, db_index=True)
    payload = models.JSONField(default=dict)
    # Set by emitters that must fire at most once (e.g. scheduled reminders),
    # whatever channels the recipient has on. Empty = no de-duplication.
    idempotency_key = models.CharField(max_length=300, blank=True, default='')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    error = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        db_table = 'notification_events'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['status', 'created_at']),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['workspace', 'idempotency_key'],
                condition=models.Q(idempotency_key__gt=''),
                name='notif_event_dedup_unique',
            ),
        ]

    def __str__(self):
        return f"{self.event_type} [{self.status}] at {self.created_at}"


class Notification(models.Model):
    """User-facing notification with lifecycle and deduplication support."""

    CATEGORY_CHOICES = [
        ('task', 'Task'),
        ('lead', 'Lead'),
        ('demo_booking', 'Demo Booking'),
        ('event', 'Event'),
        ('expense', 'Expense'),
        ('admin', 'Admin'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='notifications',
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notifications',
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='triggered_notifications',
    )
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES)
    verb = models.CharField(max_length=60)
    title = models.CharField(max_length=500)
    description = models.TextField(blank=True, default='')
    target_type = models.CharField(max_length=30, blank=True, default='')
    target_id = models.UUIDField(null=True, blank=True)
    target_url = models.CharField(max_length=500, blank=True, default='')

    # Lifecycle
    is_read = models.BooleanField(default=False)
    read_at = models.DateTimeField(null=True, blank=True)
    is_archived = models.BooleanField(default=False)
    archived_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)

    # Deduplication
    idempotency_key = models.CharField(max_length=300, blank=True, default='')
    group_key = models.CharField(max_length=300, blank=True, default='')
    group_count = models.PositiveIntegerField(default=1)

    # Traceability
    source_event = models.ForeignKey(
        NotificationEvent,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='notifications',
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'notifications'
        ordering = ['-updated_at', '-created_at']
        indexes = [
            models.Index(
                fields=['workspace', 'recipient', 'is_read', 'is_archived', '-created_at'],
                name='notif_main_list_idx',
            ),
            models.Index(
                fields=['workspace', 'recipient', 'category'],
                name='notif_category_idx',
            ),
            models.Index(
                fields=['recipient', 'group_key'],
                name='notif_group_key_idx',
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['recipient', 'idempotency_key'],
                condition=models.Q(idempotency_key__gt=''),
                name='notif_dedup_unique',
            ),
        ]

    def __str__(self):
        return f"[{self.category}] {self.title} → {self.recipient_id}"


class NotificationPreference(models.Model):
    """Per-user, per-workspace, per-category notification opt-in settings."""

    CATEGORY_CHOICES = Notification.CATEGORY_CHOICES

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notification_prefs',
    )
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='notification_prefs',
    )
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES)
    in_app_enabled = models.BooleanField(default=True)
    email_enabled = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'notification_preferences'
        unique_together = [('user', 'workspace', 'category')]

    def __str__(self):
        status = 'on' if self.in_app_enabled else 'off'
        return f"{self.user_id} | {self.workspace_id} | {self.category} → {status}"


class NotificationUserSettings(models.Model):
    """Per-user, per-workspace notification settings outside category prefs."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notification_user_settings',
    )
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='notification_user_settings',
    )
    daily_digest_enabled = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'notification_user_settings'
        unique_together = [('user', 'workspace')]

    def __str__(self):
        digest = 'on' if self.daily_digest_enabled else 'off'
        return f"{self.user_id} | {self.workspace_id} | digest → {digest}"


class UserDevice(models.Model):
    """FCM registration for one app install. A token belongs to one user at a time."""

    PLATFORM_CHOICES = [
        ('ios', 'iOS'),
        ('android', 'Android'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='devices',
    )
    fcm_token = models.CharField(max_length=512, unique=True)
    platform = models.CharField(max_length=16, choices=PLATFORM_CHOICES)
    last_active_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'user_devices'
        indexes = [
            models.Index(fields=['user'], name='user_devices_user_idx'),
        ]

    def __str__(self):
        return f"{self.user_id} | {self.platform}"
