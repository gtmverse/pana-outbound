from datetime import datetime, timedelta
from typing import Any
import zoneinfo

from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.linkedin_campaigns.models import (
    DISPATCHABLE_ENROLLMENT_STATUSES,
    LinkedInSequence,
    LinkedInSequenceStep,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInEnrollmentStatus,
    LinkedInSequenceTriggerType,
)
from apps.linkedin_campaigns.services.audience import audience_filter_to_params


def _matches_trigger_conditions(lead: Lead, conditions: dict) -> bool:
    if not conditions:
        return True
    params = audience_filter_to_params(conditions)
    if params.get('status') and str(lead.status) != str(params['status']):
        return False
    if params.get('source') and str(lead.source) != str(params['source']):
        return False
    if params.get('team_id') and str(lead.team_id) != str(params['team_id']):
        return False
    return True


def _first_enabled_step(sequence: LinkedInSequence) -> LinkedInSequenceStep | None:
    return (
        sequence.steps.filter(is_enabled=True).order_by('step_order').first()
    )


def _compute_next_send_at(
    sequence: LinkedInSequence,
    step: LinkedInSequenceStep,
    *,
    base_time: datetime | None = None,
) -> datetime:
    from apps.linkedin_campaigns.services.sequence_engine import _compute_send_window_adjusted_time
    base = base_time or timezone.now()
    if step and step.scheduled_at:
        candidate = step.scheduled_at
    else:
        delay = timedelta(
            days=getattr(step, 'delay_days', 0),
            hours=getattr(step, 'delay_hours', 0),
            minutes=getattr(step, 'delay_minutes', 0),
        )
        candidate = base + delay
    return _compute_send_window_adjusted_time(sequence, candidate, step=step)


def _adjust_for_send_window(sequence: LinkedInSequence, dt: datetime) -> datetime:
    if not sequence.send_window_start or not sequence.send_window_end:
        return dt
    try:
        tz = zoneinfo.ZoneInfo(sequence.timezone or 'UTC')
    except Exception:
        tz = zoneinfo.ZoneInfo('UTC')
    local = dt.astimezone(tz)
    start = sequence.send_window_start
    end = sequence.send_window_end
    if start <= local.time() <= end:
        return dt
    if local.time() < start:
        adjusted = local.replace(
            hour=start.hour,
            minute=start.minute,
            second=0,
            microsecond=0,
        )
    else:
        adjusted = (local + timedelta(days=1)).replace(
            hour=start.hour,
            minute=start.minute,
            second=0,
            microsecond=0,
        )
    return adjusted.astimezone(timezone.get_current_timezone())


def pick_balanced_connection(sequence: LinkedInSequence):
    from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInConnectionStatus
    from apps.linkedin_campaigns.services.sender_pool import normalize_connection_pool

    pool = normalize_connection_pool(sequence.sender_pool)
    conn_ids = [entry['connection_id'] for entry in pool]
    if not conn_ids:
        return sequence.sender_connection

    connections = list(
        LinkedInConnection.objects.filter(
            workspace_id=sequence.workspace_id,
            id__in=conn_ids,
            status=LinkedInConnectionStatus.CONNECTED,
        )
    )
    if not connections:
        return sequence.sender_connection
    if len(connections) == 1:
        return connections[0]

    live_statuses = [
        LinkedInEnrollmentStatus.ACTIVE,
        LinkedInEnrollmentStatus.RUNNING,
        LinkedInEnrollmentStatus.QUEUED,
        LinkedInEnrollmentStatus.PENDING,
        LinkedInEnrollmentStatus.WAITING,
        LinkedInEnrollmentStatus.CONNECTED,
        LinkedInEnrollmentStatus.CONNECTION_SENT,
    ]
    counts = {c.id: 0 for c in connections}
    for row in (
        LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence,
            sender_connection_id__in=list(counts.keys()),
            status__in=live_statuses,
        )
        .values('sender_connection_id')
        .annotate(n=Count('id'))
    ):
        counts[row['sender_connection_id']] = row['n']

    return min(connections, key=lambda c: (counts.get(c.id, 0), str(c.id)))


@transaction.atomic
def enroll_lead_in_sequence(
    sequence: LinkedInSequence,
    lead: Lead,
    *,
    force: bool = False,
    assigned_connection: Any = None,
) -> LinkedInSequenceEnrollment | None:
    if sequence.status != LinkedInSequenceStatus.ACTIVE and not force:
        print(f"[LINKEDIN ENROLLMENT] Skipping enrollment for lead {lead.display_name or lead.id}: Sequence '{sequence.name}' is not ACTIVE.")
        return None
    if sequence.require_consent and not lead.consent_given:
        print(f"[LINKEDIN ENROLLMENT] Skipping enrollment for lead {lead.display_name or lead.id}: Consent not given.")
        return None
    if not (lead.linkedin_url or '').strip():
        print(f"[LINKEDIN ENROLLMENT] Skipping enrollment for lead {lead.display_name or lead.id}: No LinkedIn URL.")
        return None

    from apps.linkedin_campaigns.services.send_orchestrator import is_linkedin_unsubscribed
    if is_linkedin_unsubscribed(sequence.workspace_id, lead.linkedin_url):
        print(f"[LINKEDIN ENROLLMENT] Skipping enrollment for lead {lead.display_name or lead.id}: LinkedIn URL is unsubscribed.")
        return None

    existing = LinkedInSequenceEnrollment.objects.filter(
        sequence=sequence,
        lead=lead,
        status__in=[LinkedInEnrollmentStatus.ACTIVE, LinkedInEnrollmentStatus.PAUSED],
    ).first()
    if existing:
        print(f"[LINKEDIN ENROLLMENT] Lead {lead.display_name or lead.id} is already enrolled in sequence '{sequence.name}'.")
        return existing

    from apps.linkedin_campaigns.services.sequence_engine import repair_sequence_step_orders
    repair_sequence_step_orders(sequence)

    first_step = _first_enabled_step(sequence)
    if not first_step:
        print(f"[LINKEDIN ENROLLMENT] Cannot enroll lead {lead.display_name or lead.id}: Sequence '{sequence.name}' has no enabled steps.")
        return None

    removed = LinkedInSequenceEnrollment.objects.filter(
        sequence=sequence,
        lead=lead,
        status=LinkedInEnrollmentStatus.REMOVED,
    ).order_by('-enrolled_at').first()
    if removed:
        if assigned_connection is None:
            assigned_connection = pick_balanced_connection(sequence)
        removed.status = LinkedInEnrollmentStatus.ACTIVE
        removed.sender_connection = assigned_connection
        removed.current_step = first_step
        removed.current_step_order = first_step.step_order
        removed.next_send_at = _compute_next_send_at(sequence, first_step)
        removed.completed_at = None
        removed.error_message = ''
        removed.save(update_fields=[
            'status', 'sender_connection', 'current_step', 'current_step_order',
            'next_send_at', 'completed_at', 'error_message',
        ])
        print(f"[LINKEDIN ENROLLMENT SUCCESS] Re-added removed lead {lead.display_name or lead.email} to sequence '{sequence.name}'")
        return removed

    if assigned_connection is None:
        assigned_connection = pick_balanced_connection(sequence)

    enrollment = LinkedInSequenceEnrollment.objects.create(
        sequence=sequence,
        lead=lead,
        sender_connection=assigned_connection,
        current_step=first_step,
        current_step_order=first_step.step_order,
        status=LinkedInEnrollmentStatus.ACTIVE,
        next_send_at=_compute_next_send_at(sequence, first_step),
    )
    print(f"\n[LINKEDIN ENROLLMENT SUCCESS] Enrolled lead {lead.display_name or lead.email} ({lead.linkedin_url}) into sequence '{sequence.name}' (Sender: {assigned_connection.linkedin_username if assigned_connection else 'Unassigned'})")
    return enrollment


def enroll_leads_for_trigger(
    workspace_id,
    lead: Lead,
    trigger_type: str,
) -> list[LinkedInSequenceEnrollment]:
    sequences = LinkedInSequence.objects.filter(
        workspace_id=workspace_id,
        status=LinkedInSequenceStatus.ACTIVE,
        trigger_type=trigger_type,
    ).prefetch_related('steps')

    enrolled = []
    for sequence in sequences:
        if not _matches_trigger_conditions(lead, sequence.trigger_conditions):
            continue
        enrollment = enroll_lead_in_sequence(sequence, lead)
        if enrollment:
            enrolled.append(enrollment)
    return enrolled


def manual_enroll_leads(sequence: LinkedInSequence, lead_ids: list) -> dict:
    print(f"\n[LINKEDIN CAMPAIGN START] Manual enrollment request: Enrolling {len(lead_ids)} lead(s) into campaign sequence '{sequence.name}'")
    leads_list = list(Lead.objects.filter(
        workspace_id=sequence.workspace_id,
        id__in=lead_ids,
    ))

    from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInConnectionStatus
    from apps.linkedin_campaigns.services.sender_pool import normalize_connection_pool, distribute_leads_to_accounts

    pool = normalize_connection_pool(sequence.sender_pool)
    conn_ids = [item['connection_id'] for item in pool] if pool else []
    if not conn_ids and sequence.sender_connection_id:
        conn_ids = [str(sequence.sender_connection_id)]

    connections = list(LinkedInConnection.objects.filter(
        workspace_id=sequence.workspace_id,
        id__in=conn_ids,
        status=LinkedInConnectionStatus.CONNECTED,
    )) if conn_ids else []

    if not connections and sequence.sender_connection:
        connections = [sequence.sender_connection]

    assignments = distribute_leads_to_accounts(leads_list, connections)

    enrolled_ids = []
    skipped_ids = []
    for lead, assigned_conn in assignments:
        result = enroll_lead_in_sequence(sequence, lead, force=True, assigned_connection=assigned_conn)
        if result:
            enrolled_ids.append(str(lead.id))
        else:
            skipped_ids.append(str(lead.id))

    if enrolled_ids:
        from apps.linkedin_campaigns.services.progressive_scheduler import reschedule_sequence_enrollments_progressively
        reschedule_sequence_enrollments_progressively(sequence)

    print(f"[LINKEDIN CAMPAIGN START RESULT] Enrolled: {len(enrolled_ids)} | Skipped: {len(skipped_ids)}")
    return {'enrolled': enrolled_ids, 'skipped': skipped_ids}


def advance_linkedin_enrollment_after_send(
    enrollment: LinkedInSequenceEnrollment,
    *,
    branch_result: bool | None = None,
) -> None:
    sequence = enrollment.sequence
    enrollment.last_sent_at = timezone.now()

    curr_step = enrollment.current_step
    if not curr_step:
        curr_step = sequence.steps.filter(step_order=enrollment.current_step_order).first()

    from apps.linkedin_campaigns.services.sequence_engine import (
        advance_enrollment_to_step,
        resolve_next_step,
    )

    next_step = resolve_next_step(curr_step, branch_result=branch_result)

    advance_enrollment_to_step(enrollment, next_step, delay_base_time=enrollment.last_sent_at)


def pause_enrollment(enrollment: LinkedInSequenceEnrollment) -> LinkedInSequenceEnrollment:
    if enrollment.status == LinkedInEnrollmentStatus.ACTIVE:
        enrollment.status = LinkedInEnrollmentStatus.PAUSED
        enrollment.save(update_fields=['status'])
    return enrollment


def resume_enrollment(enrollment: LinkedInSequenceEnrollment) -> LinkedInSequenceEnrollment:
    if enrollment.status == LinkedInEnrollmentStatus.PAUSED:
        enrollment.status = LinkedInEnrollmentStatus.ACTIVE
        if not enrollment.next_send_at:
            enrollment.next_send_at = timezone.now()
        enrollment.save(update_fields=['status', 'next_send_at'])
    return enrollment


LIVE_SEQUENCE_STATUSES = (
    LinkedInSequenceStatus.ACTIVE,
    LinkedInSequenceStatus.RUNNING,
)


def pause_sequence(sequence: LinkedInSequence) -> dict:
    if sequence.status != LinkedInSequenceStatus.PAUSED:
        sequence.status = LinkedInSequenceStatus.PAUSED
        sequence.save(update_fields=['status', 'updated_at'])
    return {'status': 'paused', 'sequence_id': str(sequence.id)}


def resume_sequence(
    sequence: LinkedInSequence,
    *,
    base_datetime: datetime | None = None,
) -> dict:
    from apps.linkedin_campaigns.services.progressive_scheduler import (
        reschedule_sequence_enrollments_progressively,
    )

    if sequence.status not in LIVE_SEQUENCE_STATUSES:
        sequence.status = LinkedInSequenceStatus.ACTIVE
        sequence.save(update_fields=['status', 'updated_at'])

    rescheduled = reschedule_sequence_enrollments_progressively(
        sequence,
        base_datetime=base_datetime or timezone.now(),
        preserve_scheduled_after=timezone.now(),
    )
    return {
        'status': 'resumed',
        'sequence_id': str(sequence.id),
        'rescheduled': rescheduled,
    }


def reschedule_after_delay_change(sequence: LinkedInSequence) -> int:
    """Re-plan a live sequence's queued sends after its delay range changed.

    Leaves alone enrollments waiting for an invite to be accepted (their next
    time is an acceptance re-check, not a send) and ones a worker is sending.
    """
    from apps.linkedin_campaigns.services.progressive_scheduler import (
        reschedule_sequence_enrollments_progressively,
    )

    if sequence.status not in LIVE_SEQUENCE_STATUSES:
        return 0
    return reschedule_sequence_enrollments_progressively(
        sequence,
        base_datetime=timezone.now(),
        exclude_statuses=(LinkedInEnrollmentStatus.CONNECTION_SENT,),
        skip_in_flight=True,
    )


def apply_sequence_status_transition(
    sequence: LinkedInSequence,
    previous_status: str,
) -> dict | None:
    new_status = sequence.status
    if previous_status == new_status:
        return None

    if new_status == LinkedInSequenceStatus.PAUSED:
        return pause_sequence(sequence)

    if (
        previous_status == LinkedInSequenceStatus.PAUSED
        and new_status in LIVE_SEQUENCE_STATUSES
    ):
        return resume_sequence(sequence)

    return None


def cancel_enrollment(enrollment: LinkedInSequenceEnrollment) -> LinkedInSequenceEnrollment:
    enrollment.status = LinkedInEnrollmentStatus.COMPLETED
    enrollment.next_send_at = None
    enrollment.save(update_fields=['status', 'next_send_at'])

    from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus
    LinkedInStepExecution.objects.filter(
        enrollment=enrollment,
        status__in=[LinkedInStepExecutionStatus.SCHEDULED, LinkedInStepExecutionStatus.RUNNING]
    ).update(status=LinkedInStepExecutionStatus.SKIPPED)

    return enrollment


def enrollment_has_activity(enrollment: LinkedInSequenceEnrollment) -> bool:
    from apps.linkedin_campaigns.models import (
        LinkedInSendLog,
        LinkedInSendLogStatus,
        LinkedInStepExecution,
        LinkedInStepExecutionStatus,
    )

    return (
        LinkedInSendLog.objects.filter(
            sequence_enrollment=enrollment,
            status__in=[
                LinkedInSendLogStatus.SENT,
                LinkedInSendLogStatus.FAILED,
                LinkedInSendLogStatus.SKIPPED,
            ],
        ).exists()
        or LinkedInStepExecution.objects.filter(
            enrollment=enrollment,
            status__in=[
                LinkedInStepExecutionStatus.SUCCESS,
                LinkedInStepExecutionStatus.FAILED,
                LinkedInStepExecutionStatus.SKIPPED,
            ],
        ).exists()
    )


def remove_enrollments_from_sequence(
    sequence: LinkedInSequence,
    *,
    enrollment_ids: list | None = None,
    lead_ids: list | None = None,
    remove_all_active: bool = False,
) -> dict:
    qs = LinkedInSequenceEnrollment.objects.filter(sequence=sequence).exclude(
        status=LinkedInEnrollmentStatus.REMOVED,
    )
    if remove_all_active:
        qs = qs.filter(status__in=DISPATCHABLE_ENROLLMENT_STATUSES)
    elif enrollment_ids:
        qs = qs.filter(id__in=enrollment_ids)
    elif lead_ids:
        qs = qs.filter(lead_id__in=lead_ids)
    else:
        return {'removed_count': 0, 'removed': [], 'deleted_count': 0, 'stopped_count': 0}

    removed_ids: list[str] = []
    deleted_count = 0
    stopped_count = 0
    for enrollment in list(qs):
        enrollment_id = str(enrollment.id)
        if enrollment_has_activity(enrollment):
            enrollment.status = LinkedInEnrollmentStatus.REMOVED
            enrollment.next_send_at = None
            enrollment.save(update_fields=['status', 'next_send_at'])
            
            from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus
            LinkedInStepExecution.objects.filter(
                enrollment=enrollment,
                status__in=[LinkedInStepExecutionStatus.SCHEDULED, LinkedInStepExecutionStatus.RUNNING]
            ).update(status=LinkedInStepExecutionStatus.SKIPPED)

            stopped_count += 1
        else:
            enrollment.delete()
            deleted_count += 1
        removed_ids.append(enrollment_id)

    if removed_ids:
        from apps.linkedin_campaigns.services.progressive_scheduler import (
            reschedule_sequence_enrollments_progressively,
        )
        try:
            reschedule_sequence_enrollments_progressively(sequence)
        except Exception as exc:
            print(f"[LINKEDIN REMOVE] Reschedule after removal failed: {exc}")

    return {
        'removed_count': len(removed_ids),
        'removed': removed_ids,
        'deleted_count': deleted_count,
        'stopped_count': stopped_count,
    }


def enroll_audience_for_sequence(
    sequence: LinkedInSequence,
    *,
    audience_filter: dict | None = None,
    user=None,
    limit: int | None = 5000,
) -> dict:
    from apps.linkedin_campaigns.services.audience import build_audience_queryset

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
        LinkedInSequenceEnrollment.objects.filter(sequence=sequence).values_list(
            'lead_id', flat=True
        )
    )

    from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInConnectionStatus
    from apps.linkedin_campaigns.services.sender_pool import normalize_connection_pool, distribute_leads_to_accounts

    pool = normalize_connection_pool(sequence.sender_pool)
    conn_ids = [item['connection_id'] for item in pool] if pool else []
    if not conn_ids and sequence.sender_connection_id:
        conn_ids = [str(sequence.sender_connection_id)]

    connections = list(LinkedInConnection.objects.filter(
        workspace_id=sequence.workspace_id,
        id__in=conn_ids,
        status=LinkedInConnectionStatus.CONNECTED,
    )) if conn_ids else []

    if not connections and sequence.sender_connection:
        connections = [sequence.sender_connection]

    leads_to_enroll = []
    skipped_ids = []
    for lead in qs.iterator(chunk_size=200):
        if lead.id in already:
            skipped_ids.append(str(lead.id))
        else:
            leads_to_enroll.append(lead)

    assignments = distribute_leads_to_accounts(leads_to_enroll, connections)

    enrolled_ids = []
    for lead, assigned_conn in assignments:
        result = enroll_lead_in_sequence(sequence, lead, force=True, assigned_connection=assigned_conn)
        if result:
            enrolled_ids.append(str(lead.id))
            already.add(lead.id)
        else:
            skipped_ids.append(str(lead.id))

    if enrolled_ids:
        from apps.linkedin_campaigns.services.progressive_scheduler import reschedule_sequence_enrollments_progressively
        reschedule_sequence_enrollments_progressively(sequence)

    return {
        'enrolled': enrolled_ids,
        'skipped': skipped_ids,
        'matched': total_matching,
        'enrolled_count': len(enrolled_ids),
        'skipped_count': len(skipped_ids),
        'truncated': limit is not None and total_matching > limit,
    }


def audience_sync_enabled(sequence: LinkedInSequence) -> bool:
    if sequence.trigger_type != LinkedInSequenceTriggerType.AUDIENCE:
        return False
    conditions = sequence.trigger_conditions or {}
    return conditions.get('audience_sync', True) is not False


def _slot_enrollment_on_account_queue(
    sequence: LinkedInSequence,
    enrollment: LinkedInSequenceEnrollment,
) -> None:
    if not enrollment.sender_connection_id or not enrollment.next_send_at:
        return

    from apps.linkedin_campaigns.services.progressive_scheduler import (
        get_next_slot_for_account,
    )

    earliest = max(enrollment.next_send_at, timezone.now())
    try:
        slot = get_next_slot_for_account(
            enrollment.sender_connection_id,
            sequence,
            earliest,
            exclude_enrollment_id=enrollment.id,
            action_type=getattr(enrollment.current_step, 'action_type', None),
        )
    except Exception:
        return
    if slot and slot != enrollment.next_send_at:
        enrollment.next_send_at = slot
        enrollment.save(update_fields=['next_send_at'])


def maybe_enroll_lead_in_synced_audiences(
    lead: Lead,
) -> list[LinkedInSequenceEnrollment]:
    if not lead.workspace_id or not (lead.linkedin_url or '').strip():
        return []

    from apps.linkedin_campaigns.services.audience import build_audience_queryset

    sequences = LinkedInSequence.objects.filter(
        workspace_id=lead.workspace_id,
        status=LinkedInSequenceStatus.ACTIVE,
        trigger_type=LinkedInSequenceTriggerType.AUDIENCE,
    ).prefetch_related('steps')

    enrolled = []
    for sequence in sequences:
        if not audience_sync_enabled(sequence):
            continue
        if LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence,
            lead=lead,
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
        enrollment = enroll_lead_in_sequence(sequence, lead)
        if enrollment:
            _slot_enrollment_on_account_queue(sequence, enrollment)
            enrolled.append(enrollment)
    return enrolled


def sync_audience_for_sequence(
    sequence: LinkedInSequence,
    *,
    limit: int | None = 2000,
) -> dict:
    from apps.linkedin_campaigns.services.audience import build_audience_queryset

    qs = build_audience_queryset(
        sequence.workspace_id,
        sequence.trigger_conditions or {},
        require_consent=bool(sequence.require_consent),
        user=None,
    ).exclude(
        pk__in=LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence,
        ).values('lead_id')
    ).order_by('created_at')
    if limit is not None:
        qs = qs[:limit]

    enrolled_ids = []
    for lead in qs.iterator(chunk_size=200):
        enrollment = enroll_lead_in_sequence(sequence, lead)
        if not enrollment:
            continue
        _slot_enrollment_on_account_queue(sequence, enrollment)
        enrolled_ids.append(str(lead.id))

    return {'enrolled': enrolled_ids, 'enrolled_count': len(enrolled_ids)}


def sync_active_audience_sequences(
    *,
    sequence_limit: int = 50,
    per_sequence_limit: int = 2000,
) -> dict:
    sequences = (
        LinkedInSequence.objects.filter(
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.AUDIENCE,
        )
        .order_by('updated_at')[:sequence_limit]
    )
    checked = 0
    enrolled_total = 0
    for sequence in sequences:
        if not audience_sync_enabled(sequence):
            continue
        checked += 1
        result = sync_audience_for_sequence(sequence, limit=per_sequence_limit)
        enrolled_total += result.get('enrolled_count') or 0
    return {'checked': checked, 'enrolled': enrolled_total}
