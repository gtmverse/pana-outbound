"""Normalize and validate per-form settings JSON."""

from __future__ import annotations

import uuid

from apps.events.models.event import Event
from apps.leads.services.lead_status_service import validate_lead_status_slug

TRANSPARENT_VALUE = 'transparent'


def settings_bool(settings: dict | None, key: str, default: bool = False) -> bool:
    if not settings:
        return default
    val = settings.get(key)
    if val is None:
        return default
    if isinstance(val, bool):
        return val
    if isinstance(val, str):
        return val.strip().lower() in ('1', 'true', 'yes', 'on')
    return bool(val)


def confetti_enabled(settings: dict | None) -> bool:
    """Default on for existing forms without the key."""
    return settings_bool(settings, 'confetti_enabled', default=True)


def validate_form_settings(value: dict, workspace_id) -> dict:
    if not isinstance(value, dict):
        return value or {}

    out = dict(value)

    event_id = out.get('default_event_id')
    if event_id in (None, '', 'none', 'null'):
        out['default_event_id'] = None
    elif event_id:
        try:
            eid = uuid.UUID(str(event_id))
        except (TypeError, ValueError) as exc:
            raise ValueError('default_event_id must be a valid UUID.') from exc
        if not Event.objects.filter(id=eid, workspace_id=workspace_id).exists():
            raise ValueError('default_event_id does not belong to this workspace.')
        out['default_event_id'] = str(eid)

    status = out.get('default_lead_status')
    if status in (None, '', 'none', 'null'):
        out['default_lead_status'] = None
    elif status:
        out['default_lead_status'] = validate_lead_status_slug(
            workspace_id,
            str(status).strip(),
        )

    if 'auto_convert_to_lead' in out:
        out['auto_convert_to_lead'] = settings_bool(out, 'auto_convert_to_lead', default=False)
    if 'confetti_enabled' in out:
        out['confetti_enabled'] = settings_bool(out, 'confetti_enabled', default=True)

    action = out.get('post_submit_action')
    if action is not None:
        if action not in ('thank_you', 'redirect'):
            raise ValueError('post_submit_action must be thank_you or redirect.')

    target = out.get('redirect_target')
    if target is not None:
        if target not in ('same_tab', 'new_tab'):
            raise ValueError('redirect_target must be same_tab or new_tab.')

    for bg_key in ('background_color', 'form_bg_color'):
        raw = out.get(bg_key)
        if raw is not None and str(raw).strip().lower() == TRANSPARENT_VALUE:
            out[bg_key] = TRANSPARENT_VALUE

    return out
