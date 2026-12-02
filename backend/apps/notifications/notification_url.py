"""Build absolute app URLs for notification emails (mirrors frontend notificationTargetPath)."""
from __future__ import annotations

from typing import Optional
from uuid import UUID

from django.conf import settings


def _app_base(workspace=None) -> str:
    if workspace is not None:
        from common.frontend_origin import origin_for_workspace

        return origin_for_workspace(workspace)
    return (getattr(settings, 'APP_DOMAIN', None) or 'http://localhost:3000').rstrip('/')


def _workspace_path(workspace_id, path: str) -> str:
    path = path if path.startswith('/') else f'/{path}'
    return f'/w/{workspace_id}{path}'


def _normalize_workspace_url(workspace_id, url: str) -> str:
    if not url.startswith('/'):
        url = f'/{url}'

    if url in ('/team', '/workspace/team'):
        return _workspace_path(workspace_id, '/settings/team')

    prefix = f'/w/{workspace_id}'
    if url.startswith(prefix):
        return url

    # Links stored before the route move (/events/<workspace>/...).
    legacy = f'/events/{workspace_id}'
    if url.startswith(legacy):
        return f'{prefix}{url[len(legacy):]}'

    return _workspace_path(workspace_id, url)


def build_notification_action_url(
    *,
    workspace_id,
    category: str = '',
    target_type: str = '',
    target_id: Optional[UUID] = None,
    target_url: str = '',
    workspace=None,
) -> str:
    """
    Return a full https URL for the primary CTA in notification emails.

    Pass the workspace so the link opens the product it belongs to; without it
    the link uses APP_DOMAIN.
    """
    base = _app_base(workspace)
    ws = str(workspace_id)
    tid = str(target_id) if target_id else None

    if category == 'task':
        suffix = f'/tasks?taskId={tid}' if tid else '/tasks'
        return f'{base}{_workspace_path(ws, suffix)}'

    if category == 'lead' and tid:
        return f'{base}{_workspace_path(ws, f"/leads/{tid}")}'

    if category == 'demo_booking':
        if tid:
            return f'{base}{_workspace_path(ws, f"/demo-bookings/{tid}")}'
        return f'{base}{_workspace_path(ws, "/demo-bookings")}'

    if target_url:
        if target_url.startswith('http://') or target_url.startswith('https://'):
            return target_url
        return f'{base}{_normalize_workspace_url(ws, target_url)}'

    if target_type and tid:
        mapping = {
            'lead': f'/leads/{tid}',
            'demo_booking': f'/demo-bookings/{tid}',
            'task': f'/tasks?taskId={tid}',
            'whatsapp_campaign': f'/whatsapp-campaigns/{tid}',
        }
        rel = mapping.get(target_type)
        if rel:
            return f'{base}{_workspace_path(ws, rel)}'

    if category == 'admin':
        return f'{base}{_workspace_path(ws, "/settings/team")}'

    return f'{base}{_workspace_path(ws, "/home")}'


def build_notification_settings_url(workspace_id, *, workspace=None) -> str:
    return f'{_app_base(workspace)}{_workspace_path(workspace_id, "/settings/notifications")}'


def build_workspace_app_url(workspace, path: str) -> str:
    """Absolute URL to `path` inside the workspace, on its own product origin."""
    return f'{_app_base(workspace)}{_workspace_path(workspace.id, path)}'
