"""Handlers for event notification events."""
from apps.notifications.handlers.mentions import format_mentioned_names
from apps.notifications.services import bulk_create_notifications


def _get_workspace_event_managers(workspace):
    from apps.workspaces.models import WorkspaceMembership
    return [
        m.user for m in WorkspaceMembership.objects.filter(
            workspace=workspace,
            is_active=True,
            role__in=['admin', 'event_manager'],
            user__isnull=False,
        ).select_related('user')
    ]


def _get_all_workspace_members(workspace):
    from apps.workspaces.models import WorkspaceMembership
    return [
        m.user for m in WorkspaceMembership.objects.filter(
            workspace=workspace,
            is_active=True,
            user__isnull=False,
        ).select_related('user')
    ]


def handle_event_updated(event):
    """event.updated — notify event managers."""
    from apps.events.models import Event
    from apps.users.models import User

    p = event.payload
    ev = Event.objects.get(id=p['event_id'])
    actor = User.objects.filter(id=p.get('actor_id')).first()

    managers = _get_workspace_event_managers(event.workspace)

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=managers,
        actor=actor,
        category='event',
        verb='updated',
        title=f'Event updated: {ev.name}',
        description=p.get('description', ''),
        target_type='event',
        target_id=ev.id,
        target_url=p.get('target_url', f'/events/{ev.id}'),
        idempotency_key_template=f'event.updated:{ev.id}:{{recipient_id}}',
        group_key=f'event.updated:{ev.id}',
        source_event=event,
    )


def handle_event_cancelled(event):
    """event.cancelled — notify all workspace members."""
    from apps.events.models import Event
    from apps.users.models import User

    p = event.payload
    ev = Event.objects.get(id=p['event_id'])
    actor = User.objects.filter(id=p.get('actor_id')).first()

    members = _get_all_workspace_members(event.workspace)

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=members,
        actor=actor,
        category='event',
        verb='cancelled',
        title=f'Event cancelled: {ev.name}',
        target_type='event',
        target_id=ev.id,
        target_url=p.get('target_url', f'/events/{ev.id}'),
        idempotency_key_template=f'event.cancelled:{ev.id}:{{recipient_id}}',
        source_event=event,
    )


def handle_ticket_order_paid(event):
    """event.ticket_order_paid — a ticket order or booth booking was paid; notify event managers."""
    from apps.events.models import Event

    p = event.payload
    ev = Event.objects.filter(id=p['event_id']).first()
    if ev is None:
        return
    if p.get('kind') == 'booth':
        title = f"Booth booked: {p.get('company_name') or p.get('buyer_name')} at {ev.name}"
        description = f"{p.get('package_name') or 'Booth'} · {p.get('total', '')} · order {p.get('order_number', '')}"
        group_key = ''
    else:
        count = int(p.get('ticket_count') or 0)
        title = f"New ticket order for {ev.name}"
        description = (
            f"{p.get('buyer_name', '')} bought {count} ticket{'s' if count != 1 else ''}"
            f" · {p.get('total', '')} · order {p.get('order_number', '')}"
        )
        # Busy sales collapse into one unread item per event.
        group_key = f'event.ticket_sales:{ev.id}'

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=_get_workspace_event_managers(event.workspace),
        category='event',
        verb='ticket_order_paid',
        title=title,
        description=description,
        target_type='event',
        target_id=ev.id,
        target_url=p.get('target_url', f'/events/{ev.id}'),
        idempotency_key_template=f"event.ticket_order_paid:{p.get('order_id')}:{{recipient_id}}",
        group_key=group_key,
        source_event=event,
    )


def handle_refund_requested(event):
    """event.refund_requested — an attendee asked for a refund; notify event managers."""
    from apps.events.models import Event

    p = event.payload
    ev = Event.objects.filter(id=p['event_id']).first()
    if ev is None:
        return
    reason = (p.get('reason') or '').strip()
    bulk_create_notifications(
        workspace=event.workspace,
        recipients=_get_workspace_event_managers(event.workspace),
        category='event',
        verb='refund_requested',
        title=f"Refund requested for {ev.name}",
        description=f"{p.get('holder_name', '')} · order {p.get('order_number', '')}" + (f" · “{reason}”" if reason else ''),
        target_type='event',
        target_id=ev.id,
        target_url=p.get('target_url', f'/events/{ev.id}'),
        idempotency_key_template=f"event.refund_requested:{p.get('refund_request_id')}:{{recipient_id}}",
        source_event=event,
    )


def handle_event_note_mentioned(event):
    """event.note_mentioned — notify mentioned workspace members."""
    from apps.users.models import User

    p = event.payload or {}
    mentioned_ids = p.get('mentioned_user_ids') or []
    if not mentioned_ids:
        return

    actor = User.objects.filter(id=p.get('actor_id')).first()
    recipients = list(User.objects.filter(id__in=mentioned_ids))
    if not recipients:
        return

    event_name = p.get('event_name') or 'an event'
    actor_name = (actor.name or actor.email) if actor else 'Someone'
    mentioned_names = format_mentioned_names(recipients)
    preview = p.get('body_preview') or ''

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=recipients,
        actor=actor,
        category='event',
        verb='mentioned_you',
        title=f'{actor_name} mentioned you on event {event_name}',
        channel_title=f'{actor_name} mentioned {mentioned_names} on event {event_name}',
        description=preview,
        target_type='event',
        target_id=p.get('event_id'),
        target_url=p.get('target_url', f"/events/{p.get('event_id')}"),
        idempotency_key_template=(
            f"event.note_mentioned:{p.get('note_id')}:{{recipient_id}}"
        ),
        source_event=event,
    )

