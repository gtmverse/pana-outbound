"""Handlers for demo booking notification events."""
from apps.notifications.handlers.mentions import format_mentioned_names
from apps.notifications.services import create_notification, bulk_create_notifications


def _get_workspace_admins(workspace):
    from apps.workspaces.models import WorkspaceMembership
    return [
        m.user for m in WorkspaceMembership.objects.filter(
            workspace=workspace,
            is_active=True,
            role__in=['admin'],
            user__isnull=False,
        ).select_related('user')
    ]


def handle_demo_booking_created(event):
    """demo_booking.created — notify rep + workspace admins."""
    from apps.leads.models import DemoBooking
    from apps.users.models import User

    p = event.payload
    booking = DemoBooking.objects.get(id=p['booking_id'])
    actor = User.objects.filter(id=p.get('actor_id')).first()
    name = p.get('lead_name', '') or str(booking.id)

    recipients = set()
    if booking.rep_id:
        recipients.add(booking.rep_id)

    admins = _get_workspace_admins(event.workspace)
    for admin in admins:
        recipients.add(admin.id)

    users = User.objects.filter(id__in=recipients)

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=list(users),
        actor=actor,
        category='demo_booking',
        verb='created',
        title=f'New demo booking: {name}',
        target_type='demo_booking',
        target_id=booking.id,
        target_url=p.get('target_url', '/demo-bookings'),
        idempotency_key_template=f'demo.created:{booking.id}:{{recipient_id}}',
        source_event=event,
    )


def handle_demo_booking_status_changed(event):
    """demo_booking.status_changed — notify the rep."""
    from apps.leads.models import DemoBooking
    from apps.users.models import User

    p = event.payload
    booking = DemoBooking.objects.get(id=p['booking_id'])
    new_status = p.get('new_status', booking.status)
    actor = User.objects.filter(id=p.get('actor_id')).first()
    name = p.get('lead_name', '') or str(booking.id)

    if not booking.rep_id:
        return

    rep = User.objects.filter(id=booking.rep_id).first()
    if not rep:
        return

    create_notification(
        workspace=event.workspace,
        recipient=rep,
        actor=actor,
        category='demo_booking',
        verb='status_changed',
        title=f'Demo booking {new_status}: {name}',
        target_type='demo_booking',
        target_id=booking.id,
        target_url=p.get('target_url', '/demo-bookings'),
        idempotency_key=f'demo.status:{booking.id}:{new_status}',
        group_key=f'demo.status:{booking.id}',
        source_event=event,
    )


def handle_demo_booking_note_mentioned(event):
    """demo_booking.note_mentioned — notify mentioned workspace members."""
    from apps.users.models import User

    p = event.payload or {}
    mentioned_ids = p.get('mentioned_user_ids') or []
    if not mentioned_ids:
        return

    actor = User.objects.filter(id=p.get('actor_id')).first()
    recipients = list(User.objects.filter(id__in=mentioned_ids))
    if not recipients:
        return

    lead_name = p.get('lead_name') or 'a demo booking'
    actor_name = (actor.name or actor.email) if actor else 'Someone'
    mentioned_names = format_mentioned_names(recipients)
    preview = p.get('body_preview') or ''
    booking_id = p.get('booking_id')

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=recipients,
        actor=actor,
        category='demo_booking',
        verb='mentioned_you',
        title=f'{actor_name} mentioned you on demo {lead_name}',
        channel_title=f'{actor_name} mentioned {mentioned_names} on demo {lead_name}',
        description=preview,
        target_type='demo_booking',
        target_id=booking_id,
        target_url=p.get(
            'target_url',
            f'/demo-bookings/{booking_id}' if booking_id else '/demo-bookings',
        ),
        idempotency_key_template=(
            f'demo_booking.note_mentioned:{p.get("note_id")}:{{recipient_id}}'
        ),
        source_event=event,
    )
