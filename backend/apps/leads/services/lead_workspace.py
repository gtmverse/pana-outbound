"""Workspace resolution helpers for Lead rows."""

from __future__ import annotations

from apps.leads.models.booking import DemoBooking
from apps.leads.models.lead import Lead
from apps.workspaces.models import WorkspaceMembership


def infer_lead_workspace(lead: Lead):
    """
    Resolve workspace for backfill.

    Returns (workspace, assignment_source) or (None, None).
    """
    if lead.event_id and lead.event:
        return lead.event.workspace, 'inferred'

    if lead.business_card_id and lead.business_card:
        return lead.business_card.workspace, 'inferred'

    if lead.team_id and lead.team:
        return lead.team.workspace, 'inferred'

    for user_id in (lead.captured_by_id, lead.assigned_to_id):
        if not user_id:
            continue
        membership = (
            WorkspaceMembership.objects.filter(
                user_id=user_id,
                is_active=True,
            )
            .select_related('workspace')
            .first()
        )
        if membership:
            return membership.workspace, 'inferred'
        membership = (
            WorkspaceMembership.objects.filter(user_id=user_id)
            .select_related('workspace')
            .first()
        )
        if membership:
            return membership.workspace, 'inferred'

    if lead.demo_booking_id:
        booking = DemoBooking.objects.filter(pk=lead.demo_booking_id).select_related('workspace').first()
        if booking and booking.workspace_id:
            return booking.workspace, 'inferred'

    booking = DemoBooking.objects.filter(lead_id=lead.id).select_related('workspace').first()
    if booking and booking.workspace_id:
        return booking.workspace, 'inferred'

    return None, None
