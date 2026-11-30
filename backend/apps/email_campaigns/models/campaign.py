import uuid

from django.db import models

from apps.workspaces.models import Workspace

from .mailbox_connection import MailboxConnection


class CampaignStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    SCHEDULED = 'scheduled', 'Scheduled'
    SENDING = 'sending', 'Sending'
    COMPLETED = 'completed', 'Completed'
    CANCELLED = 'cancelled', 'Cancelled'
    FAILED = 'failed', 'Failed'


class EmailCampaign(models.Model):
    """One-time broadcast email campaign."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='email_campaigns',
    )
    name = models.CharField(max_length=255)
    subject = models.CharField(max_length=500, blank=True, default='')
    body_html = models.TextField(blank=True, default='')
    email_template = models.ForeignKey(
        'emails.EmailTemplate',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='campaigns',
    )
    sender_connection = models.ForeignKey(
        MailboxConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='campaigns',
    )
    # [{ "mailbox_id": "<uuid>", "weight": 50 }, ...] — weights are relative.
    sender_pool = models.JSONField(
        default=list,
        blank=True,
        help_text='Weighted mailbox pool: [{mailbox_id, weight}, ...]',
    )
    audience_filter = models.JSONField(default=dict, blank=True)
    require_consent = models.BooleanField(default=True)
    timezone = models.CharField(max_length=64, blank=True, default='UTC')
    send_window_start = models.TimeField(null=True, blank=True)
    send_window_end = models.TimeField(null=True, blank=True)
    # Broadcast pace: emails per mailbox per day (clamped 30–50 in serializers).
    per_mailbox_daily_limit = models.PositiveSmallIntegerField(default=40)
    status = models.CharField(
        max_length=32,
        choices=CampaignStatus.choices,
        default=CampaignStatus.DRAFT,
    )
    scheduled_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    total_recipients = models.PositiveIntegerField(default=0)
    sent_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    skipped_count = models.PositiveIntegerField(default=0)
    opened_count = models.PositiveIntegerField(default=0)
    clicked_count = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        'users.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_email_campaigns',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'email_campaigns'
        ordering = ['-created_at']

    def __str__(self):
        return self.name


class CampaignRecipientStatus(models.TextChoices):
    PENDING = 'pending', 'Pending'
    SENT = 'sent', 'Sent'
    FAILED = 'failed', 'Failed'
    SKIPPED = 'skipped', 'Skipped'


class EmailCampaignRecipient(models.Model):
    """Frozen audience row for a multi-day throttled broadcast."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.ForeignKey(
        EmailCampaign,
        on_delete=models.CASCADE,
        related_name='recipients',
    )
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='campaign_recipients',
    )
    email = models.EmailField()
    status = models.CharField(
        max_length=32,
        choices=CampaignRecipientStatus.choices,
        default=CampaignRecipientStatus.PENDING,
        db_index=True,
    )
    mailbox_connection = models.ForeignKey(
        MailboxConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='campaign_recipients',
    )
    error_message = models.TextField(blank=True, default='')
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'email_campaign_recipients'
        indexes = [
            models.Index(
                fields=['campaign', 'status'],
                name='email_camp_recip_camp_st_idx',
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['campaign', 'email'],
                name='unique_campaign_recipient_email',
            ),
        ]

    def __str__(self):
        return f'{self.email} — {self.status}'
