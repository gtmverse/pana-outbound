
from __future__ import annotations

from datetime import timezone as dt_timezone
import logging
import random
import zoneinfo
from datetime import date, datetime, time, timedelta
from typing import Any

from django.db import transaction
from django.db.models import F, Max, Q
from django.utils import timezone

from apps.linkedin_campaigns.models import (
    DISPATCHABLE_ENROLLMENT_STATUSES,
    LinkedInEnrollmentStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInStepExecution,
    LinkedInStepExecutionStatus,
)

logger = logging.getLogger(__name__)

PENDING_ENROLLMENT_STATUSES = [
    LinkedInEnrollmentStatus.ACTIVE,
    LinkedInEnrollmentStatus.RUNNING,
    LinkedInEnrollmentStatus.QUEUED,
    LinkedInEnrollmentStatus.PENDING,
    LinkedInEnrollmentStatus.CONNECTION_SENT,
    LinkedInEnrollmentStatus.WAITING,
    LinkedInEnrollmentStatus.CONNECTED,
]

LIVE_SEQUENCE_STATUSES = [LinkedInSequenceStatus.ACTIVE, LinkedInSequenceStatus.RUNNING]


def committed_actions_by_day(
    connection_id,
    action_type: str | None,
    tz: zoneinfo.ZoneInfo,
    *,
    exclude_sequence_id=None,
) -> dict[date, int]:
    from apps.linkedin_campaigns.models.connection import LinkedInConnection
    from apps.linkedin_campaigns.services.sender_pool import (
        get_account_action_daily_count,
        normalize_action_type,
        raw_action_types_for,
    )

    counts: dict[date, int] = {}
    if not connection_id:
        return counts

    bucket = normalize_action_type(action_type)
    qs = LinkedInSequenceEnrollment.objects.filter(
        sender_connection_id=connection_id,
        next_send_at__isnull=False,
        status__in=PENDING_ENROLLMENT_STATUSES,
        sequence__status__in=LIVE_SEQUENCE_STATUSES,
    )
    if exclude_sequence_id is not None:
        qs = qs.exclude(sequence_id=exclude_sequence_id)
    if bucket != 'other':
        qs = qs.filter(current_step__action_type__in=raw_action_types_for(bucket))

    for ts in qs.values_list('next_send_at', flat=True):
        day = ts.astimezone(tz).date()
        counts[day] = counts.get(day, 0) + 1

    conn = LinkedInConnection.objects.filter(pk=connection_id).first()
    if conn is not None and conn.daily_send_reset_at == timezone.localdate():
        used = get_account_action_daily_count(conn, action_type)
        if used:
            today_local = timezone.now().astimezone(tz).date()
            counts[today_local] = counts.get(today_local, 0) + used

    return counts


def parse_allowed_weekdays(sequence: LinkedInSequence) -> set[int]:
    send_days = getattr(sequence, 'send_days', None)
    if isinstance(send_days, list) and len(send_days) > 0:
        day_map = {'mon': 0, 'tue': 1, 'wed': 2, 'thu': 3, 'fri': 4, 'sat': 5, 'sun': 6}
        parsed = set()
        for d in send_days:
            d_str = str(d).strip().lower()
            if d_str in day_map:
                parsed.add(day_map[d_str])
            elif d_str.isdigit() and 0 <= int(d_str) <= 6:
                parsed.add(int(d_str))
        if parsed:
            return parsed

    send_weekdays = getattr(sequence, 'send_weekdays', None)
    if isinstance(send_weekdays, list) and len(send_weekdays) > 0:
        parsed = set()
        for d in send_weekdays:
            if isinstance(d, (int, str)) and str(d).isdigit() and 0 <= int(d) <= 6:
                parsed.add(int(d))
        if parsed:
            return parsed

    return {0, 1, 2, 3, 4}


def get_next_valid_send_day(
    target_date: date,
    allowed_weekdays: set[int],
    start_date: date | None = None,
) -> date:
    curr = target_date
    if start_date and curr < start_date:
        curr = start_date

    for _ in range(365):
        if curr.weekday() in allowed_weekdays:
            return curr
        curr = curr + timedelta(days=1)

    return curr


def _window_interval_seconds(
    win_start: time,
    win_end: time,
    daily_limit: int,
) -> float:
    window_seconds = max(60, (
        win_end.hour * 3600 + win_end.minute * 60
        - win_start.hour * 3600 - win_start.minute * 60
    ))
    return max(30.0, window_seconds / max(1, daily_limit))


def sequence_delay_range_seconds(sequence) -> tuple[float, float] | None:
    """The sequence's min/max delay between actions on one account, in seconds.

    None when no range is set (max 0), which keeps the even spread of the
    send window over the daily limit.
    """
    lo = int(getattr(sequence, 'min_delay_minutes', 0) or 0)
    hi = int(getattr(sequence, 'max_delay_minutes', 0) or 0)
    if hi <= 0:
        return None
    lo, hi = sorted((max(0, lo), hi))
    return lo * 60.0, hi * 60.0


def random_gap_seconds(delay_range: tuple[float, float], rng: random.Random | None = None) -> float:
    lo, hi = delay_range
    return max(30.0, (rng or random).uniform(lo, hi))


def _fit_slot_to_window(
    slot: datetime,
    win_start: time,
    win_end: time,
    allowed_weekdays: set[int],
    tz: zoneinfo.ZoneInfo,
    start_date: date | None = None,
) -> datetime:
    local = slot.astimezone(tz)

    if start_date:
        import datetime as _dt
        start_naive = _dt.datetime.combine(start_date, win_start)
        try:
            start_aware = timezone.make_aware(start_naive, tz)
        except Exception:
            start_aware = start_naive.replace(tzinfo=tz)
        if local < start_aware.astimezone(tz):
            local = start_aware.astimezone(tz)

    if local.weekday() in allowed_weekdays and win_start <= local.time() < win_end:
        return local.astimezone(dt_timezone.utc)

    if local.weekday() in allowed_weekdays and local.time() < win_start:
        local = local.replace(
            hour=win_start.hour, minute=win_start.minute, second=0, microsecond=0
        )
    else:
        local = (local + timedelta(days=1)).replace(
            hour=win_start.hour, minute=win_start.minute, second=0, microsecond=0
        )
        for _ in range(7):
            if local.weekday() in allowed_weekdays:
                break
            local = local + timedelta(days=1)

    return local.astimezone(dt_timezone.utc)


def get_next_slot_for_account(
    connection_id,
    sequence: LinkedInSequence,
    earliest_eligible: datetime,
    exclude_enrollment_id=None,
    action_type: str | None = None,
) -> datetime:
    from apps.linkedin_campaigns.models.connection import LinkedInConnection
    from apps.linkedin_campaigns.services.sender_pool import (
        get_account_action_daily_limit,
        raw_action_types_for,
        normalize_action_type,
    )

    try:
        conn = LinkedInConnection.objects.filter(pk=connection_id).only(
            'daily_send_limit',
            'message_daily_limit',
            'inmail_daily_limit',
            'connection_request_daily_limit',
        ).first()
        daily_limit = max(1, get_account_action_daily_limit(conn, action_type)) if conn else 50
    except Exception:
        daily_limit = 50

    try:
        tz = zoneinfo.ZoneInfo(sequence.timezone or 'UTC')
    except Exception:
        tz = zoneinfo.ZoneInfo('UTC')

    win_start = sequence.send_window_start or time(9, 0)
    win_end = sequence.send_window_end or time(17, 0)
    if win_start >= win_end:
        win_start, win_end = time(9, 0), time(17, 0)

    interval_seconds = _window_interval_seconds(win_start, win_end, daily_limit)
    allowed_weekdays = parse_allowed_weekdays(sequence)

    qs = LinkedInSequenceEnrollment.objects.filter(
        sender_connection_id=connection_id,
        next_send_at__isnull=False,
        next_send_at__gte=earliest_eligible,
        status__in=PENDING_ENROLLMENT_STATUSES,
        sequence__status__in=LIVE_SEQUENCE_STATUSES,
    )
    if action_type and normalize_action_type(action_type) != 'other':
        qs = qs.filter(current_step__action_type__in=raw_action_types_for(normalize_action_type(action_type)))
    if exclude_enrollment_id is not None:
        qs = qs.exclude(id=exclude_enrollment_id)

    latest_pending = qs.aggregate(max_time=Max('next_send_at'))['max_time']

    lookback_qs = LinkedInStepExecution.objects.filter(
        sender_connection_id=connection_id,
        scheduled_at__isnull=False,
        scheduled_at__lte=earliest_eligible,
        scheduled_at__gte=earliest_eligible - timedelta(hours=48),
        status__in=[
            LinkedInStepExecutionStatus.RUNNING,
            LinkedInStepExecutionStatus.SUCCESS,
            LinkedInStepExecutionStatus.FAILED,
        ],
        sequence__status__in=LIVE_SEQUENCE_STATUSES,
    )
    if action_type and normalize_action_type(action_type) != 'other':
        lookback_qs = lookback_qs.filter(step__action_type__in=raw_action_types_for(normalize_action_type(action_type)))
    if exclude_enrollment_id is not None:
        lookback_qs = lookback_qs.exclude(enrollment_id=exclude_enrollment_id)

    latest_dispatched = lookback_qs.aggregate(max_time=Max('scheduled_at'))['max_time']

    candidates = [t for t in (latest_pending, latest_dispatched) if t is not None]
    latest = max(candidates) if candidates else None

    delay_range = sequence_delay_range_seconds(sequence)
    if delay_range is not None:
        interval_seconds = random_gap_seconds(delay_range)

    if latest is None:
        slot = earliest_eligible
    else:
        slot = latest + timedelta(seconds=interval_seconds)
        if slot < earliest_eligible:
            slot = earliest_eligible

    return _fit_slot_to_window(
        slot, win_start, win_end, allowed_weekdays, tz,
        start_date=getattr(sequence, 'start_date', None),
    )


def calculate_progressive_timestamps(
    count: int,
    send_window_start: time | None,
    send_window_end: time | None,
    allowed_weekdays: set[int],
    timezone_name: str,
    start_date: date | None = None,
    end_date: date | None = None,
    daily_limit: int = 50,
    account_offset_index: int = 0,
    base_datetime: datetime | None = None,
    reserved_by_day: dict[date, int] | None = None,
    delay_range: tuple[float, float] | None = None,
    rng: random.Random | None = None,
) -> list[datetime]:
    """Send times for `count` actions on one account.

    With `delay_range` (min, max seconds) consecutive actions are a random gap
    apart; without it they are spread evenly across each day's window.
    """
    if count <= 0:
        return []

    try:
        tz = zoneinfo.ZoneInfo(timezone_name or 'UTC')
    except Exception:
        tz = zoneinfo.ZoneInfo('UTC')

    win_start = send_window_start or time(9, 0)
    win_end = send_window_end or time(17, 0)

    if win_start >= win_end:
        win_start = time(9, 0)
        win_end = time(17, 0)

    now_tz = (base_datetime or timezone.now()).astimezone(tz)
    current_day = get_next_valid_send_day(now_tz.date(), allowed_weekdays, start_date)

    effective_limit = max(1, daily_limit)
    reserved = reserved_by_day or {}
    stagger_seconds = (account_offset_index * 17) % 60

    timestamps: list[datetime] = []
    actions_remaining = count
    day_cursor = current_day

    for _ in range(730):
        if actions_remaining <= 0:
            break
        if end_date and day_cursor > end_date:
            break

        day_capacity = effective_limit - reserved.get(day_cursor, 0)
        if day_capacity <= 0:
            day_cursor = get_next_valid_send_day(
                day_cursor + timedelta(days=1), allowed_weekdays, start_date
            )
            continue

        day_actions = min(actions_remaining, day_capacity)

        day_win_start = datetime.combine(day_cursor, win_start, tzinfo=tz)
        day_win_end = datetime.combine(day_cursor, win_end, tzinfo=tz)

        if day_cursor == now_tz.date() and now_tz >= day_win_end:
            day_cursor = get_next_valid_send_day(
                day_cursor + timedelta(days=1), allowed_weekdays, start_date
            )
            continue

        day_start_floor = max(day_win_start, now_tz) if day_cursor == now_tz.date() else day_win_start
        effective_start = day_start_floor + timedelta(seconds=stagger_seconds)

        total_seconds = (day_win_end - effective_start).total_seconds()
        if total_seconds < 30:
            day_cursor = get_next_valid_send_day(
                day_cursor + timedelta(days=1), allowed_weekdays, start_date
            )
            continue

        if delay_range is not None:
            # Each action follows the one before it by a random gap in the
            # sequence's delay range; whatever doesn't fit before the window
            # closes moves to the next send day.
            cursor = effective_start
            placed = 0
            while placed < day_actions and cursor < day_win_end:
                timestamps.append(cursor.astimezone(dt_timezone.utc))
                placed += 1
                cursor = cursor + timedelta(seconds=random_gap_seconds(delay_range, rng))
            actions_remaining -= placed
            day_cursor = get_next_valid_send_day(
                day_cursor + timedelta(days=1), allowed_weekdays, start_date
            )
            continue

        slot_duration = total_seconds / max(1, day_actions)

        for i in range(day_actions):
            scheduled_local = effective_start + timedelta(seconds=i * slot_duration)

            if scheduled_local < effective_start:
                scheduled_local = effective_start + timedelta(seconds=i)
            if scheduled_local >= day_win_end:
                scheduled_local = day_win_end - timedelta(seconds=max(1, slot_duration * 0.1))

            timestamps.append(scheduled_local.astimezone(dt_timezone.utc))

        actions_remaining -= day_actions
        day_cursor = get_next_valid_send_day(
            day_cursor + timedelta(days=1), allowed_weekdays, start_date
        )

    return timestamps


def _resolve_daily_limit_for_connection(conn, action_type: str | None) -> int:
    from apps.linkedin_campaigns.services.sender_pool import get_account_action_daily_limit, normalize_action_type

    if not conn:
        return 50
    if action_type and normalize_action_type(action_type) != 'other':
        return max(1, get_account_action_daily_limit(conn, action_type))
    candidates = [
        getattr(conn, 'message_daily_limit', 0),
        getattr(conn, 'inmail_daily_limit', 0),
        getattr(conn, 'connection_request_daily_limit', 0),
        getattr(conn, 'daily_send_limit', 0),
    ]
    return max([c for c in candidates if c] or [50])


@transaction.atomic
def reschedule_sequence_enrollments_progressively(
    sequence: LinkedInSequence,
    connection_id: str | None = None,
    action_type: str | None = None,
    base_datetime: datetime | None = None,
    preserve_scheduled_after: datetime | None = None,
    exclude_statuses: tuple[str, ...] = (),
    skip_in_flight: bool = False,
) -> int:
    allowed_weekdays = parse_allowed_weekdays(sequence)

    qs = LinkedInSequenceEnrollment.objects.filter(
        sequence=sequence,
        status__in=[s for s in DISPATCHABLE_ENROLLMENT_STATUSES if s not in exclude_statuses],
    ).select_related('lead', 'sender_connection', 'current_step').order_by(
        F('next_send_at').asc(nulls_last=True), 'enrolled_at', 'id',
    )
    if skip_in_flight:
        qs = qs.filter(is_processing=False)

    from apps.linkedin_campaigns.services.sender_pool import normalize_action_type, raw_action_types_for

    if connection_id:
        qs = qs.filter(sender_connection_id=connection_id)
    if action_type and normalize_action_type(action_type) != 'other':
        qs = qs.filter(current_step__action_type__in=raw_action_types_for(normalize_action_type(action_type)))

    try:
        tz = zoneinfo.ZoneInfo(sequence.timezone or 'UTC')
    except Exception:
        tz = zoneinfo.ZoneInfo('UTC')

    held_by_day: dict[tuple[Any, str], dict[date, int]] = {}
    if preserve_scheduled_after is not None:
        untouched = qs.filter(next_send_at__gt=preserve_scheduled_after)
        for enr in untouched:
            conn = enr.sender_connection or sequence.sender_connection
            key = (
                getattr(conn, 'id', None),
                normalize_action_type(getattr(enr.current_step, 'action_type', None)),
            )
            day = enr.next_send_at.astimezone(tz).date()
            held_by_day.setdefault(key, {})[day] = held_by_day.setdefault(key, {}).get(day, 0) + 1
        qs = qs.filter(
            Q(next_send_at__isnull=True) | Q(next_send_at__lte=preserve_scheduled_after)
        )

    groups: dict[tuple[Any, str], list[LinkedInSequenceEnrollment]] = {}
    for enr in qs:
        conn = enr.sender_connection or sequence.sender_connection
        bucket = normalize_action_type(getattr(enr.current_step, 'action_type', None))
        groups.setdefault((conn, bucket), []).append(enr)

    total_scheduled = 0

    for account_idx, ((conn, bucket), enr_list) in enumerate(groups.items()):
        bucket_action = bucket if bucket != 'other' else None
        daily_limit = _resolve_daily_limit_for_connection(conn, bucket_action)
        reserved = dict(
            committed_actions_by_day(
                getattr(conn, 'id', None),
                bucket_action,
                tz,
                exclude_sequence_id=sequence.id,
            )
            if bucket_action
            else {}
        )
        for day, held in held_by_day.get((getattr(conn, 'id', None), bucket), {}).items():
            reserved[day] = reserved.get(day, 0) + held

        timestamps = calculate_progressive_timestamps(
            count=len(enr_list),
            send_window_start=sequence.send_window_start,
            send_window_end=sequence.send_window_end,
            allowed_weekdays=allowed_weekdays,
            timezone_name=sequence.timezone or 'UTC',
            start_date=sequence.start_date,
            end_date=getattr(sequence, 'end_date', None),
            daily_limit=daily_limit,
            account_offset_index=account_idx,
            base_datetime=base_datetime,
            reserved_by_day=reserved,
            delay_range=sequence_delay_range_seconds(sequence),
        )

        for i, enr in enumerate(enr_list):
            if i < len(timestamps):
                sched_dt = timestamps[i]
                enr.next_send_at = sched_dt
                update_f = ['next_send_at']
                if conn and enr.sender_connection_id != conn.id:
                    enr.sender_connection = conn
                    update_f.append('sender_connection')
                enr.save(update_fields=update_f)

                step = enr.current_step
                if step:
                    open_execution = LinkedInStepExecution.objects.filter(
                        enrollment=enr,
                        step=step,
                        status__in=(
                            LinkedInStepExecutionStatus.SCHEDULED,
                            LinkedInStepExecutionStatus.RUNNING,
                        ),
                    ).order_by('-attempt_number').first()

                    if open_execution is not None:
                        open_execution.sender_connection = conn
                        open_execution.configured_at = step.configured_at or sched_dt
                        open_execution.scheduled_at = sched_dt
                        open_execution.save(update_fields=[
                            'sender_connection', 'configured_at', 'scheduled_at', 'updated_at',
                        ])
                    elif not LinkedInStepExecution.objects.filter(
                        enrollment=enr,
                        step=step,
                        status=LinkedInStepExecutionStatus.SUCCESS,
                    ).exists():
                        attempt_num = (
                            LinkedInStepExecution.objects.filter(enrollment=enr, step=step)
                            .aggregate(highest=Max('attempt_number'))['highest'] or 0
                        ) + 1
                        LinkedInStepExecution.objects.create(
                            enrollment=enr,
                            step=step,
                            attempt_number=attempt_num,
                            workspace_id=sequence.workspace_id,
                            sequence=sequence,
                            sender_connection=conn,
                            configured_at=step.configured_at or sched_dt,
                            scheduled_at=sched_dt,
                            status=LinkedInStepExecutionStatus.SCHEDULED,
                        )

                total_scheduled += 1

    return total_scheduled
