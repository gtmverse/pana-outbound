"""Sequence enrollment and scheduling logic."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
import math

import zoneinfo

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from apps.email_campaigns.models import (
    EmailSequence,
    EnrollmentStatus,
    MailboxConnection,
    MailboxConnectionStatus,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
    SequenceTriggerType,
)
from apps.email_campaigns.services.audience import audience_filter_to_params
from apps.leads.models.lead import Lead

DEFAULT_SEND_WINDOW_START = time(9, 0)
DEFAULT_SEND_WINDOW_END = time(17, 0)
DEFAULT_DAILY_CAPACITY = 50
BEAT_PICKUP_BUFFER_SECONDS = 120
# Floor between sends (deliverability). Cap on gap when under daily capacity so
# small batches are not stretched across the full send window.
MIN_SEND_INTERVAL_SECONDS = 120
MAX_UNDER_CAPACITY_GAP_SECONDS = 15 * 60  # 15 minutes between sends when under cap
# One row per lead per campaign. These statuses must not restart automatically.
TERMINAL_ENROLLMENT_STATUSES = frozenset(
    {
        EnrollmentStatus.COMPLETED,
        EnrollmentStatus.UNSUBSCRIBED,
        EnrollmentStatus.REPLIED,
        EnrollmentStatus.BOUNCED,
        EnrollmentStatus.FAILED,
        EnrollmentStatus.REMOVED,
    }
)
# Python weekday(): Mon=0 … Sun=6
DEFAULT_SEND_WEEKDAYS = (0, 1, 2, 3, 4)

# Customer nurture triggers that should not also fire one-shot template emails
# when an active matching sequence owns the outreach.
NURTURE_SEQUENCE_TRIGGERS = frozenset(
    {
        SequenceTriggerType.LEAD_CREATED,
        SequenceTriggerType.LEAD_STATUS_CHANGE,
        SequenceTriggerType.LEAD_ASSIGNED,
        SequenceTriggerType.EVENT_FOLLOWUP,
    }
)
# Audience modes that react to an event — respect step waits, but do not drip
# across the day with capacity spacing (list/manual keep spacing).
ACTION_TRIGGER_TYPES = frozenset(
    {
        SequenceTriggerType.LEAD_CREATED,
        SequenceTriggerType.LEAD_STATUS_CHANGE,
        SequenceTriggerType.LEAD_ASSIGNED,
        SequenceTriggerType.EVENT_FOLLOWUP,
        SequenceTriggerType.EVENT_REGISTRATION,
    }
)


def sequence_uses_capacity_spacing(sequence: EmailSequence) -> bool:
    """List/manual campaigns stagger sends; action triggers do not."""
    return getattr(sequence, 'trigger_type', None) not in ACTION_TRIGGER_TYPES


def _as_id_set(value) -> set[str]:
    if value is None or value == '' or value == 'all':
        return set()
    if isinstance(value, (list, tuple, set)):
        return {str(v) for v in value if v is not None and str(v) not in ('', 'all')}
    return {str(value)}


def _matches_trigger_conditions(lead: Lead, conditions: dict) -> bool:
    """
    Match lead against sequence trigger_conditions.

    Supports CampaignAudienceFilter keys (event_id, status, source, …) plus:
    - event_ids / events: list of event UUIDs
    - sources: list of lead.source values
    - form_ids: require source=form (submission FK not on Lead yet)
    """
    if not conditions:
        return True

    event_ids = _as_id_set(
        conditions.get('event_ids')
        or conditions.get('events')
        or conditions.get('event_id')
    )
    if event_ids:
        if not lead.event_id or str(lead.event_id) not in event_ids:
            return False

    sources = _as_id_set(conditions.get('sources') or conditions.get('source'))
    if sources:
        if str(getattr(lead, 'source', '') or '') not in sources:
            return False

    form_ids = _as_id_set(conditions.get('form_ids') or conditions.get('form_id'))
    if form_ids:
        if str(getattr(lead, 'source', '') or '') != 'form':
            return False

    params = audience_filter_to_params(conditions)
    if params.get('event_id') and not event_ids:
        if str(lead.event_id) != str(params['event_id']):
            return False
    if params.get('status') and str(lead.status) != str(params['status']):
        return False
    if params.get('source') and not sources:
        if str(lead.source) != str(params['source']):
            return False
    if params.get('team_id') and str(lead.team_id) != str(params['team_id']):
        return False
    return True


def active_sequences_matching_lead(
    workspace_id,
    lead: Lead,
    trigger_type: str,
) -> list[EmailSequence]:
    """Return active sequences for trigger that match this lead's conditions."""
    sequences = EmailSequence.objects.filter(
        workspace_id=workspace_id,
        status=SequenceStatus.ACTIVE,
        trigger_type=trigger_type,
    ).prefetch_related('steps')
    matched = []
    for sequence in sequences:
        if not sequence.steps.filter(is_enabled=True).exists():
            continue
        if not _matches_trigger_conditions(lead, sequence.trigger_conditions or {}):
            continue
        if trigger_type == SequenceTriggerType.EVENT_FOLLOWUP and not lead.event_id:
            continue
        if trigger_type == SequenceTriggerType.EVENT_REGISTRATION and not lead.event_id:
            continue
        matched.append(sequence)
    return matched


def lead_has_nurture_sequence(
    workspace_id,
    lead: Lead,
    trigger_type: str,
) -> bool:
    """True when an active sequence owns this nurture trigger for the lead."""
    if trigger_type not in NURTURE_SEQUENCE_TRIGGERS:
        return False
    return bool(active_sequences_matching_lead(workspace_id, lead, trigger_type))


# Pre-registration nurture: exit these when the lead registers for the event,
# unless trigger_conditions.exit_on_registration is explicitly false.
_DEFAULT_EXIT_ON_REGISTRATION_TRIGGERS = frozenset(
    {
        SequenceTriggerType.LEAD_CREATED,
        SequenceTriggerType.EVENT_FOLLOWUP,
    }
)


def sequence_exits_on_registration(sequence: EmailSequence) -> bool:
    conditions = sequence.trigger_conditions or {}
    if 'exit_on_registration' in conditions:
        return bool(conditions.get('exit_on_registration'))
    return sequence.trigger_type in _DEFAULT_EXIT_ON_REGISTRATION_TRIGGERS


def stop_enrollments_on_registration(lead: Lead) -> list[SequenceEnrollment]:
    """
    Stop active enrollments in invite/intent sequences when a lead registers.

    Sets status to completed and clears next_send_at (journey transition, not unsubscribe).
    """
    if not lead.workspace_id:
        return []
    active = (
        SequenceEnrollment.objects.filter(
            lead=lead,
            status=EnrollmentStatus.ACTIVE,
            sequence__workspace_id=lead.workspace_id,
        )
        .select_related('sequence')
    )
    stopped = []
    for enrollment in active:
        if not sequence_exits_on_registration(enrollment.sequence):
            continue
        # Prefer stopping event-scoped nurture for the same event when set.
        conditions = enrollment.sequence.trigger_conditions or {}
        event_ids = _as_id_set(
            conditions.get('event_ids')
            or conditions.get('events')
            or conditions.get('event_id')
        )
        if event_ids and lead.event_id and str(lead.event_id) not in event_ids:
            continue
        enrollment.status = EnrollmentStatus.COMPLETED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        stopped.append(enrollment)
    return stopped


def handle_lead_event_registered(lead: Lead) -> dict:
    """
    Registration journey transition: leave invite sequences, enter registered journey.

    Call after event registration is confirmed (new registrant or recapture).
    Transactional confirmation remains on ``on_event_registration``.
    """
    if not lead or not lead.workspace_id or not lead.event_id:
        return {'stopped': [], 'enrolled': []}
    stopped = stop_enrollments_on_registration(lead)
    enrolled = enroll_leads_for_trigger(
        lead.workspace_id,
        lead,
        SequenceTriggerType.EVENT_REGISTRATION,
    )
    return {'stopped': stopped, 'enrolled': enrolled}


def _first_enabled_step(sequence: EmailSequence) -> SequenceStep | None:
    return (
        sequence.steps.filter(is_enabled=True).order_by('step_order').first()
    )


def _sequence_tz(sequence: EmailSequence):
    try:
        return zoneinfo.ZoneInfo(sequence.timezone or 'UTC')
    except Exception:
        return zoneinfo.ZoneInfo('UTC')


def _window_bounds(sequence: EmailSequence) -> tuple[time, time]:
    start = sequence.send_window_start or DEFAULT_SEND_WINDOW_START
    end = sequence.send_window_end or DEFAULT_SEND_WINDOW_END
    if start >= end:
        return DEFAULT_SEND_WINDOW_START, DEFAULT_SEND_WINDOW_END
    return start, end


def _allowed_weekdays(sequence: EmailSequence) -> set[int]:
    raw = sequence.send_weekdays
    if not raw:
        return set(DEFAULT_SEND_WEEKDAYS)
    days: set[int] = set()
    for item in raw:
        try:
            day = int(item)
        except (TypeError, ValueError):
            continue
        if 0 <= day <= 6:
            days.add(day)
    return days or set(DEFAULT_SEND_WEEKDAYS)


def sequence_daily_capacity(sequence: EmailSequence) -> int:
    """Sum of daily_send_limit for mailboxes in the sequence sender pool."""
    from apps.email_campaigns.services.sender_pool import normalize_sender_pool

    pool = normalize_sender_pool(sequence.sender_pool)
    ids = [entry['mailbox_id'] for entry in pool]
    if not ids and sequence.sender_connection_id:
        ids = [str(sequence.sender_connection_id)]
    if not ids:
        return DEFAULT_DAILY_CAPACITY

    total = 0
    for limit in MailboxConnection.objects.filter(id__in=ids).exclude(
        status=MailboxConnectionStatus.DISCONNECTED,
    ).values_list('daily_send_limit', flat=True):
        total += max(1, int(limit or DEFAULT_DAILY_CAPACITY))
    return max(1, total or DEFAULT_DAILY_CAPACITY)


def _local_day_bounds_utc(sequence: EmailSequence, day: date) -> tuple[datetime, datetime]:
    tz = _sequence_tz(sequence)
    start_local = datetime.combine(day, time.min, tzinfo=tz)
    end_local = start_local + timedelta(days=1)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def _scheduled_count_on_day(sequence: EmailSequence, day: date) -> int:
    start_utc, end_utc = _local_day_bounds_utc(sequence, day)
    return SequenceEnrollment.objects.filter(
        sequence=sequence,
        status=EnrollmentStatus.ACTIVE,
        next_send_at__gte=start_utc,
        next_send_at__lt=end_utc,
    ).count()


def _at_window_start(sequence: EmailSequence, day: date) -> datetime:
    tz = _sequence_tz(sequence)
    start, _ = _window_bounds(sequence)
    local = datetime.combine(day, start, tzinfo=tz)
    return local.astimezone(timezone.get_current_timezone())


def _day_send_budget(
    sequence: EmailSequence,
    day: date,
    *,
    candidate_local: datetime,
    full_capacity: int,
) -> tuple[int, datetime, datetime]:
    """
    How many sends to allow on ``day``, and the local range to spread them over.

    Mid-window starts (e.g. activate at 3pm for a 9–5 window) only get a
    *proportional* share of the daily cap for the remaining hours — not the
    full 50 crammed into 3–5pm.
    """
    tz = _sequence_tz(sequence)
    start, end = _window_bounds(sequence)
    window_start = datetime.combine(day, start, tzinfo=tz)
    window_end = datetime.combine(day, end, tzinfo=tz)

    # Future full days: full capacity across the whole window.
    if day > candidate_local.date():
        return full_capacity, window_start, window_end

    # Past day (shouldn't happen in the loop).
    if day < candidate_local.date():
        return 0, window_start, window_end

    # Same calendar day as candidate.
    if candidate_local <= window_start:
        return full_capacity, window_start, window_end
    if candidate_local >= window_end:
        return 0, window_start, window_end

    total_secs = max(1.0, (window_end - window_start).total_seconds())
    remain_secs = max(0.0, (window_end - candidate_local).total_seconds())
    if remain_secs <= 0:
        return 0, window_start, window_end

    # Proportional remaining capacity (at least 1 if any time left).
    budget = min(
        full_capacity,
        max(1, math.ceil(full_capacity * remain_secs / total_secs)),
    )
    return budget, candidate_local, window_end


def _slot_spacing_seconds(usable_seconds: int, day_slots: int) -> int:
    """
    Seconds between consecutive capacity slots.

    Daily capacity still caps how many sends fit today. Spacing uses the
    smaller of the capacity-grid gap and MAX_UNDER_CAPACITY_GAP so a handful of
    enrollments are not stretched across the whole window, while never going
    faster than MIN_SEND_INTERVAL.
    """
    slots = max(1, int(day_slots))
    usable = max(60, int(usable_seconds))
    if slots <= 1:
        return usable
    capacity_spacing = usable / slots
    return max(
        MIN_SEND_INTERVAL_SECONDS,
        int(min(capacity_spacing, MAX_UNDER_CAPACITY_GAP_SECONDS)),
    )


def _slot_in_range(
    range_start: datetime,
    range_end: datetime,
    slot_index: int,
    day_slots: int,
) -> datetime:
    """Place slot_index from range_start using under-capacity-aware spacing."""
    if day_slots <= 1:
        return range_start.astimezone(timezone.get_current_timezone())
    usable = max(60, int((range_end - range_start).total_seconds()) - 60)
    spacing = _slot_spacing_seconds(usable, day_slots)
    offset = min(usable - 1, int(slot_index) * spacing)
    return (range_start + timedelta(seconds=offset)).astimezone(
        timezone.get_current_timezone()
    )


def _slot_datetime(sequence: EmailSequence, day: date, slot_index: int, capacity: int) -> datetime:
    """Spread sends evenly across the daily send window (full day)."""
    tz = _sequence_tz(sequence)
    start, end = _window_bounds(sequence)
    start_dt = datetime.combine(day, start, tzinfo=tz)
    end_dt = datetime.combine(day, end, tzinfo=tz)
    return _slot_in_range(start_dt, end_dt, slot_index, max(1, capacity))


def _adjust_for_send_window(sequence: EmailSequence, dt: datetime) -> datetime:
    tz = _sequence_tz(sequence)
    local = dt.astimezone(tz)
    start, end = _window_bounds(sequence)
    allowed = _allowed_weekdays(sequence)

    def at_window_start(day_local: datetime) -> datetime:
        return day_local.replace(
            hour=start.hour,
            minute=start.minute,
            second=0,
            microsecond=0,
        )

    if local.weekday() in allowed and start <= local.time() <= end:
        return dt

    if local.weekday() in allowed and local.time() < start:
        return at_window_start(local).astimezone(timezone.get_current_timezone())

    # After the window, or on a disallowed weekday → next allowed day at start.
    probe = local
    for _ in range(8):
        next_day = probe + timedelta(days=1)
        candidate_local = at_window_start(next_day)
        if candidate_local.weekday() in allowed:
            return candidate_local.astimezone(timezone.get_current_timezone())
        probe = candidate_local

    return at_window_start(local + timedelta(days=1)).astimezone(
        timezone.get_current_timezone()
    )


def _schedule_action_trigger_send(
    sequence: EmailSequence,
    candidate: datetime,
) -> datetime:
    """
    For “When something happens”: keep step wait + send window, skip drip spacing.

    Only soft-overflow to the next allowed day when today's hard mailbox capacity
    is already full.
    """
    capacity = max(1, sequence_daily_capacity(sequence))
    tz = _sequence_tz(sequence)
    allowed = _allowed_weekdays(sequence)
    candidate_local = candidate.astimezone(tz)
    day = candidate_local.date()

    for _ in range(60):
        if day.weekday() not in allowed:
            day = day + timedelta(days=1)
            continue
        already = _scheduled_count_on_day(sequence, day)
        if already < capacity:
            if day == candidate_local.date():
                return candidate
            return _at_window_start(sequence, day)
        day = day + timedelta(days=1)

    return _at_window_start(sequence, day)


def _compute_next_send_at(
    sequence: EmailSequence,
    step: SequenceStep,
    *,
    base_time: datetime | None = None,
    queue_index: int = 0,
) -> datetime:
    """
    Schedule within the send window.

    List/manual: stagger by mailbox daily capacity (15m under-capacity gaps).
    Action triggers: honor step delay + window only (no capacity drip).
    """
    now = timezone.now()
    base = base_time or now
    delay = timedelta(days=step.delay_days, hours=step.delay_hours)
    candidate = _adjust_for_send_window(sequence, base + delay)
    if base >= (now - timedelta(minutes=5)):
        earliest_pickup = _adjust_for_send_window(
            sequence,
            now + timedelta(seconds=BEAT_PICKUP_BUFFER_SECONDS),
        )
        if candidate < earliest_pickup:
            candidate = earliest_pickup

    if not sequence_uses_capacity_spacing(sequence):
        return _schedule_action_trigger_send(sequence, candidate)

    capacity = sequence_daily_capacity(sequence)
    tz = _sequence_tz(sequence)
    allowed = _allowed_weekdays(sequence)
    candidate_local = candidate.astimezone(tz)
    day = candidate_local.date()

    remaining_index = max(0, int(queue_index))
    for _ in range(60):
        if day.weekday() not in allowed:
            day = day + timedelta(days=1)
            continue

        already = _scheduled_count_on_day(sequence, day)
        day_budget, range_start, range_end = _day_send_budget(
            sequence,
            day,
            candidate_local=candidate_local,
            full_capacity=capacity,
        )
        free = day_budget - already
        if free > 0 and remaining_index < free:
            slot = already + remaining_index
            return _slot_in_range(range_start, range_end, slot, day_budget)
        remaining_index = max(0, remaining_index - max(0, free))
        day = day + timedelta(days=1)

    return _at_window_start(sequence, day)


def defer_enrollment_to_next_capacity_day(enrollment: SequenceEnrollment) -> datetime:
    """Push a due enrollment to the next day that still has capacity."""
    sequence = enrollment.sequence
    step = sequence.steps.filter(
        step_order=enrollment.current_step_order,
        is_enabled=True,
    ).first() or _first_enabled_step(sequence)
    if not step:
        next_at = timezone.now() + timedelta(days=1)
    else:
        # Start searching from tomorrow's window so we don't fight today's full quota.
        tz = _sequence_tz(sequence)
        tomorrow = timezone.now().astimezone(tz).date() + timedelta(days=1)
        next_at = _compute_next_send_at(
            sequence,
            step,
            base_time=_at_window_start(sequence, tomorrow),
            queue_index=0,
        )
    enrollment.next_send_at = next_at
    enrollment.save(update_fields=['next_send_at'])
    return next_at


@transaction.atomic
def rebalance_sequence_send_schedule(sequence: EmailSequence) -> int:
    """
    Re-schedule active enrollments.

    List/manual: stagger across mailbox capacity.
    Action triggers: each enrollment keeps wait + window (no drip spacing).
    """
    first_step = _first_enabled_step(sequence)
    if not first_step:
        return 0

    qs = (
        SequenceEnrollment.objects.select_for_update()
        .filter(
            sequence=sequence,
            status=EnrollmentStatus.ACTIVE,
        )
        .order_by('enrolled_at', 'id')
    )
    updated = 0
    # Clear temporarily so day counts don't include the old cluster.
    ids = list(qs.values_list('id', flat=True))
    if not ids:
        return 0
    SequenceEnrollment.objects.filter(id__in=ids).update(next_send_at=None)

    base = timezone.now()
    for enrollment in SequenceEnrollment.objects.filter(id__in=ids).order_by(
        'enrolled_at',
        'id',
    ):
        step = sequence.steps.filter(
            step_order=enrollment.current_step_order,
            is_enabled=True,
        ).first() or first_step
        enrollment.current_step_order = step.step_order
        # queue_index=0: day occupancy updates as each row is saved.
        enrollment.next_send_at = _compute_next_send_at(
            sequence,
            step,
            base_time=base,
            queue_index=0,
        )
        enrollment.save(update_fields=['current_step_order', 'next_send_at'])
        updated += 1
    return updated


@transaction.atomic
def enroll_lead_in_sequence(
    sequence: EmailSequence,
    lead: Lead,
    *,
    force: bool = False,
    queue_index: int = 0,
) -> SequenceEnrollment | None:
    if sequence.status != SequenceStatus.ACTIVE and not force:
        return None
    if sequence.require_consent and not lead.consent_given:
        return None
    if not (lead.email or '').strip():
        return None

    from apps.email_campaigns.services.unsubscribe import is_unsubscribed

    if is_unsubscribed(sequence.workspace_id, lead.email):
        return None

    existing = SequenceEnrollment.objects.filter(
        sequence=sequence,
        lead=lead,
    ).first()
    if existing:
        if existing.status == EnrollmentStatus.REMOVED:
            first_step = _first_enabled_step(sequence)
            existing.status = EnrollmentStatus.ACTIVE
            existing.current_step_order = (
                first_step.step_order if first_step else 1
            )
            existing.next_send_at = (
                _compute_next_send_at(
                    sequence,
                    first_step,
                    queue_index=queue_index,
                )
                if first_step
                else None
            )
            existing.save(
                update_fields=[
                    'status',
                    'current_step_order',
                    'next_send_at',
                ]
            )
            return existing
        if existing.status in TERMINAL_ENROLLMENT_STATUSES:
            return None
        return existing

    first_step = _first_enabled_step(sequence)
    if not first_step:
        # Allow adding people before Sequence emails exist (draft / force).
        # They stay unscheduled until Activate (which requires a step).
        if not force:
            return None
        return _create_enrollment(
            sequence,
            lead,
            current_step_order=1,
            next_send_at=None,
        )

    return _create_enrollment(
        sequence,
        lead,
        current_step_order=first_step.step_order,
        next_send_at=_compute_next_send_at(
            sequence,
            first_step,
            queue_index=queue_index,
        ),
    )


def _create_enrollment(
    sequence: EmailSequence,
    lead: Lead,
    *,
    current_step_order: int,
    next_send_at,
) -> SequenceEnrollment | None:
    try:
        return SequenceEnrollment.objects.create(
            sequence=sequence,
            lead=lead,
            sender_connection=None,
            current_step_order=current_step_order,
            status=EnrollmentStatus.ACTIVE,
            next_send_at=next_send_at,
        )
    except IntegrityError:
        existing = SequenceEnrollment.objects.filter(
            sequence=sequence,
            lead=lead,
        ).first()
        if existing and existing.status in (
            EnrollmentStatus.ACTIVE,
            EnrollmentStatus.PAUSED,
        ):
            return existing
        return None


def enroll_leads_for_trigger(
    workspace_id,
    lead: Lead,
    trigger_type: str,
) -> list[SequenceEnrollment]:
    enrolled = []
    for sequence in active_sequences_matching_lead(workspace_id, lead, trigger_type):
        enrollment = enroll_lead_in_sequence(sequence, lead)
        if enrollment:
            enrolled.append(enrollment)
    return enrolled


def manual_enroll_leads(sequence: EmailSequence, lead_ids: list) -> dict:
    leads = list(
        Lead.objects.filter(
            workspace_id=sequence.workspace_id,
            id__in=lead_ids,
        )
    )
    enrolled_ids = []
    skipped_ids = []
    for lead in leads:
        result = enroll_lead_in_sequence(sequence, lead, force=True, queue_index=0)
        if result:
            enrolled_ids.append(str(lead.id))
        else:
            skipped_ids.append(str(lead.id))
    return {'enrolled': enrolled_ids, 'skipped': skipped_ids}


def sequence_membership_q(sequence: EmailSequence) -> Q:
    """
    Leads already in this campaign: a live (not removed) enrollment for the
    lead, or for another lead with the same email — enrollment adds an address
    once, so that lead counts as added too.
    """
    from django.db.models import Exists, OuterRef

    live = SequenceEnrollment.objects.filter(sequence=sequence).exclude(
        status=EnrollmentStatus.REMOVED
    )
    by_lead = live.filter(lead_id=OuterRef('pk'))
    by_email = live.filter(lead__email__iexact=OuterRef('email')).exclude(
        lead__email__isnull=True
    ).exclude(lead__email='')
    return Q(Exists(by_lead)) | Q(Exists(by_email))


def audience_sync_enabled(sequence: EmailSequence) -> bool:
    """Whether list/view audiences should keep adding new matching leads."""
    if sequence.trigger_type != SequenceTriggerType.AUDIENCE:
        return False
    conditions = sequence.trigger_conditions or {}
    # Opt-in only — missing/false means one-shot add via "Add to campaign".
    return conditions.get('audience_sync') is True


def remove_enrollments_from_sequence(
    sequence: EmailSequence,
    *,
    enrollment_ids: list | None = None,
    lead_ids: list | None = None,
    remove_all_active: bool = False,
) -> dict:
    """
    Stop enrollments from receiving further emails.

    Marks status=removed and clears next_send_at. History (send logs) is kept.
    Removed enrollments are not re-added by audience sync; manual add can revive.
    """
    qs = SequenceEnrollment.objects.filter(sequence=sequence).exclude(
        status=EnrollmentStatus.REMOVED,
    )
    if remove_all_active:
        qs = qs.filter(status=EnrollmentStatus.ACTIVE)
    elif enrollment_ids:
        qs = qs.filter(id__in=enrollment_ids)
    elif lead_ids:
        qs = qs.filter(lead_id__in=lead_ids)
    else:
        return {'removed_count': 0, 'removed': []}

    removed_ids = []
    for enrollment in qs.iterator(chunk_size=200):
        enrollment.status = EnrollmentStatus.REMOVED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        removed_ids.append(str(enrollment.id))
    return {'removed_count': len(removed_ids), 'removed': removed_ids}


def _enrolled_emails(sequence: EmailSequence) -> set[str]:
    return {
        (email or '').strip().lower()
        for email in SequenceEnrollment.objects.filter(sequence=sequence)
        .values_list('lead__email', flat=True)
        if (email or '').strip()
    }


def enroll_audience_for_sequence(
    sequence: EmailSequence,
    *,
    audience_filter: dict | None = None,
    user=None,
    limit: int | None = 5000,
) -> dict:
    """
    Enroll leads matching the sequence audience filter (list / lead-view send).

    Uses ``audience_filter`` when provided, otherwise ``trigger_conditions``.
    Skips anyone already enrolled in this sequence (any status).
    """
    from apps.email_campaigns.services.audience import build_audience_queryset

    filters = (
        audience_filter
        if audience_filter is not None
        else (sequence.trigger_conditions or {})
    )
    qs = build_audience_queryset(
        sequence.workspace_id,
        filters,
        require_consent=bool(sequence.require_consent),
        user=user,
    ).order_by('created_at')
    total_matching = qs.count()
    if limit is not None:
        qs = qs[:limit]

    already = set(
        SequenceEnrollment.objects.filter(sequence=sequence).values_list(
            'lead_id', flat=True
        )
    )
    # Two leads (different First Name + Company) can share an email; the
    # address is enrolled once.
    already_emails = _enrolled_emails(sequence)

    enrolled_ids = []
    skipped_ids = []
    for lead in qs.iterator(chunk_size=200):
        email = (lead.email or '').strip().lower()
        if lead.id in already or (email and email in already_emails):
            skipped_ids.append(str(lead.id))
            continue
        result = enroll_lead_in_sequence(sequence, lead, force=True)
        if result:
            enrolled_ids.append(str(lead.id))
            already.add(lead.id)
            if email:
                already_emails.add(email)
        else:
            skipped_ids.append(str(lead.id))

    return {
        'enrolled': enrolled_ids,
        'skipped': skipped_ids,
        'matched': total_matching,
        'enrolled_count': len(enrolled_ids),
        'skipped_count': len(skipped_ids),
        'truncated': limit is not None and total_matching > limit,
    }


def maybe_enroll_lead_in_synced_audiences(lead: Lead) -> list[SequenceEnrollment]:
    """If lead matches an active keep-in-sync audience campaign, enroll them."""
    if not lead.workspace_id or not (lead.email or '').strip():
        return []

    from apps.email_campaigns.services.audience import build_audience_queryset

    sequences = EmailSequence.objects.filter(
        workspace_id=lead.workspace_id,
        status=SequenceStatus.ACTIVE,
        trigger_type=SequenceTriggerType.AUDIENCE,
    ).prefetch_related('steps')

    enrolled = []
    for sequence in sequences:
        if not audience_sync_enabled(sequence):
            continue
        if SequenceEnrollment.objects.filter(
            Q(lead=lead) | Q(lead__email__iexact=lead.email.strip()),
            sequence=sequence,
        ).exists():
            continue
        matches = build_audience_queryset(
            sequence.workspace_id,
            sequence.trigger_conditions or {},
            require_consent=bool(sequence.require_consent),
            user=None,
        ).filter(pk=lead.pk).exists()
        if not matches:
            continue
        result = enroll_lead_in_sequence(sequence, lead)
        if result:
            enrolled.append(result)
    return enrolled


def sync_active_audience_sequences(
    *,
    sequence_limit: int = 50,
    per_sequence_limit: int = 2000,
) -> dict:
    """Periodic sync: add new matches to active keep-in-sync audience campaigns."""
    sequences = (
        EmailSequence.objects.filter(
            status=SequenceStatus.ACTIVE,
            trigger_type=SequenceTriggerType.AUDIENCE,
        )
        .order_by('updated_at')[:sequence_limit]
    )
    checked = 0
    enrolled_total = 0
    for sequence in sequences:
        if not audience_sync_enabled(sequence):
            continue
        checked += 1
        result = enroll_audience_for_sequence(
            sequence,
            limit=per_sequence_limit,
        )
        enrolled_total += result.get('enrolled_count') or 0
    return {'checked': checked, 'enrolled': enrolled_total}


def advance_enrollment_after_send(enrollment: SequenceEnrollment) -> None:
    sequence = enrollment.sequence
    next_step = (
        sequence.steps.filter(
            is_enabled=True,
            step_order__gt=enrollment.current_step_order,
        )
        .order_by('step_order')
        .first()
    )
    enrollment.last_sent_at = timezone.now()
    if not next_step:
        enrollment.status = EnrollmentStatus.COMPLETED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at', 'last_sent_at'])
        return

    enrollment.current_step_order = next_step.step_order
    # Delay is a hard floor (base_time + step delay). Daily capacity may push
    # later so mailbox limits are respected — never earlier than the wait.
    enrollment.next_send_at = _compute_next_send_at(
        sequence,
        next_step,
        base_time=enrollment.last_sent_at,
        queue_index=0,
    )
    enrollment.save(
        update_fields=['current_step_order', 'next_send_at', 'last_sent_at']
    )
