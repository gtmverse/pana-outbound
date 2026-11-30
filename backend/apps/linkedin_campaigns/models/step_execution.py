import uuid

from django.db import models

from apps.workspaces.models import Workspace
from .connection import LinkedInConnection
from .sequence import LinkedInSequence, LinkedInSequenceEnrollment, LinkedInSequenceStep


class LinkedInStepExecutionStatus(models.TextChoices):
    SCHEDULED = 'scheduled', 'Scheduled'
    RUNNING = 'running', 'Running'
    SUCCESS = 'success', 'Success'
    FAILED = 'failed', 'Failed'
    SKIPPED = 'skipped', 'Skipped'
    CANCELLED = 'cancelled', 'Cancelled'


class LinkedInStepExecution(models.Model):
    """Store actual attempt to execute a sequence step (StepExecution)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_step_executions',
    )
    sequence = models.ForeignKey(
        LinkedInSequence,
        on_delete=models.CASCADE,
        related_name='step_executions',
    )
    enrollment = models.ForeignKey(
        LinkedInSequenceEnrollment,
        on_delete=models.CASCADE,
        related_name='step_executions',
    )
    step = models.ForeignKey(
        LinkedInSequenceStep,
        on_delete=models.CASCADE,
        related_name='executions',
    )
    sender_connection = models.ForeignKey(
        LinkedInConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='step_executions',
    )

    configured_at = models.DateTimeField(null=True, blank=True, help_text='Original configured target execution datetime in UTC.')
    scheduled_at = models.DateTimeField(null=True, blank=True, help_text='Actual adjusted scheduled execution datetime in UTC.')
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    status = models.CharField(
        max_length=32,
        choices=LinkedInStepExecutionStatus.choices,
        default=LinkedInStepExecutionStatus.SCHEDULED,
        db_index=True,
    )
    attempt_number = models.PositiveIntegerField(default=1)

    provider_request_id = models.CharField(max_length=255, blank=True, default='')
    provider_response_id = models.CharField(max_length=255, blank=True, default='')
    unipile_message_id = models.CharField(max_length=255, blank=True, default='')
    unipile_chat_id = models.CharField(max_length=255, blank=True, default='')

    error_code = models.CharField(max_length=64, blank=True, default='')
    error_message = models.TextField(blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'linkedin_step_executions'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['enrollment', 'step'], name='li_step_exec_enr_step_idx'),
            models.Index(fields=['status', 'scheduled_at'], name='li_step_exec_st_sched_idx'),
            models.Index(fields=['sequence', 'status'], name='li_step_exec_seq_st_idx'),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['enrollment', 'step', 'attempt_number'],
                name='unique_step_execution_attempt',
            ),
        ]

    def __str__(self):
        return f'Exec attempt {self.attempt_number} for Enrollment {self.enrollment_id} - Step {self.step_id} ({self.status})'
