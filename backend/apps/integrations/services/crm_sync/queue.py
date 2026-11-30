"""CRM sync job queue — one active run per connection, parallel across providers."""

from __future__ import annotations

from apps.integrations.models import Connection
from apps.integrations.models.sync_run import SyncRun, SyncRunStatus

ACTIVE_STATUSES = (SyncRunStatus.QUEUED, SyncRunStatus.RUNNING)


def get_active_sync_run(connection: Connection) -> SyncRun | None:
    return (
        SyncRun.objects.filter(connection=connection, status__in=ACTIVE_STATUSES)
        .order_by('created_at')
        .first()
    )


def get_queue_position(sync_run: SyncRun) -> int | None:
    """1-based position in queue for this connection (1 = next to run or running)."""
    if sync_run.status not in ACTIVE_STATUSES:
        return None
    ahead = SyncRun.objects.filter(
        connection_id=sync_run.connection_id,
        status__in=ACTIVE_STATUSES,
        created_at__lt=sync_run.created_at,
    ).count()
    return ahead + 1


def connection_has_running_sync(connection: Connection) -> bool:
    return SyncRun.objects.filter(
        connection=connection,
        status=SyncRunStatus.RUNNING,
    ).exists()


def dispatch_sync_run_if_idle(sync_run_id: str) -> bool:
    """
    Start the Celery worker for sync_run_id if no other run is active on that connection.
    Returns True if dispatched.
    """
    sync_run = SyncRun.objects.select_related('connection').filter(id=sync_run_id).first()
    if not sync_run or sync_run.status != SyncRunStatus.QUEUED:
        return False

    if connection_has_running_sync(sync_run.connection):
        return False

    from apps.integrations.tasks import run_crm_sync_run_task

    run_crm_sync_run_task.delay(str(sync_run.id))
    return True


def dispatch_next_queued_sync(connection_id) -> bool:
    """Start the oldest queued sync for a connection after the current run finishes."""
    next_run = (
        SyncRun.objects.filter(
            connection_id=connection_id,
            status=SyncRunStatus.QUEUED,
        )
        .order_by('created_at')
        .first()
    )
    if not next_run:
        return False
    return dispatch_sync_run_if_idle(str(next_run.id))


def list_active_sync_runs_for_workspace(workspace_id) -> list[SyncRun]:
    return list(
        SyncRun.objects.filter(
            workspace_id=workspace_id,
            status__in=ACTIVE_STATUSES,
        )
        .select_related('connection', 'event')
        .order_by('created_at')
    )
