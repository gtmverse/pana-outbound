"""Track CRM contact sync job execution."""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models

from apps.integrations.models.connection import Connection
from apps.workspaces.models import Workspace


class SyncRunStatus(models.TextChoices):
    QUEUED = 'queued', 'Queued'
    RUNNING = 'running', 'Running'
    COMPLETED = 'completed', 'Completed'
    FAILED = 'failed', 'Failed'
    PARTIAL = 'partial', 'Partial'


class SyncRunMode(models.TextChoices):
    FULL = 'full', 'Full'
    INCREMENTAL = 'incremental', 'Incremental'


class SyncRun(models.Model):
    """One execution of a CRM contact sync for a connection + event."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    connection = models.ForeignKey(
        Connection,
        on_delete=models.CASCADE,
        related_name='sync_runs',
    )
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='integration_sync_runs',
    )
    event = models.ForeignKey(
        'events.Event',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='crm_sync_runs',
    )
    triggered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='crm_sync_runs',
    )
    provider_key = models.CharField(max_length=64)
    mode = models.CharField(
        max_length=16,
        choices=SyncRunMode.choices,
        default=SyncRunMode.FULL,
    )
    status = models.CharField(
        max_length=16,
        choices=SyncRunStatus.choices,
        default=SyncRunStatus.QUEUED,
    )
    cursor = models.TextField(blank=True, default='')
    processed = models.PositiveIntegerField(default=0)
    created_count = models.PositiveIntegerField(default=0)
    updated_count = models.PositiveIntegerField(default=0)
    skipped_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    errors = models.JSONField(default=list, blank=True)
    config = models.JSONField(default=dict, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'integration_sync_runs'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['connection', 'status']),
            models.Index(fields=['workspace', 'created_at']),
        ]

    def __str__(self):
        return f'{self.provider_key} sync {self.id} ({self.status})'

    def to_dict(self) -> dict:
        return {
            'id': str(self.id),
            'connection_id': str(self.connection_id),
            'workspace_id': str(self.workspace_id),
            'event_id': str(self.event_id) if self.event_id else None,
            'provider_key': self.provider_key,
            'mode': self.mode,
            'status': self.status,
            'processed': self.processed,
            'created': self.created_count,
            'updated': self.updated_count,
            'skipped': self.skipped_count,
            'failed': self.failed_count,
            'errors': self.errors,
            'started_at': self.started_at.isoformat() if self.started_at else None,
            'finished_at': self.finished_at.isoformat() if self.finished_at else None,
            'created_at': self.created_at.isoformat() if self.created_at else None,
        }
