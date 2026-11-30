import uuid

from django.conf import settings
from django.db import models

from apps.workspaces.models import Workspace

from .mailbox_connection import MailboxConnection


class SequenceStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    ACTIVE = 'active', 'Active'
    PAUSED = 'paused', 'Paused'
    ARCHIVED = 'archived', 'Archived'


class SequenceTriggerType(models.TextChoices):
    LEAD_CREATED = 'lead_created', 'Lead Created'
    LEAD_STATUS_CHANGE = 'lead_status_change', 'Lead Status Changed'
    LEAD_ASSIGNED = 'lead_assigned', 'Lead Assigned'
    EVENT_FOLLOWUP = 'event_followup', 'Event Follow-up'
    EVENT_REGISTRATION = 'event_registration', 'Event Registration'
    AUDIENCE = 'audience', 'Audience / list'
    MANUAL_ENROLLMENT = 'manual_enrollment', 'Manual Enrollment'


class EnrollmentStatus(models.TextChoices):
    ACTIVE = 'active', 'Active'
    COMPLETED = 'completed', 'Completed'
    PAUSED = 'paused', 'Paused'
    UNSUBSCRIBED = 'unsubscribed', 'Unsubscribed'
    REPLIED = 'replied', 'Replied'
    BOUNCED = 'bounced', 'Bounced'
    FAILED = 'failed', 'Failed'
    REMOVED = 'removed', 'Removed'


class EmailSequence(models.Model):
    """Multi-step drip email sequence."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='email_sequences',
    )
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=32,
        choices=SequenceStatus.choices,
        default=SequenceStatus.DRAFT,
    )
    sender_connection = models.ForeignKey(
        MailboxConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sequences',
    )
    # [{ "mailbox_id": "<uuid>", "weight": 50 }, ...] — weights are relative.
    sender_pool = models.JSONField(
        default=list,
        blank=True,
        help_text='Weighted mailbox pool: [{mailbox_id, weight}, ...]',
    )
    trigger_type = models.CharField(
        max_length=50,
        choices=SequenceTriggerType.choices,
        default=SequenceTriggerType.LEAD_CREATED,
    )
    trigger_conditions = models.JSONField(default=dict, blank=True)
    send_window_start = models.TimeField(null=True, blank=True)
    send_window_end = models.TimeField(null=True, blank=True)
    # Python weekday ints: Mon=0 … Sun=6. Empty/null → Mon–Fri.
    send_weekdays = models.JSONField(
        default=list,
        blank=True,
        help_text='Allowed send weekdays as Python weekday ints (Mon=0 … Sun=6)',
    )
    timezone = models.CharField(max_length=64, blank=True, default='UTC')
    require_consent = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_email_sequences',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'email_sequences'
        ordering = ['-created_at']

    def __str__(self):
        return self.name


class SequenceStep(models.Model):
    """Single step in a drip sequence."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sequence = models.ForeignKey(
        EmailSequence,
        on_delete=models.CASCADE,
        related_name='steps',
    )
    step_order = models.PositiveSmallIntegerField()
    delay_days = models.PositiveIntegerField(default=0)
    delay_hours = models.PositiveIntegerField(default=0)
    subject = models.CharField(max_length=500, blank=True, default='')
    body_html = models.TextField(blank=True, default='')
    email_template = models.ForeignKey(
        'emails.EmailTemplate',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sequence_steps',
    )
    # Signatures are designed per user in the browser, so the step keeps its own
    # copy of the chosen one's HTML. It is added above the unsubscribe footer.
    signature_id = models.CharField(max_length=100, blank=True, default='')
    signature_name = models.CharField(max_length=200, blank=True, default='')
    signature_html = models.TextField(blank=True, default='')
    # small | medium | large — signature_html is already scaled to this size.
    signature_size = models.CharField(max_length=10, blank=True, default='')
    is_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'email_sequence_steps'
        ordering = ['step_order']
        unique_together = [('sequence', 'step_order')]

    def __str__(self):
        return f'Step {self.step_order} — {self.sequence.name}'


class SequenceEnrollment(models.Model):
    """Lead enrolled in a drip sequence."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sequence = models.ForeignKey(
        EmailSequence,
        on_delete=models.CASCADE,
        related_name='enrollments',
    )
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.CASCADE,
        related_name='sequence_enrollments',
    )
    sender_connection = models.ForeignKey(
        MailboxConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='enrollments',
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
    last_engagement_check_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text='Last reply/bounce inbox check (fair-queue cursor).',
    )
    inbox_handled_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text='When a rep marked this reply thread handled in Campaign Replies.',
    )

    class Meta:
        db_table = 'email_sequence_enrollments'
        indexes = [
            models.Index(fields=['status', 'next_send_at'], name='email_seq_e_status_idx'),
            models.Index(
                fields=['last_engagement_check_at', 'last_sent_at'],
                name='email_seq_e_eng_chk_idx',
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['sequence', 'lead'],
                name='unique_sequence_lead_enrollment',
            ),
        ]

    def __str__(self):
        return f'{self.lead_id} in {self.sequence.name}'
