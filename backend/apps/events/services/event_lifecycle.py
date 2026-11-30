"""
Automatic event status transitions (no cron required — runs when events are listed or loaded).
"""

from django.utils import timezone

from ..models.event import Event


def auto_complete_past_events_for_workspace(workspace_id) -> int:
    """
    Set status to completed for active events whose calendar end date is in the past.

    Rules:
    - Only rows with a non-null end_date are considered (set end date on the event to enable this).
    - Uses the workspace server's current date (timezone-aware `now().date()`).
    - Idempotent: safe to call on every list/detail request.

    Returns the number of rows updated.
    """
    if not workspace_id:
        return 0
    today = timezone.now().date()
    return Event.objects.filter(
        workspace_id=workspace_id,
        status=Event.EventStatus.ACTIVE,
        end_date__isnull=False,
        end_date__lt=today,
    ).update(status=Event.EventStatus.COMPLETED)
