"""Process RevenueCat webhook payloads and update workspaces."""

from __future__ import annotations

import logging

from apps.billing.models import RevenueCatWebhookEvent
from apps.billing.services.revenuecat_service import (
    app_user_id_candidates,
    resolve_workspace_for_app_user_id,
    sync_workspace_from_revenuecat_event,
)

logger = logging.getLogger(__name__)


def handle_revenuecat_event(payload: dict) -> None:
    """
    Idempotently process a RevenueCat webhook body.

    Expected shape:
      { "api_version": "1.0", "event": { "id": "...", "type": "...", ... } }
    """
    if not isinstance(payload, dict):
        return

    event = payload.get('event')
    if not isinstance(event, dict):
        logger.warning('revenuecat webhook missing event object')
        return

    event_id = (event.get('id') or '').strip()
    event_type = (event.get('type') or '').strip()
    if not event_id:
        logger.warning('revenuecat webhook missing event id')
        return

    _, created = RevenueCatWebhookEvent.objects.get_or_create(
        id=event_id,
        defaults={'event_type': event_type or 'unknown'},
    )
    if not created:
        return

    app_user_ids = app_user_id_candidates(event)
    try:
        workspace = None
        for app_user_id in app_user_ids:
            workspace = resolve_workspace_for_app_user_id(app_user_id)
            if workspace:
                break
        if not workspace:
            logger.info(
                'revenuecat webhook: no workspace for app_user_id=%s type=%s',
                app_user_ids[0] if app_user_ids else '',
                event_type,
            )
            return
        disposition = sync_workspace_from_revenuecat_event(workspace, event)
        logger.info(
            'revenuecat webhook: %s type=%s workspace=%s',
            disposition,
            event_type,
            workspace.id,
        )
    except Exception:
        RevenueCatWebhookEvent.objects.filter(pk=event_id).delete()
        raise
