import uuid

from django.conf import settings
from django.db import models

from apps.workspaces.models import Workspace


class CampaignStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    ACTIVE = 'active', 'Active'
    PAUSED = 'paused', 'Paused'
    ARCHIVED = 'archived', 'Archived'


class CampaignTriggerType(models.TextChoices):
    AUDIENCE = 'audience', 'Audience / list'
    MANUAL_ENROLLMENT = 'manual_enrollment', 'Manual Enrollment'


class EnrollmentStatus(models.TextChoices):
    ACTIVE = 'active', 'Active'
    COMPLETED = 'completed', 'Completed'
    PAUSED = 'paused', 'Paused'
    UNSUBSCRIBED = 'unsubscribed', 'Unsubscribed'
    FAILED = 'failed', 'Failed'
    REMOVED = 'removed', 'Removed'
    EXPIRED = 'expired', 'Expired'
    CANCELLED = 'cancelled', 'Cancelled'


class WhatsAppCampaign(models.Model):
    """Multi-step WhatsApp drip campaign."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='whatsapp_campaigns',
    )
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=32,
        choices=CampaignStatus.choices,
        default=CampaignStatus.DRAFT,
    )
    trigger_type = models.CharField(
        max_length=50,
        choices=CampaignTriggerType.choices,
        default=CampaignTriggerType.AUDIENCE,
    )
    trigger_conditions = models.JSONField(default=dict, blank=True)
    # Saved Contacts view or filter set behind the Audience tab's List mode, in
    # the same shape the email builder uses (see apps.email_campaigns.services
    # .audience.build_audience_queryset). Empty means the audience was picked by
    # hand instead. Stored so reopening the tab shows the list you chose, rather
    # than an empty picker beside people who are already enrolled.
    audience_filter = models.JSONField(default=dict, blank=True)
    send_window_start = models.TimeField(null=True, blank=True)
    send_window_end = models.TimeField(null=True, blank=True)
    # Python weekday ints: Mon=0 … Sun=6. Empty/null → Mon–Fri.
    send_weekdays = models.JSONField(
        default=list,
        blank=True,
        help_text='Allowed send weekdays as Python weekday ints (Mon=0 … Sun=6)',
    )
    timezone = models.CharField(max_length=64, blank=True, default='UTC')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_whatsapp_campaigns',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'whatsapp_campaigns'
        ordering = ['-created_at']

    def __str__(self):
        return self.name


class WhatsAppCampaignStep(models.Model):
    """Single step in a WhatsApp sequence: one approved Meta template."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.ForeignKey(
        WhatsAppCampaign,
        on_delete=models.CASCADE,
        related_name='steps',
    )
    step_order = models.PositiveSmallIntegerField()
    delay_days = models.PositiveIntegerField(default=0)
    delay_hours = models.PositiveIntegerField(default=0)
    delay_minutes = models.PositiveIntegerField(default=0)
    
    # An approved Meta message template, sent as-is with its variables filled
    # from the lead. ``body_variables`` lists, in order, what goes into {{1}},
    # {{2}}, … : a lead field name (first_name, last_name, company, job_title,
    # email, city, country) or a literal string prefixed with "text:".
    template_name = models.CharField(max_length=255)
    language_code = models.CharField(max_length=16, default='en')
    body_variables = models.JSONField(default=list, blank=True)
    header_variables = models.JSONField(default=list, blank=True)

    is_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'whatsapp_campaign_steps'
        ordering = ['step_order']
        unique_together = [('campaign', 'step_order')]

    def __str__(self):
        return f'Step {self.step_order} — {self.campaign.name}'


class WhatsAppCampaignEnrollment(models.Model):
    """Lead enrolled in a WhatsApp campaign."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.ForeignKey(
        WhatsAppCampaign,
        on_delete=models.CASCADE,
        related_name='enrollments',
    )
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.CASCADE,
        related_name='whatsapp_campaign_enrollments',
    )
    current_step_order = models.PositiveSmallIntegerField(default=1)
    status = models.CharField(
        max_length=32,
        choices=EnrollmentStatus.choices,
        default=EnrollmentStatus.ACTIVE,
    )
    enrolled_at = models.DateTimeField(auto_now_add=True)
    next_send_at = models.DateTimeField(null=True, blank=True)
    last_sent_at = models.DateTimeField(null=True, blank=True)
    #: How many of this person's sends never made it.
    #:
    #: Steps are dispatched with .delay() and the enrolment advances straight
    #: away, so a send that fails afterwards leaves no mark: the sequence walks
    #: to the end and reports 'completed'. For someone whose every message
    #: failed, "completed" is simply untrue — and it is the number a sender
    #: reads to decide the campaign worked.
    #:
    #: A count rather than a halt. One failed reminder should not cancel the
    #: later step that would still have reached them.
    failed_send_count = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'whatsapp_campaign_enrollments'
        indexes = [
            models.Index(fields=['status', 'next_send_at'], name='wa_camp_e_status_idx'),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['campaign', 'lead'],
                name='unique_wa_campaign_lead_enrollment',
            ),
        ]

    def __str__(self):
        return f'{self.lead_id} in {self.campaign.name}'
