"""Move scheduled sends when the event they are anchored to moves.

`compute_step_send_time` counts an event-anchored step from the event's own
start or end — "two hours before the doors open". That time is worked out once,
when the enrolment reaches the step, and written to `next_send_at`. Nothing read
it again.

So an organiser who postpones an event by a week left every already-scheduled
reminder pointing at the old date: they fire eight days early, or after an event
that has not happened yet. Before the anchors actually worked this was invisible,
because every step was really counted from the previous message — making the
anchors work is what made this matter.

Only event-anchored steps move. A step delayed from the previous message ("send
the confirmation an hour after they register") has nothing to do with the event
date, and shifting it would be wrong.
"""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

#: The anchors that are read off the event, and so have to follow it.
EVENT_ANCHORS = ('before_event_start', 'after_event_end')

#: Enrolment states with a pending send to move. `waiting_for_condition` has no
#: `next_send_at` at all — it is released by the RSVP — and everything else is
#: finished.
RESCHEDULABLE_STATUSES = ('active',)


def reschedule_event_enrollments(event) -> int:
    """Recompute pending sends for one event. Returns how many moved.

    Safe to call when nothing changed: each enrolment is only written when its
    new time actually differs.
    """
    from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment
    from apps.whatsapp.utils import compute_step_send_time

    if not getattr(event, 'pk', None):
        return 0

    enrollments = list(
        WhatsAppCampaignEnrollment.objects
        .filter(
            campaign__event_id=event.pk,
            status__in=RESCHEDULABLE_STATUSES,
            next_send_at__isnull=False,
        )
        .select_related('campaign')
    )
    if not enrollments:
        return 0

    # One row per (campaign, step_order) rather than a lookup per enrolment —
    # an event-sized campaign would otherwise be thousands of identical queries.
    from apps.whatsapp.models.campaign import WhatsAppCampaignStep

    steps = {
        (s.campaign_id, s.step_order): s
        for s in WhatsAppCampaignStep.objects.filter(
            campaign__event_id=event.pk,
        )
    }

    moved = []
    for enrollment in enrollments:
        step = steps.get((enrollment.campaign_id, enrollment.current_step_order))
        if step is None:
            continue
        if getattr(step, 'delay_anchor', None) not in EVENT_ANCHORS:
            # Counted from the previous message, not from the event.
            continue

        # `from_time` is the enrolment's own clock — when it reached this step —
        # so a step whose anchor has already passed still resolves the way
        # compute_step_send_time intends rather than being pinned to "now".
        from_time = enrollment.last_sent_at or enrollment.enrolled_at
        new_time = compute_step_send_time(step, from_time, event)
        if new_time and new_time != enrollment.next_send_at:
            enrollment.next_send_at = new_time
            moved.append(enrollment)

    if moved:
        WhatsAppCampaignEnrollment.objects.bulk_update(
            moved, ['next_send_at'], batch_size=500,
        )
        logger.info(
            'Rescheduled %d WhatsApp enrolment(s) after event %s moved',
            len(moved), event.pk,
        )
    return len(moved)
