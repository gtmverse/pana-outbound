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
    FORM_SUBMITTED = 'form_submitted', 'Form Submitted'
    RSVP_ACCEPTED = 'rsvp_accepted', 'RSVP Accepted'
    EVENT_SCHEDULED = 'event_scheduled', 'Event Scheduled'
    AUDIENCE = 'audience', 'Audience / list'
    MANUAL_ENROLLMENT = 'manual_enrollment', 'Manual Enrollment'


class EnrollmentStatus(models.TextChoices):
    ACTIVE = 'active', 'Active'
    WAITING_FOR_CONDITION = 'waiting_for_condition', 'Waiting for Condition'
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
    event = models.ForeignKey(
        'events.Event',
        on_delete=models.CASCADE,
        related_name='whatsapp_campaigns',
        # null=False because every WhatsApp campaign must belong to exactly one event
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
        default=CampaignTriggerType.FORM_SUBMITTED,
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


class TemplateType(models.TextChoices):
    REGISTRATION_CONFIRMATION = 'registration_confirmation', 'Registration Confirmation'
    EVENT_INVITATION = 'event_invitation', 'Event Invitation'
    PRE_EVENT_REMINDER = 'pre_event_reminder', 'Pre-Event Reminder'
    POST_EVENT_THANK_YOU = 'post_event_thank_you', 'Post-Event Thank You'


class WhatsAppCampaignStep(models.Model):
    """Single step in a WhatsApp sequence (using a fixed template)."""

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
    
    class DelayAnchor(models.TextChoices):
        PREVIOUS_STEP = 'previous_step', 'After Previous Step / Trigger'
        BEFORE_EVENT_START = 'before_event_start', 'Before Event Start'
        AFTER_EVENT_END = 'after_event_end', 'After Event End'

    delay_anchor = models.CharField(
        max_length=50,
        choices=DelayAnchor.choices,
        default=DelayAnchor.PREVIOUS_STEP,
    )
    
    template_type = models.CharField(
        max_length=50,
        choices=TemplateType.choices,
    )

    #: What each template's delay is measured from. Fixed per template rather
    #: than chosen: a reminder counts down to the event, a thank-you counts up
    #: from its end, and the confirmation follows whatever came before it. When
    #: this was editable the only thing it produced was a reminder that arrived
    #: after the event it was reminding people about.
    TEMPLATE_ANCHORS = {
        TemplateType.REGISTRATION_CONFIRMATION: DelayAnchor.PREVIOUS_STEP,
        TemplateType.EVENT_INVITATION: DelayAnchor.PREVIOUS_STEP,
        TemplateType.PRE_EVENT_REMINDER: DelayAnchor.BEFORE_EVENT_START,
        TemplateType.POST_EVENT_THANK_YOU: DelayAnchor.AFTER_EVENT_END,
    }

    @classmethod
    def anchor_for(cls, template_type):
        """The one anchor this template is ever sent with."""
        return cls.TEMPLATE_ANCHORS.get(
            template_type, cls.DelayAnchor.PREVIOUS_STEP,
        )
    
    # Conditional logic
    class WaitCondition(models.TextChoices):
        RSVP_ACCEPTED = 'rsvp_accepted', 'RSVP Accepted'

    wait_for_condition = models.CharField(
        max_length=50,
        choices=WaitCondition.choices,
        null=True,
        blank=True,
        help_text="If set, the sequence will pause at this step until the condition is met."
    )
    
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
    #: failed, "completed" is simply untrue — and it is the number an organiser
    #: reads to decide the campaign worked.
    #:
    #: A count rather than a halt. One failed reminder should not cancel the
    #: thank-you that would still have reached them (the invitation is the
    #: exception — see halt_enrollment_after_failed_invitation, where the person
    #: is left waiting on an RSVP to a message that never arrived).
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
