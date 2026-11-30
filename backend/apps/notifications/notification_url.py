"""Build absolute app URLs for notification emails (mirrors frontend notificationTargetPath)."""
from __future__ import annotations

import re
from typing import Optional
from uuid import UUID

from django.conf import settings


_EVENT_ID_FROM_URL = re.compile(
    r'^/events/(?:[0-9a-fA-F-]{36}/)?([0-9a-fA-F-]{36})(?:$|/|\?|#)'
)


def _app_base(workspace=None) -> str:
    if workspace is not None:
        from common.frontend_origin import origin_for_workspace

        return origin_for_workspace(workspace)
    return (getattr(settings, 'APP_DOMAIN', None) or 'http://localhost:3000').rstrip('/')


def _workspace_path(workspace_id, path: str) -> str:
    path = path if path.startswith('/') else f'/{path}'
    return f'/events/{workspace_id}{path}'


def _normalize_workspace_url(workspace_id, url: str) -> str:
    if not url.startswith('/'):
        url = f'/{url}'

    if url in ('/team', '/workspace/team'):
        return _workspace_path(workspace_id, '/settings/team')

    if url == '/events':
        return _workspace_path(workspace_id, '/events')

    prefix = f'/events/{workspace_id}'
    if url.startswith(prefix):
        return url

    if url.startswith('/events'):
        return f'/events/{workspace_id}{url[len("/events"):]}'

    return _workspace_path(workspace_id, url)


def _extract_event_id_from_target_url(url: Optional[str]) -> Optional[str]:
    if not url:
        return None
    match = _EVENT_ID_FROM_URL.match(url)
    return match.group(1) if match else None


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

    Pass the workspace so the link opens the product it belongs to (Pana Outbound
    or Pana Olai); without it the link uses the Events origin.
    """
    base = _app_base(workspace)
    ws = str(workspace_id)
    tid = str(target_id) if target_id else None

    if category == 'event' and tid:
        return f'{base}{_workspace_path(ws, f"/{tid}")}'

    if category == 'task':
        event_id = _extract_event_id_from_target_url(target_url)
        if event_id:
            suffix = f'/{event_id}?tab=tasks'
            if tid:
                suffix += f'&taskId={tid}'
            return f'{base}{_workspace_path(ws, suffix)}'
        return f'{base}{_workspace_path(ws, "/dashboard")}'

    if category == 'lead' and tid:
        if target_type == 'lead_card_scan_batch':
            return f'{base}{_workspace_path(ws, f"/leads?cardScanBatch={tid}")}'
        return f'{base}{_workspace_path(ws, f"/leads/{tid}")}'

    if category == 'expense' and tid:
        if target_type == 'budget':
            return f'{base}{_workspace_path(ws, f"/expenses/budgets/{tid}")}'
        return f'{base}{_workspace_path(ws, f"/expenses/{tid}")}'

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
            'event': f'/{tid}',
            'lead': f'/leads/{tid}',
            'expense': f'/expenses/{tid}',
            'budget': f'/expenses/budgets/{tid}',
            'demo_booking': f'/demo-bookings/{tid}',
            'task': '/dashboard',
        }
        rel = mapping.get(target_type)
        if rel:
            return f'{base}{_workspace_path(ws, rel)}'

    if category == 'admin':
        return f'{base}{_workspace_path(ws, "/settings/team")}'

    return f'{base}{_workspace_path(ws, "/dashboard")}'


def build_notification_settings_url(workspace_id, *, workspace=None) -> str:
    return f'{_app_base(workspace)}{_workspace_path(workspace_id, "/settings/notifications")}'


def build_workspace_app_url(workspace, path: str) -> str:
    """Absolute URL to `path` inside the workspace, on its own product (Events or Olai)."""
    return f'{_app_base(workspace)}{_workspace_path(workspace.id, path)}'
