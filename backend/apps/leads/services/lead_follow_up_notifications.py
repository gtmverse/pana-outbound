"""Record a scheduled lead follow-up and notify the lead's assignee about it."""

from __future__ import annotations

import logging
from dataclasses import dataclass

from django.utils import timezone

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class FollowUpSnapshot:
    """A lead's follow-up before a change, to tell whether it was (re)scheduled."""

    when: object  # datetime | None
    has_time: bool


def follow_up_snapshot(lead) -> FollowUpSnapshot:
    if lead is None:
        return FollowUpSnapshot(None, False)
    return FollowUpSnapshot(
        getattr(lead, "next_follow_up_date", None),
        bool(getattr(lead, "follow_up_has_time", False)),
    )


def follow_up_was_scheduled(before: FollowUpSnapshot, lead) -> bool:
    """True when the lead now has a follow-up and its date or time changed."""
    after = follow_up_snapshot(lead)
    if after.when is None:
        return False
    return after.when != before.when or after.has_time != before.has_time


def record_follow_up_change(lead, *, before: FollowUpSnapshot, actor=None) -> bool:
    """
    After a user saved a lead: when its follow-up was (re)scheduled, stamp
    when, and notify the assignee. Returns True when a follow-up was scheduled.

    Reminders need no cancelling here: they are worked out from the lead's
    current follow-up each time they are due, so a moved follow-up simply has
    new reminders and the old ones never match.
    """
    if not follow_up_was_scheduled(before, lead):
        return False

    lead.follow_up_scheduled_at = timezone.now()
    lead.save(update_fields=["follow_up_scheduled_at", "updated_at"])

    if lead.assigned_to_id:
        try:
            from apps.notifications.emitters import emit_notification_event

            emit_notification_event(
                workspace_id=lead.workspace_id,
                event_type="lead.follow_up_scheduled",
                payload={
                    "lead_id": str(lead.id),
                    "assigned_to_id": str(lead.assigned_to_id),
                    "actor_id": str(actor.id) if actor and getattr(actor, "id", None) else None,
                    "follow_up_at": lead.next_follow_up_date.isoformat(),
                    "has_time": bool(lead.follow_up_has_time),
                },
            )
        except Exception:
            logger.exception("Failed to emit follow-up scheduled notification for lead %s", lead.id)
    return True
