"""Serialize SyncRun rows for API responses."""

from __future__ import annotations

from apps.integrations.models.sync_run import SyncRun, SyncRunStatus
from apps.integrations.services.crm_sync.queue import get_queue_position


def serialize_sync_run(sync_run: SyncRun, *, include_event_name: bool = True) -> dict:
    config = sync_run.config or {}
    max_records = config.get('max_records')
    total_target = config.get('total_target')
    payload = sync_run.to_dict()
    payload['max_records'] = max_records
    payload['total_target'] = total_target
    payload['queue_position'] = get_queue_position(sync_run)
    payload['is_active'] = sync_run.status in (
        SyncRunStatus.QUEUED,
        SyncRunStatus.RUNNING,
    )
    if include_event_name and sync_run.event_id:
        payload['event_name'] = getattr(sync_run.event, 'name', '') or ''
    return payload
