"""Handlers for outbound (autopilot / reply agent) notification events."""
from apps.notifications.handlers.lead import _get_workspace_admins
from apps.notifications.services import bulk_create_notifications

_INTENT_TITLES = {
    'interested': '{name} is interested',
    'meeting': '{name} wants to meet',
}


def handle_outbound_hot_reply(event):
    """outbound.hot_reply — a prospect replied with interest; notify admins."""
    p = event.payload
    name = p.get('display_name') or 'A prospect'
    company = p.get('company') or ''
    if company:
        name = f'{name} ({company})'
    title = _INTENT_TITLES.get(p.get('intent'), '{name} replied').format(name=name)
    action = p.get('action') or ''
    if action == 'auto_replied':
        description = f"{p.get('summary') or ''} The AI already replied.".strip()
    elif action == 'draft_ready':
        description = f"{p.get('summary') or ''} A reply draft is waiting for you.".strip()
    else:
        description = p.get('summary') or ''
    card = {'Prospect': name, 'Summary': p.get('summary') or '', 'Status': action.replace('_', ' ')}
    bulk_create_notifications(
        workspace=event.workspace,
        recipients=_get_workspace_admins(event.workspace),
        category='lead',
        verb='replied',
        title=title,
        description=description,
        target_type='lead',
        target_id=p.get('lead_id') or None,
        target_url=p.get('target_url', ''),
        idempotency_key_template=f"outbound.hot_reply:{p.get('triage_id')}:{{recipient_id}}",
        source_event=event,
        slack_blocks_data=card,
        teams_card_data=card,
    )
