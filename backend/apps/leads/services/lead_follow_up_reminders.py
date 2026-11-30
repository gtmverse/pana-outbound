"""Send lead follow-up reminders to the lead's current assignee (Celery Beat)."""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from django.utils import timezone

from apps.leads.services.lead_follow_up_schedule import (
    MAX_ZONE_OFFSET,
    REMINDER_LOOKAHEAD,
    REMINDER_NONE,
    due_reminder_kinds,
    follow_up_is_closed,
    reminder_idempotency_key,
)

logger = logging.getLogger(__name__)


def _legacy_reminder_sent(key: str, recipient_id) -> bool:
    """Reminders sent before event-level de-duplication only left a Notification row."""
    from apps.notifications.models import Notification

    return Notification.objects.filter(recipient_id=recipient_id, idempotency_key=key).exists()


def _assignee_is_member(lead) -> bool:
    from apps.leads.services.lead_assignee import active_workspace_member_queryset

    return active_workspace_member_queryset(lead.workspace_id).filter(
        user_id=lead.assigned_to_id
    ).exists()


def emit_due_reminders_for_lead(lead, *, now: datetime | None = None, allowed=None) -> int:
    """
    Queue every reminder now due for this lead's follow-up. Returns how many.

    `allowed(workspace) -> bool` is the plan check (Pana Olai: Team plan only);
    the scan passes a cached one.
    """
    now = now or timezone.now()
    kinds = due_reminder_kinds(lead, now=now)
    if not kinds:
        return 0
    if allowed is None:
        from apps.notifications.lead_notifications import lead_notifications_enabled

        allowed = lead_notifications_enabled
    if not allowed(lead.workspace):
        return 0
    if not _assignee_is_member(lead):
        return 0
    if follow_up_is_closed(lead, lead.assigned_to_id):
        return 0

    from apps.notifications.emitters import emit_notification_event

    emitted = 0
    for kind in kinds:
        key = reminder_idempotency_key(lead, kind)
        if _legacy_reminder_sent(key, lead.assigned_to_id):
            continue
        event = emit_notification_event(
            workspace_id=lead.workspace_id,
            event_type="lead.follow_up_reminder",
            payload={
                "lead_id": str(lead.id),
                "assigned_to_id": str(lead.assigned_to_id),
                "kind": kind,
                "follow_up_at": lead.next_follow_up_date.isoformat(),
                "idempotency_key": key,
            },
            idempotency_key=key,
        )
        if event is not None:
            emitted += 1
    return emitted


def process_due_lead_follow_up_reminders(*, now: datetime | None = None) -> dict[str, Any]:
    """
    Scan upcoming follow-ups and queue the reminders that are due.

    Runs every few minutes. Each reminder is queued at most once (event-level
    idempotency key per lead, kind and follow-up value). Who gets it and
    whether it still applies are decided now, so a reassigned lead reminds its
    new assignee and a moved, completed or cancelled follow-up reminds no one.
    """
    from apps.leads.models import Lead
    from apps.notifications.lead_notifications import lead_notifications_enabled

    now = now or timezone.now()
    # Stored values are wall clocks pinned to UTC: widen by the largest zone
    # offset so every zone's due follow-ups are in range.
    window_start = now - MAX_ZONE_OFFSET
    window_end = now + REMINDER_LOOKAHEAD + MAX_ZONE_OFFSET

    candidates = (
        Lead.objects.filter(
            next_follow_up_date__gt=window_start,
            next_follow_up_date__lte=window_end,
            assigned_to_id__isnull=False,
        )
        .exclude(follow_up_reminder=REMINDER_NONE)
        .select_related("workspace", "event", "assigned_to")
    )

    plan_allows: dict = {}

    def allowed(workspace) -> bool:
        if workspace.pk not in plan_allows:
            plan_allows[workspace.pk] = lead_notifications_enabled(workspace)
        return plan_allows[workspace.pk]

    emitted = 0
    checked = 0
    for lead in candidates.iterator(chunk_size=200):
        checked += 1
        try:
            emitted += emit_due_reminders_for_lead(lead, now=now, allowed=allowed)
        except Exception:
            logger.exception("Follow-up reminder failed for lead %s", lead.id)

    return {"emitted": emitted, "skipped": checked - emitted, "checked": checked}
