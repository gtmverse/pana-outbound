"""Connection row helpers."""

from __future__ import annotations

from django.utils import timezone

from apps.integrations.models import Connection, ConnectionStatus


def _upsert(workspace_id, provider_key, *, auth_type, external_account_id, created_by,
            credentials, config=None, scopes=None, expires_at=None, status=ConnectionStatus.CONNECTED):
    defaults = {
        'auth_type': auth_type,
        'credentials': credentials,
        'config': config or {},
        'scopes': scopes or [],
        'status': status,
        'expires_at': expires_at,
        'last_error': '',
        'created_by': created_by,
    }
    conn, _ = Connection.objects.update_or_create(
        workspace_id=workspace_id,
        provider_key=provider_key,
        external_account_id=external_account_id or '',
        defaults=defaults,
    )
    return conn


def upsert_connection(
    workspace_id,
    provider_key,
    *,
    auth_type,
    external_account_id='',
    created_by=None,
    credentials,
    config=None,
    scopes=None,
    expires_at=None,
    status=ConnectionStatus.CONNECTED,
) -> Connection:
    """Create or update a Connection row."""
    return _upsert(
        workspace_id,
        provider_key,
        auth_type=auth_type,
        external_account_id=external_account_id,
        created_by=created_by,
        credentials=credentials,
        config=config,
        scopes=scopes,
        expires_at=expires_at,
        status=status,
    )


def sync_connection_from_legacy(provider_key: str, workspace_id, user, **kwargs):
    """Legacy sync removed in Phase 12 — connections are created by connectors directly."""
    return None


def mark_disconnected(connection: Connection):
    connection.status = ConnectionStatus.DISCONNECTED
    connection.updated_at = timezone.now()
    connection.save(update_fields=['status', 'updated_at'])
