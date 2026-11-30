"""Unified CRM contact sync engine."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

from django.utils import timezone

from apps.integrations.models import Connection, ConnectionStatus
from apps.integrations.models.sync_run import SyncRun, SyncRunMode, SyncRunStatus
from apps.integrations.services.crm_sync.queue import (
    dispatch_next_queued_sync,
    dispatch_sync_run_if_idle,
    get_active_sync_run,
    get_queue_position,
    list_active_sync_runs_for_workspace,
)
from apps.integrations.services.crm_sync.registry import get_crm_sync_adapter, supports_crm_contact_sync
from apps.integrations.services.crm_sync.serialize import serialize_sync_run
from apps.integrations.services.crm_sync.types import SyncRunResult
from apps.integrations.services.crm_sync.sync_guard import crm_sync_guard
from apps.integrations.services.crm_sync.upsert import upsert_contacts_batch

logger = logging.getLogger(__name__)


def preview_crm_contact_sync(connection: Connection) -> dict:
    """Return contact counts and any in-flight sync for this connection."""
    adapter = get_crm_sync_adapter(connection.provider_key)
    if adapter is None:
        raise ValueError(f'CRM contact sync not supported for {connection.provider_key}')

    preview = adapter.preview_contact_sync(connection)
    active = get_active_sync_run(connection)
    out = {
        'provider_key': connection.provider_key,
        'connection_id': str(connection.id),
        'preview': preview.to_dict(),
        'active_sync': serialize_sync_run(active) if active else None,
    }
    return out


def _parse_max_records(payload: dict) -> int | None:
    raw = payload.get('max_records', payload.get('sync_limit'))
    if raw in (None, '', 'all', 'ALL'):
        return None
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def create_sync_run(
    connection: Connection,
    *,
    event_id: str | None = None,
    user,
    mode: str = SyncRunMode.FULL,
    config: dict | None = None,
) -> SyncRun:
    from apps.events.models import Event

    event = Event.objects.filter(id=event_id, workspace_id=connection.workspace_id).first() if event_id else None
    if event_id and not event:
        raise ValueError('Event not found')

    return SyncRun.objects.create(
        connection=connection,
        workspace=connection.workspace,
        event=event,
        triggered_by=user,
        provider_key=connection.provider_key,
        mode=mode,
        status=SyncRunStatus.QUEUED,
        config=dict(config or {}),
    )


def run_sync_run(sync_run_id: str) -> SyncRunResult:
    """Execute a queued sync run to completion (or until failure)."""
    sync_run = (
        SyncRun.objects.select_related('connection', 'workspace', 'event', 'triggered_by')
        .filter(id=sync_run_id)
        .first()
    )
    if not sync_run:
        raise ValueError('Sync run not found')

    connection = sync_run.connection
    if connection.status != ConnectionStatus.CONNECTED:
        sync_run.status = SyncRunStatus.FAILED
        sync_run.errors = ['Connection is not active']
        sync_run.finished_at = timezone.now()
        sync_run.save(update_fields=['status', 'errors', 'finished_at', 'updated_at'])
        return SyncRunResult(
            sync_run_id=str(sync_run.id),
            status=sync_run.status,
            errors=sync_run.errors,
        )

    adapter = get_crm_sync_adapter(connection.provider_key)
    if adapter is None:
        sync_run.status = SyncRunStatus.FAILED
        sync_run.errors = [f'No CRM sync adapter for {connection.provider_key}']
        sync_run.finished_at = timezone.now()
        sync_run.save(update_fields=['status', 'errors', 'finished_at', 'updated_at'])
        raise ValueError(sync_run.errors[0])

    sync_run.status = SyncRunStatus.RUNNING
    sync_run.started_at = timezone.now()
    sync_run.save(update_fields=['status', 'started_at', 'updated_at'])

    user = sync_run.triggered_by
    event = sync_run.event
    cursor = (sync_run.cursor or '').strip() or None
    since: datetime | None = None
    if sync_run.mode == SyncRunMode.INCREMENTAL:
        last_sync = connection.last_sync_at
        if last_sync:
            since = last_sync

    page_size = adapter.default_page_size()
    require_email = sync_run.config.get('require_email', True)
    skip_existing = bool(sync_run.config.get('skip_existing') or sync_run.config.get('only_unsynced'))
    datasets = sync_run.config.get('datasets') or ['contacts']
    max_records = sync_run.config.get('max_records')
    if max_records is not None:
        try:
            max_records = int(max_records)
        except (TypeError, ValueError):
            max_records = None
    selected_ids = sync_run.config.get('selected_ids')
    selected_set = set(str(i) for i in selected_ids) if selected_ids and isinstance(selected_ids, (list, tuple, set)) else None
    fatal_error: str | None = None
    on_upserted = adapter.build_upsert_hook(connection)

    try:
        with crm_sync_guard():
            if 'contacts' in datasets:
                while True:
                    page = adapter.fetch_contacts_page(
                        connection,
                        cursor=cursor,
                        since=since,
                        limit=page_size,
                    )
                    if page.error:
                        fatal_error = page.error
                        break

                    records = page.records
                    if selected_set is not None and records:
                        records = [
                            r for r in records
                            if str(getattr(r, 'crm_id', '') or getattr(r, 'remote_id', '') or getattr(r, 'id', '')).strip() in selected_set
                        ]

                    if max_records is not None:
                        remaining = max_records - sync_run.processed
                        if remaining <= 0:
                            break
                        records = records[:remaining]

                    if records:
                        batch_result = upsert_contacts_batch(
                            workspace_id=connection.workspace_id,
                            provider_key=connection.provider_key,
                            event=event,
                            user=user,
                            contacts=records,
                            require_email=require_email,
                            skip_existing=skip_existing,
                            on_upserted=on_upserted,
                        )
                        sync_run.processed += len(records)
                        sync_run.created_count += batch_result.created
                        sync_run.updated_count += batch_result.updated
                        sync_run.skipped_count += batch_result.skipped
                        sync_run.failed_count += batch_result.failed
                        if batch_result.errors:
                            errors = list(sync_run.errors or [])
                            errors.extend(batch_result.errors)
                            sync_run.errors = errors[:50]

                    cursor = page.next_cursor
                    sync_run.cursor = cursor or ''
                    sync_run.save(
                        update_fields=[
                            'cursor',
                            'processed',
                            'created_count',
                            'updated_count',
                            'skipped_count',
                            'failed_count',
                            'errors',
                            'updated_at',
                        ],
                    )

                    if max_records is not None and sync_run.processed >= max_records:
                        break

                    if not page.has_more:
                        break

            if connection.provider_key == 'hubspot' and 'meetings' in datasets:
                try:
                    from apps.integrations.services import hubspot_service
                    from apps.integrations.services.credential_resolver import resolve_hubspot_auth
                    integration = resolve_hubspot_auth(connection.workspace_id)
                    if integration:
                        access_token, _ = hubspot_service.get_valid_access_token(integration)
                        if access_token:
                            # Same window the HubSpot meetings calendar loads.
                            now = timezone.now()
                            rows, meetings_err = hubspot_service.fetch_all_hubspot_meeting_rows(
                                access_token,
                                now - timedelta(days=62),
                                now + timedelta(days=186),
                            )
                            if meetings_err:
                                logger.warning('HubSpot meeting fetch failed in engine: %s', meetings_err)
                            if rows:
                                hubspot_service.sync_hubspot_meeting_rows_to_demo_bookings(
                                    integration,
                                    user,
                                    access_token,
                                    rows,
                                )
                except Exception as m_exc:
                    logger.warning('HubSpot meeting sync failed in engine: %s', m_exc)
    except Exception as exc:
        logger.exception('CRM sync run failed id=%s', sync_run_id)
        fatal_error = str(exc)

    finished = timezone.now()
    if fatal_error:
        sync_run.status = (
            SyncRunStatus.PARTIAL if sync_run.processed > 0 else SyncRunStatus.FAILED
        )
        errors = list(sync_run.errors or [])
        errors.append(fatal_error[:2000])
        sync_run.errors = errors[:50]
        connection.last_error = fatal_error[:2000]
        connection.save(update_fields=['last_error', 'updated_at'])
    else:
        sync_run.status = SyncRunStatus.COMPLETED
        connection.last_sync_at = finished
        connection.last_error = ''
        connection.save(update_fields=['last_sync_at', 'last_error', 'updated_at'])

    sync_run.finished_at = finished
    sync_run.save(update_fields=['status', 'errors', 'finished_at', 'updated_at'])

    dispatch_next_queued_sync(connection.id)

    return SyncRunResult(
        sync_run_id=str(sync_run.id),
        status=sync_run.status,
        created=sync_run.created_count,
        updated=sync_run.updated_count,
        skipped=sync_run.skipped_count,
        failed=sync_run.failed_count,
        processed=sync_run.processed,
        errors=list(sync_run.errors or []),
    )


def start_crm_contact_sync(
    connection: Connection,
    user,
    body: dict | None = None,
    *,
    queue: bool = False,
) -> dict:
    """
    Start a CRM contact sync for providers with a registered adapter.

    Returns sync run payload; queues Celery when queue=True.
    """
    if not supports_crm_contact_sync(connection.provider_key):
        raise ValueError(f'CRM contact sync not supported for {connection.provider_key}')

    payload = dict(body or {})
    event_id = (payload.get('event_id') or '').strip()
    if not event_id and connection.provider_key != 'hubspot':
        raise ValueError('event_id is required')

    sync_mode = payload.get('sync_mode') or payload.get('mode') or ('incremental' if payload.get('incremental') else 'full')
    only_unsynced = bool(payload.get('only_unsynced') or payload.get('skip_existing') or sync_mode == 'only_unsynced')
    is_incremental = bool(payload.get('incremental') or sync_mode == 'incremental')
    mode = SyncRunMode.INCREMENTAL if is_incremental else SyncRunMode.FULL
    datasets = payload.get('datasets') or ['contacts']

    require_email_defaults = {
        'hubspot': True,
        'pipedrive': False,
        'salesforce': False,
    }
    max_records = _parse_max_records(payload)
    total_target = payload.get('total_target')
    selected_ids = payload.get('selected_ids') or payload.get('selected_contact_ids')
    config = {
        'use_for_auto_sync': bool(payload.get('use_for_auto_sync')),
        'require_email': payload.get(
            'require_email',
            require_email_defaults.get(connection.provider_key, True),
        ),
        'max_records': max_records,
        'total_target': total_target,
        'skip_existing': only_unsynced,
        'only_unsynced': only_unsynced,
        'sync_mode': sync_mode,
        'datasets': datasets,
        'selected_ids': selected_ids,
    }

    active = get_active_sync_run(connection)
    if active and active.status == SyncRunStatus.RUNNING:
        # Same CRM already syncing — new run stays queued until current job finishes.
        pass

    sync_run = create_sync_run(
        connection,
        event_id=event_id,
        user=user,
        mode=mode,
        config=config,
    )

    if connection.provider_key == 'hubspot' and config.get('use_for_auto_sync'):
        from apps.events.models import Event
        from apps.integrations.services.credential_resolver import set_hubspot_default_sync_event

        event = Event.objects.filter(id=event_id, workspace_id=connection.workspace_id).first()
        if event:
            set_hubspot_default_sync_event(connection, event)

    if queue:
        dispatched = dispatch_sync_run_if_idle(str(sync_run.id))
        result = serialize_sync_run(sync_run)
        if not dispatched:
            result['status'] = SyncRunStatus.QUEUED
            result['queue_position'] = get_queue_position(sync_run)
            result['message'] = (
                f'Sync queued (position {result["queue_position"]}) — '
                f'another {connection.provider_key} sync is already running.'
                if result['queue_position'] and result['queue_position'] > 1
                else 'Sync queued — waiting for the current job to finish.'
            )
        else:
            result['status'] = SyncRunStatus.QUEUED
            result['message'] = 'Sync started in the background.'
        return result

    run_result = run_sync_run(str(sync_run.id))

    sync_run.refresh_from_db()
    out = serialize_sync_run(sync_run)
    out.update(run_result.to_dict())
    return out


def list_workspace_active_sync_runs(workspace_id) -> list[dict]:
    runs = list_active_sync_runs_for_workspace(workspace_id)
    return [serialize_sync_run(run) for run in runs]
