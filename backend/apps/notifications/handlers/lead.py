"""Handlers for lead notification events."""
from apps.notifications.handlers.mentions import format_mentioned_names
from apps.notifications.services import create_notification, bulk_create_notifications


def _get_workspace_admins(workspace):
    """Return active admin/event_manager users in a workspace."""
    from apps.workspaces.models import WorkspaceMembership
    return [
        m.user for m in WorkspaceMembership.objects.filter(
            workspace=workspace,
            is_active=True,
            role__in=['admin', 'event_manager'],
            user__isnull=False,
        ).select_related('user')
    ]


_PLACEHOLDER_NAMES = {'', 'unknown'}


def _lead_card_name(lead, fallback=''):
    """
    The lead's name for the channel card: the lead's own name before the
    linked person's, skipping placeholders like "Unknown" (a person created
    from a badge scan before the name was read).
    """
    candidates = [
        lead.display_name,
        f'{lead.first_name or ""} {lead.last_name or ""}',
        lead.person.full_name if lead.person else '',
        fallback,
    ]
    for name in candidates:
        name = (name or '').strip()
        if name.lower() not in _PLACEHOLDER_NAMES:
            return name
    return ''


def handle_lead_created(event):
    """lead.created — notify workspace admins."""
    from apps.leads.models import Lead
    from apps.users.models import User

    p = event.payload
    lead = Lead.objects.select_related('person', 'captured_by').get(id=p['lead_id'])
    workspace = event.workspace
    actor = User.objects.filter(id=p.get('actor_id')).first()
    display_name = p.get('display_name') or (lead.person.full_name if lead.person else str(lead.id))

    admins = _get_workspace_admins(workspace)

    # Same field the Contacts table and the lead-created email show, rendered the
    # same way they render a user: name, falling back to email.
    captured_by = lead.captured_by
    captured_by_name = (captured_by.name or captured_by.email) if captured_by else ''

    card_data = {
        'Name': _lead_card_name(lead, fallback=p.get('display_name') or ''),
        'Email': lead.email or (lead.person.primary_email if lead.person else ''),
        'LinkedIn': lead.linkedin_url or (lead.person.linkedin_url if lead.person else ''),
        'Event Name': lead.event_name or (lead.event.name if lead.event else ''),
        'Company Name': lead.company or (lead.person.current_company if lead.person else ''),
        'Interest Level': lead.get_event_interest_level_display() if lead.event_interest_level else '',
        'Source': lead.get_source_display() if lead.source else '',
        'Captured by': captured_by_name,
        'Notes': lead.notes or '',
    }

    bulk_create_notifications(
        workspace=workspace,
        recipients=admins,
        actor=actor,
        category='lead',
        verb='created',
        title=f'New lead captured: {display_name}',
        target_type='lead',
        target_id=lead.id,
        target_url=p.get(
            'target_url',
            f'/events/{event.workspace_id}/leads/{lead.slug or lead.id}',
        ),
        idempotency_key_template=f'lead.created:{lead.id}:{{recipient_id}}',
        source_event=event,
        slack_blocks_data=card_data,
        teams_card_data=card_data,
    )


def _lead_for_event(lead_id):
    from apps.leads.models import Lead

    return (
        Lead.objects.select_related('person', 'event', 'workspace', 'assigned_to')
        .filter(id=lead_id)
        .first()
    )


def handle_lead_assigned(event):
    """lead.assigned — notify the assigned user (push, in-app, email)."""
    from apps.notifications.lead_notifications import (
        lead_assigned_content,
        lead_notifications_enabled,
        lead_path,
    )
    from apps.notifications.services import EMAIL_MODE_PREFERENCE
    from apps.users.models import User

    p = event.payload
    lead = _lead_for_event(p['lead_id'])
    if lead is None or not lead_notifications_enabled(event.workspace):
        return
    if str(lead.assigned_to_id or '') != str(p['assigned_to_id']):
        # Reassigned again before this was sent: only the current assignee hears.
        return
    assigned_to = User.objects.get(id=p['assigned_to_id'])
    actor = User.objects.filter(id=p.get('actor_id')).first()
    content = lead_assigned_content(
        lead=lead, workspace=event.workspace, recipient=assigned_to, actor=actor,
    )

    create_notification(
        workspace=event.workspace,
        recipient=assigned_to,
        actor=actor,
        category='lead',
        verb='assigned_to_you',
        title=content['title'],
        description=content['description'],
        target_type='lead',
        target_id=lead.id,
        target_url=lead_path(lead),
        # Per assignment: a lead reassigned back to someone notifies them again.
        idempotency_key=f'lead.assigned:{lead.id}:{assigned_to.id}:{event.id}',
        source_event=event,
        channel_title=content['channel_title'],
        push_title=content['push_title'],
        push_body=content['push_body'],
        email_mode=EMAIL_MODE_PREFERENCE,  # only when the user ticked Leads → Email
        email_message=content['email'],
    )


def handle_lead_follow_up_scheduled(event):
    """
    lead.follow_up_scheduled — tell the assignee.

    Scheduled by someone else: push, in-app and email. Scheduled by the
    assignee: push and in-app only.
    """
    from apps.notifications.lead_notifications import (
        follow_up_scheduled_content,
        lead_notifications_enabled,
        lead_path,
    )
    from apps.notifications.services import EMAIL_MODE_NEVER, EMAIL_MODE_PREFERENCE
    from apps.users.models import User

    p = event.payload
    lead = _lead_for_event(p['lead_id'])
    if lead is None or not lead.next_follow_up_date or not lead.assigned_to_id:
        return
    if p.get('follow_up_at') and lead.next_follow_up_date.isoformat() != p['follow_up_at']:
        return  # rescheduled again since: that change sends its own notification
    if not lead_notifications_enabled(event.workspace):
        return

    recipient = lead.assigned_to
    actor = User.objects.filter(id=p.get('actor_id')).first() if p.get('actor_id') else None
    content = follow_up_scheduled_content(
        lead=lead, workspace=event.workspace, recipient=recipient, actor=actor,
    )
    by_self = actor is not None and actor.pk == recipient.pk

    create_notification(
        workspace=event.workspace,
        recipient=recipient,
        actor=actor,
        category='lead',
        verb='follow_up_scheduled',
        title=content['title'],
        description=content['description'],
        target_type='lead',
        target_id=lead.id,
        target_url=lead_path(lead),
        idempotency_key=f'lead.follow_up_scheduled:{event.id}:{recipient.id}',
        source_event=event,
        skip_slack=True,
        skip_teams=True,
        notify_actor=True,
        push_title=content['push_title'],
        push_body=content['push_body'],
        # Email follows the user's Leads email setting; never for their own action.
        email_mode=EMAIL_MODE_NEVER if by_self else EMAIL_MODE_PREFERENCE,
        email_message=content['email'],
    )


def handle_lead_status_changed(event):
    """lead.status_changed — notify assigned user."""
    from apps.leads.models import Lead
    from apps.users.models import User

    p = event.payload
    lead = Lead.objects.select_related('person').get(id=p['lead_id'])
    new_status = p.get('new_status', '')
    actor = User.objects.filter(id=p.get('actor_id')).first()
    display_name = p.get('display_name') or (lead.person.full_name if lead.person else str(lead.id))

    if not lead.assigned_to_id:
        return

    assigned_to = User.objects.filter(id=lead.assigned_to_id).first()
    if not assigned_to:
        return

    create_notification(
        workspace=event.workspace,
        recipient=assigned_to,
        actor=actor,
        category='lead',
        verb='status_changed',
        title=f"Lead '{display_name}' is now {new_status}",
        target_type='lead',
        target_id=lead.id,
        target_url=p.get(
            'target_url',
            f'/events/{event.workspace_id}/leads/{lead.slug or lead.id}',
        ),
        idempotency_key=f'lead.status:{lead.id}:{new_status}',
        group_key=f'lead.status:{lead.id}',
        source_event=event,
    )


def handle_lead_follow_up_reminder(event):
    """
    lead.follow_up_reminder — remind the lead's current assignee before a
    follow-up (push, in-app, email). Re-checked here, so a follow-up moved,
    completed or cancelled since it was queued sends nothing.
    """
    from apps.leads.services.lead_follow_up_schedule import follow_up_is_closed
    from apps.notifications.lead_notifications import (
        REMINDER_KINDS,
        follow_up_reminder_content,
        lead_notifications_enabled,
        lead_path,
    )
    from apps.notifications.services import EMAIL_MODE_PREFERENCE

    p = event.payload
    lead = _lead_for_event(p['lead_id'])
    if lead is None or not lead.next_follow_up_date or not lead.assigned_to_id:
        return
    if p.get('follow_up_at') and lead.next_follow_up_date.isoformat() != p['follow_up_at']:
        return
    idempotency_key = p.get('idempotency_key') or ''
    kind = p.get('kind') or ''
    if kind not in REMINDER_KINDS:
        # Queued by the previous reminder scan: the kind is inside the key.
        parts = idempotency_key.split(':')
        kind = parts[2] if len(parts) > 2 and parts[2] in REMINDER_KINDS else REMINDER_KINDS[0]
    if not lead_notifications_enabled(event.workspace):
        return
    recipient = lead.assigned_to
    if follow_up_is_closed(lead, recipient.id):
        return

    content = follow_up_reminder_content(lead=lead, workspace=event.workspace, kind=kind)
    create_notification(
        workspace=event.workspace,
        recipient=recipient,
        actor=None,
        category='lead',
        verb='follow_up_reminder',
        title=content['title'],
        description=content['description'],
        target_type='lead',
        target_id=lead.id,
        target_url=lead_path(lead),
        idempotency_key=idempotency_key,
        source_event=event,
        channel_title=content['channel_title'],
        push_title=content['push_title'],
        push_body=content['push_body'],
        email_mode=EMAIL_MODE_PREFERENCE,  # only when the user ticked Leads → Email
        email_message=content['email'],
    )


def handle_lead_card_scan_batch_completed(event):
    """
    lead.card_scan_batch_completed — summary to the user who started the scan.

    Rapid single-card batches (common on mobile) collapse into one in-app
    notification within a 2-minute window via group_key + aggregated stats.
    """
    from apps.leads.models.card_scan import LeadCardScanBatch
    from apps.leads.services.lead_card_scan_service import (
        aggregate_recent_card_scan_summary,
        card_scan_notification_group_key,
    )
    from apps.users.models import User

    p = event.payload or {}
    recipient_id = p.get('recipient_id')
    batch_id = p.get('batch_id')
    if not recipient_id or not batch_id:
        return

    recipient = User.objects.filter(id=recipient_id).first()
    if not recipient:
        return

    batch = LeadCardScanBatch.objects.filter(id=batch_id).first()
    summary = aggregate_recent_card_scan_summary(
        workspace_id=event.workspace_id,
        recipient_id=recipient_id,
        fallback_batch=batch,
        fallback_stats=p.get('stats') if isinstance(p.get('stats'), dict) else {},
        fallback_title=p.get('title') or '',
        fallback_description=p.get('description') or '',
    )
    title = summary['title']
    description = summary['description']
    target_id = summary.get('latest_batch_id') or batch_id
    target_url = p.get('target_url') or (
        f'/events/{event.workspace_id}/leads?cardScanBatch={target_id}'
    )
    group_key = card_scan_notification_group_key(
        workspace_id=event.workspace_id,
        recipient_id=recipient.id,
    )

    # actor=None: recipient is the scanner; create_notification skips actor==recipient.
    create_notification(
        workspace=event.workspace,
        recipient=recipient,
        actor=None,
        category='lead',
        verb='card_scan_batch_completed',
        title=title,
        description=description,
        target_type='lead_card_scan_batch',
        target_id=target_id,
        target_url=target_url,
        idempotency_key=f'lead.card_scan_batch:{batch_id}:{recipient.id}',
        group_key=group_key,
        source_event=event,
    )


def handle_lead_note_mentioned(event):
    """lead.note_mentioned — notify mentioned workspace members."""
    from apps.users.models import User

    p = event.payload or {}
    mentioned_ids = p.get('mentioned_user_ids') or []
    if not mentioned_ids:
        return

    actor = User.objects.filter(id=p.get('actor_id')).first()
    recipients = list(User.objects.filter(id__in=mentioned_ids))
    if not recipients:
        return

    display_name = p.get('display_name') or 'a lead'
    actor_name = (actor.name or actor.email) if actor else 'Someone'
    mentioned_names = format_mentioned_names(recipients)
    preview = p.get('body_preview') or ''

    bulk_create_notifications(
        workspace=event.workspace,
        recipients=recipients,
        actor=actor,
        category='lead',
        verb='mentioned_you',
        title=f'{actor_name} mentioned you on lead {display_name}',
        channel_title=f'{actor_name} mentioned {mentioned_names} on lead {display_name}',
        description=preview,
        target_type='lead',
        target_id=p.get('lead_id'),
        target_url=p.get(
            'target_url',
            f"/events/{event.workspace_id}/leads/{p.get('lead_id')}",
        ),
        idempotency_key_template=(
            f"lead.note_mentioned:{p.get('note_id')}:{{recipient_id}}"
        ),
        source_event=event,
    )

