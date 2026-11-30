# One-off: backfill NULL workspace_id, then make workspace required.

from django.db import migrations, models
import django.db.models.deletion


def _resolve_workspace_id(lead, apps):
    Event = apps.get_model('events', 'Event')
    BusinessCard = apps.get_model('users', 'BusinessCard')
    Team = apps.get_model('teams', 'Team')
    WorkspaceMembership = apps.get_model('workspaces', 'WorkspaceMembership')
    DemoBooking = apps.get_model('leads', 'DemoBooking')

    if lead.event_id:
        event = Event.objects.filter(pk=lead.event_id).only('workspace_id').first()
        if event and event.workspace_id:
            return event.workspace_id

    if lead.business_card_id:
        card = BusinessCard.objects.filter(pk=lead.business_card_id).only('workspace_id').first()
        if card and card.workspace_id:
            return card.workspace_id

    if lead.team_id:
        team = Team.objects.filter(pk=lead.team_id).only('workspace_id').first()
        if team and team.workspace_id:
            return team.workspace_id

    for user_id in (lead.captured_by_id, lead.assigned_to_id):
        if not user_id:
            continue
        membership = (
            WorkspaceMembership.objects.filter(user_id=user_id, is_active=True)
            .only('workspace_id')
            .first()
        )
        if membership and membership.workspace_id:
            return membership.workspace_id
        membership = (
            WorkspaceMembership.objects.filter(user_id=user_id)
            .only('workspace_id')
            .first()
        )
        if membership and membership.workspace_id:
            return membership.workspace_id

    if lead.demo_booking_id:
        booking = DemoBooking.objects.filter(pk=lead.demo_booking_id).only('workspace_id').first()
        if booking and booking.workspace_id:
            return booking.workspace_id

    booking = DemoBooking.objects.filter(lead_id=lead.id).only('workspace_id').first()
    if booking and booking.workspace_id:
        return booking.workspace_id

    return None


def _is_deletable_orphan(lead):
    """Lead with no workspace anchors — safe to drop before NOT NULL."""
    return not any(
        (
            lead.event_id,
            lead.business_card_id,
            lead.team_id,
            lead.captured_by_id,
            lead.assigned_to_id,
            lead.demo_booking_id,
        )
    )


def backfill_lead_workspace_ids(apps, schema_editor):
    Lead = apps.get_model('leads', 'Lead')
    unresolved = []

    for lead in Lead.objects.filter(workspace_id__isnull=True).iterator():
        workspace_id = _resolve_workspace_id(lead, apps)
        if workspace_id is None:
            if _is_deletable_orphan(lead):
                Lead.objects.filter(pk=lead.id).delete()
                continue
            unresolved.append(str(lead.id))
            continue

        Lead.objects.filter(pk=lead.id).update(
            workspace_id=workspace_id,
            workspace_assignment_source='inferred',
        )

    if unresolved:
        sample = ', '.join(unresolved[:20])
        suffix = '...' if len(unresolved) > 20 else ''
        raise RuntimeError(
            f'Cannot make leads.workspace_id required: {len(unresolved)} lead(s) '
            f'could not be assigned a workspace. Lead IDs: {sample}{suffix}. '
            'Assign workspace_id manually or delete orphan rows, then re-run migrate.'
        )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    atomic = False

    dependencies = [
        ('leads', '0020_lead_workspace'),
    ]

    operations = [
        migrations.RunPython(backfill_lead_workspace_ids, noop_reverse),
        migrations.AlterField(
            model_name='lead',
            name='workspace',
            field=models.ForeignKey(
                db_index=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='leads',
                to='workspaces.workspace',
            ),
        ),
    ]
