
from __future__ import annotations

from datetime import timezone as dt_timezone
import logging
import zoneinfo
from datetime import datetime, timedelta
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.linkedin_campaigns.models import (
    LinkedInEnrollmentStatus,
    LinkedInSequence,
    LinkedInSequenceActionType,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSendLog,
    LinkedInSendLogStatus,
)
from apps.linkedin_campaigns.services.unipile_client import Unipile

logger = logging.getLogger(__name__)


def _compute_send_window_adjusted_time(
    sequence: LinkedInSequence,
    dt: datetime,
    *,
    step: 'LinkedInSequenceStep | None' = None,
) -> datetime:
    try:
        tz = zoneinfo.ZoneInfo(sequence.timezone or 'UTC')
    except Exception:
        tz = zoneinfo.ZoneInfo('UTC')

    local = dt.astimezone(tz)

    if step and (step.configured_at or step.scheduled_at):
        try:
            explicit_dt = step.configured_at or step.scheduled_at
            return explicit_dt.astimezone(timezone.get_current_timezone())
        except Exception:
            pass
    elif step and step.send_time:
        target_time = step.send_time
        adjusted = local.replace(
            hour=target_time.hour,
            minute=target_time.minute,
            second=0,
            microsecond=0,
        )
        if adjusted <= local:
            adjusted = adjusted + timedelta(days=1)
        local = adjusted

    if step and step.schedule_days:
        allowed_days = [int(d) for d in step.schedule_days if isinstance(d, (int, str)) and str(d).isdigit()]
        if allowed_days:
            for _ in range(7):
                if local.weekday() in allowed_days:
                    break
                local = local + timedelta(days=1)
                if step.send_time:
                    local = local.replace(
                        hour=step.send_time.hour,
                        minute=step.send_time.minute,
                        second=0,
                        microsecond=0,
                    )

    raw_weekdays = getattr(sequence, 'send_weekdays', None)
    allowed_weekdays = (
        set(int(d) for d in raw_weekdays if isinstance(d, (int, str)) and str(d).isdigit())
        if isinstance(raw_weekdays, list) and len(raw_weekdays) > 0
        else {0, 1, 2, 3, 4}
    )

    if sequence.send_window_start and sequence.send_window_end:
        start = sequence.send_window_start
        end = sequence.send_window_end

        if not (start <= local.time() <= end) or local.weekday() not in allowed_weekdays:
            if local.time() < start and local.weekday() in allowed_weekdays:
                local = local.replace(
                    hour=start.hour,
                    minute=start.minute,
                    second=0,
                    microsecond=0,
                )
            else:
                local = (local + timedelta(days=1)).replace(
                    hour=start.hour,
                    minute=start.minute,
                    second=0,
                    microsecond=0,
                )
                for _ in range(7):
                    if local.weekday() in allowed_weekdays:
                        break
                    local = local + timedelta(days=1)
    else:
        for _ in range(7):
            if local.weekday() in allowed_weekdays:
                break
            local = local + timedelta(days=1)

    return local.astimezone(timezone.get_current_timezone())


@transaction.atomic
def compile_react_flow_to_sequence_steps(sequence: LinkedInSequence) -> list[LinkedInSequenceStep]:
    graph = sequence.dag_graph or {}
    nodes = graph.get('nodes', [])
    edges = graph.get('edges', [])

    if not nodes:
        return list(sequence.steps.all())

    node_dict: dict[str, dict] = {n['id']: n for n in nodes if 'id' in n}
    outgoing_yes: dict[str, str] = {}
    outgoing_no: dict[str, str] = {}
    outgoing_default: dict[str, str] = {}
    incoming_counts: dict[str, int] = {n_id: 0 for n_id in node_dict}

    for e in edges:
        src = e.get('source')
        tgt = e.get('target')
        handle = e.get('sourceHandle') or e.get('label') or ''
        if src in node_dict and tgt in node_dict:
            incoming_counts[tgt] = incoming_counts.get(tgt, 0) + 1
            handle_lower = handle.lower()
            if handle_lower in ('yes', 'true', 'connected', 'accepted', 'replied'):
                outgoing_yes[src] = tgt
            elif handle_lower in ('no', 'false', 'not_connected', 'pending', 'no_reply', 'ignored', 'not_accepted'):
                outgoing_no[src] = tgt
            else:
                outgoing_default[src] = tgt

    roots = [n_id for n_id, count in incoming_counts.items() if count == 0]
    if not roots and nodes:
        roots = [nodes[0]['id']]

    visited_order: list[str] = []
    queue = list(roots)
    seen = set()

    while queue:
        curr = queue.pop(0)
        if curr in seen:
            continue
        seen.add(curr)
        visited_order.append(curr)

        next_nodes = [
            outgoing_default.get(curr),
            outgoing_yes.get(curr),
            outgoing_no.get(curr),
        ]
        for nxt in next_nodes:
            if nxt and nxt not in seen and nxt in node_dict:
                queue.append(nxt)

    # The builder keys a saved step's node by the step's own id, not its node_id, so
    # match on either. Matching on node_id alone made every save create a fresh copy
    # of every step while the old ones, still holding leads, stayed behind.
    existing_steps = list(sequence.steps.all().order_by('step_order', 'created_at'))
    step_ids = {str(step.id) for step in existing_steps}
    existing_by_node: dict[str, LinkedInSequenceStep] = {}
    unmatched_steps: list[LinkedInSequenceStep] = []
    for existing in existing_steps:
        if str(existing.id) in node_dict:
            existing_by_node[str(existing.id)] = existing
        elif (
            existing.node_id
            and existing.node_id not in existing_by_node
            and existing.node_id not in step_ids
        ):
            existing_by_node[existing.node_id] = existing
        else:
            unmatched_steps.append(existing)

    step_record_map: dict[str, LinkedInSequenceStep] = {}
    created_steps: list[LinkedInSequenceStep] = []

    for order, node_id in enumerate(visited_order, start=1):
        node_raw = node_dict[node_id]
        data = node_raw.get('data', {})
        node_type = node_raw.get('type') or data.get('type') or 'action'

        if node_type in ('start', 'trigger'):
            continue

        step_type = 'action'
        if node_type in ('delay', 'wait'):
            step_type = 'delay'
        elif node_type in ('condition', 'branch'):
            step_type = 'condition'

        action_type = data.get('action_type') or data.get('action') or 'message'
        if step_type == 'delay' and action_type == 'message':
            action_type = LinkedInSequenceActionType.WAIT
        elif step_type == 'condition' and action_type in ('message', 'action'):
            action_type = LinkedInSequenceActionType.CHECK_CONNECTION

        raw_date = data.get('date') or data.get('scheduled_date')
        raw_time = data.get('time') or data.get('scheduled_time')
        raw_tz = data.get('timezone') or sequence.timezone or 'UTC'

        configured_dt = None
        scheduled_dt = None

        if raw_date:
            try:
                tz_obj = zoneinfo.ZoneInfo(raw_tz)
            except Exception:
                tz_obj = zoneinfo.ZoneInfo('UTC')

            time_str = raw_time if raw_time else '09:00'
            date_str = str(raw_date).strip()

            try:
                combined_str = f"{date_str} {time_str}"
                local_dt = datetime.strptime(combined_str, '%Y-%m-%d %H:%M')
                local_dt = local_dt.replace(tzinfo=tz_obj)

                configured_dt = local_dt.astimezone(dt_timezone.utc)
                scheduled_dt = configured_dt
            except Exception as parse_err:
                logger.warning("Could not parse date/time '%s %s': %s", date_str, time_str, parse_err)

        if not configured_dt and data.get('scheduled_at'):
            try:
                if isinstance(data['scheduled_at'], str):
                    configured_dt = datetime.fromisoformat(data['scheduled_at'].replace('Z', '+00:00'))
                    scheduled_dt = configured_dt
            except Exception:
                pass

        raw_send_note = data.get('send_note')
        send_note = True if raw_send_note is None else bool(raw_send_note)
        message_text = data.get('message_text') or data.get('content') or ''
        is_invite_action = action_type in (
            LinkedInSequenceActionType.CONNECTION_REQUEST,
            LinkedInSequenceActionType.INVITE,
            'connection_request',
            'invite',
        )
        if is_invite_action and not send_note:
            message_text = ''

        node_fields = {
            'step_order': order,
            'step_type': step_type,
            'action_type': action_type,
            'condition_type': data.get('condition_type') or data.get('condition') or '',
            'delay_days': int(data.get('delay_days') or data.get('days') or 0),
            'delay_hours': int(data.get('delay_hours') or data.get('hours') or 0),
            'delay_minutes': int(data.get('delay_minutes') or data.get('minutes') or 0),
            'message_text': message_text,
            'send_note': send_note,
            'configured_at': configured_dt,
            'scheduled_at': scheduled_dt or configured_dt,
            'timezone': raw_tz,
            'is_enabled': data.get('is_enabled', True),
        }

        step = existing_by_node.get(node_id)
        if step is None:
            step = LinkedInSequenceStep.objects.create(
                sequence=sequence, node_id=node_id, **node_fields,
            )
        else:
            changed = [f for f, value in node_fields.items() if getattr(step, f) != value]
            if changed:
                for field in changed:
                    setattr(step, field, node_fields[field])
                step.save(update_fields=changed + ['updated_at'])

        step_record_map[node_id] = step
        created_steps.append(step)

    for node_id, step in step_record_map.items():
        yes_target_id = outgoing_yes.get(node_id)
        no_target_id = outgoing_no.get(node_id)
        default_target_id = outgoing_default.get(node_id)

        if not yes_target_id and default_target_id:
            yes_target_id = default_target_id

        next_yes = step_record_map.get(yes_target_id) if yes_target_id else None
        next_no = step_record_map.get(no_target_id) if no_target_id else None

        if (step.next_step_yes_id, step.next_step_no_id) != (
            getattr(next_yes, 'id', None), getattr(next_no, 'id', None),
        ):
            step.next_step_yes = next_yes
            step.next_step_no = next_no
            step.save(update_fields=['next_step_yes', 'next_step_no', 'updated_at'])

    prune_obsolete_sequence_steps(unmatched_steps + [
        step for node_id, step in existing_by_node.items()
        if node_id not in step_record_map
    ])

    validate_sequence_step_schedule(created_steps)

    return created_steps


def step_has_history(step: LinkedInSequenceStep) -> bool:
    return (
        step.active_enrollments.exists()
        or step.executions.exists()
        or step.send_logs.exists()
        or step.message_histories.exists()
    )


def prune_obsolete_sequence_steps(steps: list[LinkedInSequenceStep]) -> int:
    deleted = 0
    for step in steps:
        if step_has_history(step):
            logger.info(
                'Step %s (%s) left the canvas but still has history — keeping the row.',
                step.id, step.action_type,
            )
            continue
        step.delete()
        deleted += 1
    return deleted


def validate_sequence_step_schedule(steps: list[LinkedInSequenceStep]) -> None:
    sorted_steps = sorted(steps, key=lambda s: s.step_order)
    last_dt = None
    last_order = None

    for step in sorted_steps:
        step_dt = step.scheduled_at or step.configured_at
        if not step_dt:
            continue
        if last_dt and step_dt < last_dt:
            from django.core.exceptions import ValidationError
            raise ValidationError(
                f"Invalid step schedule order: Step {step.step_order} ({step_dt.isoformat()}) "
                f"cannot be scheduled before Step {last_order} ({last_dt.isoformat()})."
            )
        last_dt = step_dt
        last_order = step.step_order



def evaluate_condition_node(
    enrollment: LinkedInSequenceEnrollment, step: LinkedInSequenceStep
) -> bool | None:
    lead = enrollment.lead
    condition = step.condition_type or 'is_connected'
    print(f"\n[LINKEDIN CONDITION] Evaluating Condition '{condition}' for Lead: {lead.display_name or lead.email} ({lead.linkedin_url})")

    if condition in ('has_replied', 'replied'):
        has_replied = enrollment.status == LinkedInEnrollmentStatus.REPLIED or enrollment.send_logs.filter(
            replied_at__isnull=False
        ).exists()
        print(f"[LINKEDIN CONDITION RESULT] has_replied = {has_replied} for {lead.display_name}")
        return has_replied

    if condition in ('is_connected', 'accepted_invite', 'connected', 'check_connection'):
        from apps.linkedin_campaigns.services.lead_state import resolve_lead_linkedin_state

        connection = enrollment.sender_connection or enrollment.sequence.sender_connection
        if not connection:
            from apps.linkedin_campaigns.services.sender_pool import resolve_sequence_connection
            connection = resolve_sequence_connection(enrollment.sequence)

        from apps.linkedin_campaigns.services.sender_reassignment import acceptance_connection
        connection = acceptance_connection(enrollment, fallback=connection)

        try:
            client = Unipile()
        except Exception:
            client = None

        state = resolve_lead_linkedin_state(enrollment, connection, client=client)
        print(
            f"[LINKEDIN CONDITION RESULT] {state} for {lead.display_name or lead.email}"
            + (f" | error={state.error}" if state.error else "")
        )
        if not state.is_resolved:
            return None
        return state.is_connected

    print(f"[LINKEDIN CONDITION RESULT] Unknown condition '{condition}'. Result = UNKNOWN (deferring)")
    return None


UNKNOWN_STATE_RETRY_HOURS = 2

ACCEPTANCE_RECHECK_HOURS = 2


def schedule_acceptance_recheck(
    enrollment: LinkedInSequenceEnrollment,
    step: LinkedInSequenceStep,
) -> None:
    enrollment.status = LinkedInEnrollmentStatus.CONNECTION_SENT
    enrollment.current_step = step
    enrollment.current_step_order = step.step_order
    enrollment.last_sent_at = timezone.now()
    enrollment.next_send_at = _compute_send_window_adjusted_time(
        enrollment.sequence,
        timezone.now() + timedelta(hours=ACCEPTANCE_RECHECK_HOURS),
        step=None,
    )
    enrollment.save(update_fields=[
        'status', 'current_step', 'current_step_order', 'last_sent_at', 'next_send_at',
    ])
    lead_name = enrollment.lead.display_name or enrollment.lead.email or str(enrollment.lead.id)
    logger.info(
        "Invitation sent to Lead %s — holding on the invite node; acceptance re-check at %s",
        lead_name, enrollment.next_send_at.isoformat(),
    )


def _close_condition_step_execution(
    enrollment: LinkedInSequenceEnrollment,
    step: LinkedInSequenceStep,
) -> None:
    from apps.linkedin_campaigns.models import LinkedInStepExecutionStatus
    from apps.linkedin_campaigns.services.send_orchestrator import record_step_execution

    now = timezone.now()
    try:
        record_step_execution(
            sequence=enrollment.sequence,
            enrollment=enrollment,
            step=step,
            connection=enrollment.sender_connection,
            status=LinkedInStepExecutionStatus.SUCCESS,
            configured_at=step.configured_at,
            scheduled_at=enrollment.next_send_at,
            started_at=now,
            completed_at=now,
        )
    except Exception as exec_err:
        logger.warning(
            'Could not close condition step execution for enrollment %s step %s: %s',
            enrollment.id, step.id, exec_err,
        )


def _defer_for_unknown_state(
    enrollment: LinkedInSequenceEnrollment,
    step: LinkedInSequenceStep,
    reason: str,
) -> dict:
    from apps.linkedin_campaigns.services.lead_state import ConnectionState, log_sequence_decision

    retry_at = timezone.now() + timedelta(hours=UNKNOWN_STATE_RETRY_HOURS)
    enrollment.next_send_at = retry_at
    enrollment.save(update_fields=['next_send_at'])
    log_sequence_decision(
        enrollment.lead,
        step=step.action_type,
        connection_state=ConnectionState.UNKNOWN,
        reason=reason,
        action='RETRY',
        branch='NONE',
        retry_at=retry_at.isoformat(),
    )
    return {
        'status': 'deferred',
        'reason': reason,
        'state': 'unknown',
        'until': retry_at.isoformat(),
    }


def resolve_next_step(
    step: LinkedInSequenceStep | None,
    branch_result: bool | None = None,
) -> LinkedInSequenceStep | None:
    if not step:
        return None
    if branch_result is True:
        return step.next_step_yes
    if branch_result is False:
        return step.next_step_no
    return step.next_step_yes


def advance_enrollment_to_step(
    enrollment: LinkedInSequenceEnrollment,
    next_step: LinkedInSequenceStep | None,
    *,
    delay_base_time: datetime | None = None,
) -> None:
    lead_name = enrollment.lead.display_name or enrollment.lead.email or str(enrollment.lead.id)
    if not next_step:
        enrollment.status = LinkedInEnrollmentStatus.COMPLETED
        enrollment.next_send_at = None
        enrollment.completed_at = timezone.now()
        enrollment.save(update_fields=['status', 'next_send_at', 'completed_at'])
        logger.info("Sequence '%s' COMPLETED for Lead %s!", enrollment.sequence.name, lead_name)
        return

    if next_step and (getattr(next_step, 'delay_days', 0) > 0 or getattr(next_step, 'delay_hours', 0) > 0 or getattr(next_step, 'delay_minutes', 0) > 0):
        base = delay_base_time or timezone.now()
        delay = timedelta(
            days=getattr(next_step, 'delay_days', 0),
            hours=getattr(next_step, 'delay_hours', 0),
            minutes=getattr(next_step, 'delay_minutes', 0),
        )
        candidate_time = base + delay
    else:
        candidate_time = delay_base_time or timezone.now()

    if next_step and (next_step.scheduled_at or next_step.configured_at):
        next_send_at = _compute_send_window_adjusted_time(
            enrollment.sequence,
            next_step.scheduled_at or next_step.configured_at,
            step=next_step,
        )
    elif enrollment.sender_connection_id and next_step and next_step.step_type != 'delay':
        try:
            from apps.linkedin_campaigns.services.progressive_scheduler import get_next_slot_for_account
            next_send_at = get_next_slot_for_account(
                connection_id=enrollment.sender_connection_id,
                sequence=enrollment.sequence,
                earliest_eligible=candidate_time,
                exclude_enrollment_id=enrollment.id,
                action_type=next_step.action_type,
            )
        except Exception as slot_err:
            logger.warning('get_next_slot_for_account failed for enrollment %s: %s — falling back', enrollment.id, slot_err)
            next_send_at = _compute_send_window_adjusted_time(
                enrollment.sequence, candidate_time, step=next_step
            )
    else:
        next_send_at = _compute_send_window_adjusted_time(
            enrollment.sequence, candidate_time, step=next_step
        )

    enrollment.current_step = next_step
    enrollment.current_step_order = next_step.step_order
    enrollment.next_send_at = next_send_at
    enrollment.wait_until = candidate_time if next_step.step_type == 'delay' else None
    enrollment.save(
        update_fields=[
            'current_step',
            'current_step_order',
            'next_send_at',
            'wait_until',
        ]
    )

    if next_step:
        try:
            from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus
            attempt_num = LinkedInStepExecution.objects.filter(
                enrollment=enrollment, step=next_step
            ).count() + 1
            LinkedInStepExecution.objects.update_or_create(
                enrollment=enrollment,
                step=next_step,
                attempt_number=attempt_num,
                defaults={
                    'workspace_id': enrollment.sequence.workspace_id,
                    'sequence': enrollment.sequence,
                    'sender_connection': enrollment.sender_connection,
                    'configured_at': next_step.configured_at or next_send_at,
                    'scheduled_at': next_send_at,
                    'status': LinkedInStepExecutionStatus.SCHEDULED,
                },
            )
        except Exception as st_err:
            logger.warning("Could not persist SCHEDULED StepExecution for enrollment %s: %s", enrollment.id, st_err)

    logger.info("Advancing Lead %s to Step '%s' (Order #%d) | Scheduled next_send_at: %s", lead_name, next_step.action_type, next_step.step_order, next_send_at)



def repair_sequence_step_orders(sequence: LinkedInSequence) -> list[LinkedInSequenceStep]:
    steps = list(sequence.steps.filter(is_enabled=True))
    if not steps:
        return []

    child_ids = set()
    for s in steps:
        if s.next_step_yes_id:
            child_ids.add(s.next_step_yes_id)
        if s.next_step_no_id:
            child_ids.add(s.next_step_no_id)

    root_candidates = [s for s in steps if s.id not in child_ids]
    if not root_candidates:
        root_candidates = sorted(steps, key=lambda x: x.step_order)
    else:
        root_candidates.sort(key=lambda x: x.step_order)

    ordered_steps = []
    visited = set()
    queue = list(root_candidates)

    while queue:
        curr = queue.pop(0)
        if curr.id in visited:
            continue
        visited.add(curr.id)
        ordered_steps.append(curr)

        if curr.next_step_yes and curr.next_step_yes.id not in visited:
            queue.append(curr.next_step_yes)
        if curr.next_step_no and curr.next_step_no.id not in visited:
            queue.append(curr.next_step_no)

    for s in steps:
        if s.id not in visited:
            ordered_steps.append(s)
            visited.add(s.id)

    for idx, s in enumerate(ordered_steps, start=1):
        if s.step_order != idx:
            s.step_order = idx
            s.save(update_fields=['step_order'])

    return ordered_steps


def evaluate_next_sequence_step(enrollment: LinkedInSequenceEnrollment, max_depth: int = 5) -> dict:
    sequence = enrollment.sequence
    lead_name = enrollment.lead.display_name or enrollment.lead.email or str(enrollment.lead.id)

    for _ in range(max_depth):
        if sequence.status not in (LinkedInSequenceStatus.ACTIVE, LinkedInSequenceStatus.RUNNING):
            logger.info("Sequence '%s' is not active (status: %s). Skipping Lead %s.", sequence.name, sequence.status, lead_name)
            return {'status': 'skipped', 'reason': 'sequence_not_active'}

        allowed_enrollment_statuses = (
            LinkedInEnrollmentStatus.ACTIVE,
            LinkedInEnrollmentStatus.RUNNING,
            LinkedInEnrollmentStatus.QUEUED,
            LinkedInEnrollmentStatus.WAITING,
            LinkedInEnrollmentStatus.PENDING,
            LinkedInEnrollmentStatus.CONNECTED,
            LinkedInEnrollmentStatus.CONNECTION_SENT,
            LinkedInEnrollmentStatus.MESSAGE_SENT,
        )
        if enrollment.status not in allowed_enrollment_statuses:
            logger.info("Skipping Lead %s: Enrollment status is '%s'.", lead_name, enrollment.status)
            return {'status': 'skipped', 'reason': f'enrollment_status_{enrollment.status}'}

        now = timezone.now()
        if enrollment.next_send_at and enrollment.next_send_at > now:
            logger.info("Enrollment for Lead %s scheduled for future at %s (now: %s). Deferring.", lead_name, enrollment.next_send_at.isoformat(), now.isoformat())
            return {'status': 'scheduled', 'until': enrollment.next_send_at.isoformat()}

        step = enrollment.current_step
        if not step:
            repair_sequence_step_orders(sequence)
            step = sequence.steps.filter(is_enabled=True).order_by('step_order').first()
            if not step:
                enrollment.status = LinkedInEnrollmentStatus.COMPLETED
                enrollment.next_send_at = None
                enrollment.completed_at = now
                enrollment.save(update_fields=['status', 'next_send_at', 'completed_at'])
                logger.info("Sequence '%s' has no enabled steps for Lead %s. Marked COMPLETED.", sequence.name, lead_name)
                return {'status': 'completed', 'reason': 'no_steps'}
            enrollment.current_step = step
            enrollment.current_step_order = step.step_order
            enrollment.save(update_fields=['current_step', 'current_step_order'])

        logger.info("Evaluating Step '%s' (Order #%d) for Lead %s (%s)", step.action_type, step.step_order, lead_name, enrollment.lead.linkedin_url)

        if step.step_type == 'delay' or step.action_type in ('wait', 'delay'):
            if enrollment.wait_until and now < enrollment.wait_until:
                logger.info("Lead %s is waiting until %s", lead_name, enrollment.wait_until.isoformat())
                return {'status': 'waiting', 'until': enrollment.wait_until.isoformat()}
            logger.info("Delay completed for Lead %s. Advancing past delay step...", lead_name)
            advance_enrollment_to_step(enrollment, resolve_next_step(step))
            if enrollment.next_send_at and enrollment.next_send_at > timezone.now():
                return {'status': 'advanced_past_delay'}
            continue

        if step.step_type == 'condition' or step.action_type in ('condition', 'is_connected_branch'):
            res = evaluate_condition_node(enrollment, step)

            if res is None:
                return _defer_for_unknown_state(enrollment, step, 'condition_unresolved')

            target_step = resolve_next_step(step, branch_result=res)

            from apps.linkedin_campaigns.services.lead_state import (
                ConnectionState,
                log_sequence_decision,
            )
            log_sequence_decision(
                enrollment.lead,
                step=step.action_type,
                connection_state=ConnectionState.CONNECTED if res else ConnectionState.NOT_CONNECTED,
                branch='YES' if res else 'NO',
                next_node=target_step.action_type if target_step else 'END_OF_SEQUENCE',
            )
            _close_condition_step_execution(enrollment, step)
            advance_enrollment_to_step(enrollment, target_step)
            return {'status': 'evaluated_condition', 'result': res}

        if step.action_type in ('connection_request', 'invite', LinkedInSequenceActionType.CONNECTION_REQUEST, LinkedInSequenceActionType.INVITE) and enrollment.status == LinkedInEnrollmentStatus.CONNECTION_SENT:
            res = evaluate_condition_node(enrollment, step)

            if res is None:
                return _defer_for_unknown_state(enrollment, step, 'acceptance_unresolved')

            from apps.linkedin_campaigns.services.lead_state import (
                ConnectionState,
                InviteState,
                log_sequence_decision,
            )

            if res:
                target_step = resolve_next_step(step, branch_result=True)
                enrollment.status = LinkedInEnrollmentStatus.CONNECTED
                enrollment.save(update_fields=['status'])
                log_sequence_decision(
                    enrollment.lead,
                    step=step.action_type,
                    connection_state=ConnectionState.CONNECTED,
                    request_state=InviteState.ACCEPTED,
                    branch='ACCEPTED',
                    next_node=target_step.action_type if target_step else 'END_OF_SEQUENCE',
                )
                advance_enrollment_to_step(enrollment, target_step)
                return {'status': 'accepted', 'result': True}

            target_step = resolve_next_step(step, branch_result=False)
            if target_step:
                log_sequence_decision(
                    enrollment.lead,
                    step=step.action_type,
                    connection_state=ConnectionState.NOT_CONNECTED,
                    request_state=InviteState.SENT_PENDING,
                    branch='NOT_ACCEPTED',
                    next_node=target_step.action_type,
                )
                advance_enrollment_to_step(enrollment, target_step)
                return {'status': 'pending_branch', 'result': False}

            retry_at = timezone.now() + timedelta(hours=UNKNOWN_STATE_RETRY_HOURS)
            enrollment.next_send_at = retry_at
            enrollment.save(update_fields=['next_send_at'])
            logger.info("Connection Request PENDING for Lead %s. Retrying check at %s", lead_name, retry_at.isoformat())
            return {'status': 'deferred', 'reason': 'waiting_for_acceptance', 'until': retry_at.isoformat()}

        from apps.linkedin_campaigns.services.send_orchestrator import send_linkedin_sequence_step
        return send_linkedin_sequence_step(enrollment)

    return {'status': 'max_depth_reached'}
