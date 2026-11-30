"""Handlers for admin/workspace notification events."""
from apps.notifications.services import create_notification, bulk_create_notifications


def _get_workspace_admins(workspace):
    from apps.workspaces.models import WorkspaceMembership
    return [
        m.user for m in WorkspaceMembership.objects.filter(
            workspace=workspace,
            is_active=True,
            role='admin',
            user__isnull=False,
        ).select_related('user')
    ]


def handle_member_joined(event):
    """admin.member_joined — notify workspace admins."""
    from apps.users.models import User

    p = event.payload
    joined_user = User.objects.filter(id=p.get('user_id')).first()
    if not joined_user:
        return

    name = joined_user.name or joined_user.email
    admins = _get_workspace_admins(event.workspace)

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=admins,
        actor=joined_user,
        category='admin',
        verb='member_joined',
        title=f'{name} joined the workspace',
        target_type='workspace',
        target_url=p.get('target_url', f'/events/{event.workspace_id}/settings/team'),
        idempotency_key_template=f'member.joined:{joined_user.id}:{event.workspace_id}:{{recipient_id}}',
        source_event=event,
    )


def handle_role_changed(event):
    """admin.role_changed — notify workspace admins + the affected user."""
    from apps.users.models import User

    p = event.payload
    affected_user = User.objects.filter(id=p.get('user_id')).first()
    actor = User.objects.filter(id=p.get('actor_id')).first()
    new_role = p.get('new_role', '')
    if not affected_user:
        return

    name = affected_user.name or affected_user.email
    admins = _get_workspace_admins(event.workspace)

    recipients_set = {a.id for a in admins}
    recipients_set.add(affected_user.id)
    all_recipients = User.objects.filter(id__in=recipients_set)

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=list(all_recipients),
        actor=actor,
        category='admin',
        verb='role_changed',
        title=f"{name}'s role changed to {new_role}",
        target_type='workspace',
        target_url=p.get('target_url', f'/events/{event.workspace_id}/settings/team'),
        idempotency_key_template=f'member.role:{affected_user.id}:{event.workspace_id}:{new_role}:{{recipient_id}}',
        source_event=event,
    )
