import uuid

from django.conf import settings
from django.db import models

from apps.workspaces.models import Workspace
from .connection import LinkedInConnection


class LinkedInSequenceStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    SCHEDULED = 'scheduled', 'Scheduled'
    ACTIVE = 'active', 'Active'
    RUNNING = 'running', 'Running'
    PAUSED = 'paused', 'Paused'
    STOPPED = 'stopped', 'Stopped'
    COMPLETED = 'completed', 'Completed'
    FAILED = 'failed', 'Failed'
    ARCHIVED = 'archived', 'Archived'


class LinkedInSequenceTriggerType(models.TextChoices):
    AUDIENCE = 'audience', 'Audience / List'
    LEAD_CREATED = 'lead_created', 'Lead Created'
    LEAD_STATUS_CHANGE = 'lead_status_change', 'Lead Status Changed'
    MANUAL_ENROLLMENT = 'manual_enrollment', 'Manual Enrollment'


class LinkedInEnrollmentStatus(models.TextChoices):
    PENDING = 'pending', 'Pending'
    QUEUED = 'queued', 'Queued'
    ACTIVE = 'active', 'Active'
    RUNNING = 'running', 'Running'
    WAITING = 'waiting', 'Waiting'
    CONNECTED = 'connected', 'Connected'
    CONNECTION_SENT = 'connection_sent', 'Connection Request Sent'
    MESSAGE_SENT = 'message_sent', 'Message Sent'
    PAUSED = 'paused', 'Paused'
    STOPPED = 'stopped', 'Stopped'
    COMPLETED = 'completed', 'Completed'
    UNSUBSCRIBED = 'unsubscribed', 'Unsubscribed'
    REPLIED = 'replied', 'Replied'
    FAILED = 'failed', 'Failed'
    SKIPPED = 'skipped', 'Skipped'
    #: Taken out of the campaign by hand. Kept (rather than deleted) only for leads
    #: that were already contacted, so their send history and analytics survive; the
    #: enrollment sends nothing further and is left out of every "in campaign" count.
    REMOVED = 'removed', 'Removed'


#: Statuses whose enrollments are still moving through the tree and must keep
#: being picked up by the beat dispatcher when next_send_at comes due.
#:
#: Mid-flight statuses belong here, not just ACTIVE: a lead parked on its invite
#: node waiting for acceptance sits in CONNECTION_SENT, and leaving that out
#: stranded it forever — the acceptance re-check could never run. Defined once so
#: the dispatcher and the executors cannot drift apart again.
DISPATCHABLE_ENROLLMENT_STATUSES = (
    LinkedInEnrollmentStatus.PENDING,
    LinkedInEnrollmentStatus.QUEUED,
    LinkedInEnrollmentStatus.ACTIVE,
    LinkedInEnrollmentStatus.RUNNING,
    LinkedInEnrollmentStatus.WAITING,
    LinkedInEnrollmentStatus.CONNECTED,
    LinkedInEnrollmentStatus.CONNECTION_SENT,
    LinkedInEnrollmentStatus.MESSAGE_SENT,
)


class LinkedInSequenceActionType(models.TextChoices):
    INVITE = 'invite', 'Connection Request'
    MESSAGE = 'message', 'Direct Message'
    CONNECTION_REQUEST = 'connection_request', 'Connection Request'
    DIRECT_MESSAGE = 'direct_message', 'Direct Message'
    INMAIL = 'inmail', 'InMail'
    CHECK_CONNECTION = 'check_connection', 'Check Is Connection'
    VIEW_PROFILE = 'view_profile', 'View Profile'
    FOLLOW = 'follow', 'Follow'
    WAIT = 'wait', 'Wait / Delay'
    CONDITION = 'condition', 'Conditional Branch'


class LinkedInSequence(models.Model):
    """Multi-step drip LinkedIn sequence with React Flow DAG graph support."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_sequences',
    )
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=32,
        choices=LinkedInSequenceStatus.choices,
        default=LinkedInSequenceStatus.DRAFT,
    )
    sender_connection = models.ForeignKey(
        LinkedInConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sequences',
    )
    # [{ "connection_id": "<uuid>", "weight": 50 }, ...]
    sender_pool = models.JSONField(
        default=list,
        blank=True,
        help_text='Weighted connection pool: [{connection_id, weight}, ...]',
    )
    trigger_type = models.CharField(
        max_length=50,
        choices=LinkedInSequenceTriggerType.choices,
        default=LinkedInSequenceTriggerType.LEAD_CREATED,
    )
    trigger_conditions = models.JSONField(default=dict, blank=True)
    dag_graph = models.JSONField(
        default=dict,
        blank=True,
        help_text='React Flow canvas graph JSON containing nodes and edges',
    )
    send_window_start = models.TimeField(null=True, blank=True)
    send_window_end = models.TimeField(null=True, blank=True)
    send_weekdays = models.JSONField(
        default=list,
        blank=True,
        help_text='Allowed weekday integers [0..6] (Mon=0...Sun=6). Empty = Mon-Fri default.',
    )
    send_days = models.JSONField(
        default=list,
        blank=True,
        help_text='Allowed send days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]',
    )
    timezone = models.CharField(max_length=64, blank=True, default='UTC')
    daily_limit = models.PositiveIntegerField(default=50, help_text='Daily send limit for this sequence/campaign')
    start_date = models.DateField(null=True, blank=True, help_text='Campaign start date')
    end_date = models.DateField(null=True, blank=True, help_text='Campaign end date')
    min_delay_minutes = models.PositiveIntegerField(default=10, help_text='Minimum delay between actions in minutes')
    max_delay_minutes = models.PositiveIntegerField(default=25, help_text='Maximum delay between actions in minutes')
    daily_send_count = models.PositiveIntegerField(default=0)
    daily_send_reset_at = models.DateField(null=True, blank=True)
    stop_on_reply = models.BooleanField(
        default=True,
        help_text='Pause sequence automatically when lead replies',
    )
    require_consent = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_linkedin_sequences',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'linkedin_sequences'
        ordering = ['-created_at']

    def __str__(self):
        return self.name


class LinkedInSequenceStep(models.Model):
    """Single step node in a drip LinkedIn sequence DAG graph."""

    class StepType(models.TextChoices):
        ACTION = 'action', 'Action'
        DELAY = 'delay', 'Delay'
        CONDITION = 'condition', 'Condition'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sequence = models.ForeignKey(
        LinkedInSequence,
        on_delete=models.CASCADE,
        related_name='steps',
    )
    node_id = models.CharField(max_length=64, blank=True, default='', db_index=True)
    step_order = models.PositiveSmallIntegerField(default=1)
    step_type = models.CharField(
        max_length=32,
        choices=StepType.choices,
        default=StepType.ACTION,
    )
    delay_days = models.PositiveIntegerField(default=0)
    delay_hours = models.PositiveIntegerField(default=0)
    delay_minutes = models.PositiveIntegerField(default=0)
    action_type = models.CharField(
        max_length=32,
        choices=LinkedInSequenceActionType.choices,
        default=LinkedInSequenceActionType.MESSAGE,
    )
    condition_type = models.CharField(max_length=64, blank=True, default='')
    next_step_yes = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='parent_yes_steps',
    )
    next_step_no = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='parent_no_steps',
    )
    message_text = models.TextField(blank=True, default='')
    send_note = models.BooleanField(
        default=True,
        help_text='If True, include note text when sending connection request; if False, send request only.',
    )
    configured_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text='Original user-configured target execution date and time (timezone-aware UTC).',
    )
    scheduled_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text='Authoritative scheduled execution date and time (timezone-aware UTC, adjusted for send window).',
    )
    timezone = models.CharField(
        max_length=64,
        blank=True,
        default='',
        help_text='Per-step user timezone (e.g. Asia/Kolkata). Defaults to sequence timezone if empty.',
    )
    # Optional per-step send time override (HH:MM:SS). If set, overrides sequence-level send_window.
    send_time = models.TimeField(
        null=True,
        blank=True,
        help_text='Specific time of day to execute this step (e.g. 09:00). Overrides sequence send window.',
    )
    # Bitmap of allowed weekdays (0=Mon ... 6=Sun). 0 means any day.
    schedule_days = models.JSONField(
        default=list,
        blank=True,
        help_text='List of weekday integers [0..6] when this step may run. Empty = any day.',
    )
    is_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'linkedin_sequence_steps'
        ordering = ['step_order']

    def __str__(self):
        return f'Step {self.step_order} ({self.action_type}) — {self.sequence.name}'


class LinkedInSequenceEnrollment(models.Model):
    """Lead enrolled in a LinkedIn drip sequence (CampaignLead)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sequence = models.ForeignKey(
        LinkedInSequence,
        on_delete=models.CASCADE,
        related_name='enrollments',
    )
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.CASCADE,
        related_name='linkedin_sequence_enrollments',
    )
    sender_connection = models.ForeignKey(
        LinkedInConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='enrollments',
    )
    current_step = models.ForeignKey(
        LinkedInSequenceStep,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='active_enrollments',
    )
    current_step_order = models.PositiveSmallIntegerField(default=1)
    status = models.CharField(
        max_length=32,
        choices=LinkedInEnrollmentStatus.choices,
        default=LinkedInEnrollmentStatus.ACTIVE,
    )
    is_processing = models.BooleanField(
        default=False,
        db_index=True,
        help_text='Worker lock flag to prevent concurrent execution by multiple Celery processes',
    )
    enrolled_at = models.DateTimeField(auto_now_add=True)
    next_send_at = models.DateTimeField(null=True, blank=True)
    last_sent_at = models.DateTimeField(null=True, blank=True)
    wait_until = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    error_message = models.TextField(blank=True, default='')
    inbox_handled_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text='When a rep marked this reply thread handled in Campaign Replies.',
    )

    class Meta:
        db_table = 'linkedin_sequence_enrollments'
        indexes = [
            models.Index(fields=['status', 'next_send_at'], name='li_seq_e_status_idx'),
            models.Index(fields=['sequence', 'lead'], name='li_seq_e_seq_lead_idx'),
            models.Index(fields=['status', 'is_processing', 'next_send_at'], name='li_seq_e_proc_idx'),
            models.Index(
                fields=['sender_connection', 'status', 'next_send_at'],
                name='li_seq_e_conn_status_idx',
            ),
        ]


    def __str__(self):
        return f'{self.lead_id} in {self.sequence.name}'


