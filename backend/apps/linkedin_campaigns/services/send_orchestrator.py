from datetime import timezone as dt_timezone
import logging
import re
import zoneinfo
from datetime import date, timedelta
from django.db import IntegrityError
from django.db.models import Max
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInEnrollmentStatus,
    LinkedInSendLog,
    LinkedInSendLogSource,
    LinkedInSendLogStatus,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStep,
    LinkedInSequenceActionType,
    LinkedInUnsubscribe,
    LinkedInSequenceStatus,
)
from apps.linkedin_campaigns.services.unipile_client import Unipile, UnipileError

logger = logging.getLogger(__name__)

MAX_STEP_FAILURE_RETRIES = 3


INMAIL_API_CONFIG_KEY = 'inmail_api'


def resolve_inmail_api(connection: LinkedInConnection, client: Unipile) -> str:
    cached = (connection.config or {}).get(INMAIL_API_CONFIG_KEY)
    if cached:
        return cached

    try:
        features = client.get_premium_features(connection.unipile_account_id)
    except Exception as exc:
        logger.warning(
            "Could not resolve premium features for connection %s (%s) — defaulting "
            "InMail to the classic product.", connection.id, exc,
        )
        return 'classic'

    api = 'sales_navigator' if 'sales_navigator' in features else 'classic'
    logger.info(
        "Resolved InMail product for connection %s: '%s' (premium features: %s)",
        connection.id, api, features or 'none',
    )

    config = dict(connection.config or {})
    config[INMAIL_API_CONFIG_KEY] = api
    connection.config = config
    connection.save(update_fields=['config', 'updated_at'])
    return api


def _is_account_not_found_error(exc: Exception) -> bool:
    if not isinstance(exc, UnipileError) or exc.status != 404:
        return False
    body = exc.body
    detail = ''
    if isinstance(body, dict):
        detail = str(body.get('detail') or body.get('title') or '')
    else:
        detail = str(body or '')
    return 'account not found' in detail.lower()


def _mark_connection_account_missing(connection: LinkedInConnection, exc: Exception) -> None:
    from apps.linkedin_campaigns.models import LinkedInConnectionStatus

    connection.status = LinkedInConnectionStatus.EXPIRED
    connection.last_error = (
        f'LinkedIn account not found at provider (reconnect required): {exc}'
    )[:2000]
    connection.save(update_fields=['status', 'last_error', 'updated_at'])

    from apps.linkedin_campaigns.services.sender_reassignment import (
        reassign_enrollments_for_unavailable_connection,
    )
    try:
        reassign_enrollments_for_unavailable_connection(connection)
    except Exception as reassign_err:
        logger.exception(
            'Could not reassign campaigns off missing account %s: %s',
            connection.id, reassign_err,
        )


def reserve_send_slot(sequence, connection, action_type) -> str | None:
    from apps.linkedin_campaigns.services.sender_pool import (
        atomic_increment_connection_send_count,
        atomic_increment_sequence_send_count,
        release_linkedin_send_capacity,
    )

    if not atomic_increment_connection_send_count(connection.id, action_type):
        return 'account'
    if not atomic_increment_sequence_send_count(sequence.id):
        release_linkedin_send_capacity(connection.id, action_type)
        return 'campaign'
    return None


def release_send_slot(sequence, connection, action_type) -> None:
    from apps.linkedin_campaigns.services.sender_pool import (
        release_linkedin_send_capacity,
        release_sequence_send_capacity,
    )

    release_linkedin_send_capacity(connection.id, action_type)
    release_sequence_send_capacity(sequence.id)


def _defer_enrollment_for_account_capacity(enrollment, sequence, connection, step, limit='account') -> dict:
    from apps.linkedin_campaigns.services.progressive_scheduler import (
        get_next_slot_for_account,
        get_next_valid_send_day,
        parse_allowed_weekdays,
    )

    allowed_wk = parse_allowed_weekdays(sequence)
    win_start_time = sequence.send_window_start or __import__('datetime').time(9, 0)
    next_d = get_next_valid_send_day(date.today() + timedelta(days=1), allowed_wk, sequence.start_date)
    earliest_eligible = timezone.make_aware(
        timezone.datetime.combine(next_d, win_start_time),
        zoneinfo.ZoneInfo(sequence.timezone or 'UTC'),
    )
    retry_at = get_next_slot_for_account(
        connection.id, sequence, earliest_eligible,
        exclude_enrollment_id=enrollment.id, action_type=step.action_type,
    )
    enrollment.next_send_at = retry_at
    enrollment.save(update_fields=['next_send_at'])
    logger.info(
        "Enrollment %s deferred: %s daily limit reached for action '%s'. Deferred until %s",
        enrollment.id, 'campaign' if limit == 'campaign' else f'connection {connection.id}',
        step.action_type, retry_at.isoformat(),
    )
    return {
        'status': 'deferred',
        'reason': (
            'campaign_daily_limit_reached' if limit == 'campaign'
            else 'account_daily_limit_reached'
        ),
        'until': retry_at.isoformat(),
    }


def extract_linkedin_slug(url: str) -> str:
    url = url.strip().rstrip('/')
    match = re.search(r'/in/([^/?#]+)', url)
    if match:
        return match.group(1)
    parts = url.split('/')
    if parts:
        return parts[-1]
    return url


def render_linkedin_content(text: str, lead: Lead, sender_name: str = "") -> str:
    t = text or ""
    replacements = {
        "{first_name}": lead.first_name or "",
        "[FIRST_NAME]": lead.first_name or "",
        "[first_name]": lead.first_name or "",
        "{{First Name}}": lead.first_name or "",
        "{last_name}": lead.last_name or "",
        "[LAST_NAME]": lead.last_name or "",
        "[last_name]": lead.last_name or "",
        "{display_name}": lead.display_name or "",
        "[DISPLAY_NAME]": lead.display_name or "",
        "{company}": lead.company or "",
        "[COMPANY]": lead.company or "",
        "{{Industry/Area}}": lead.company or "",
        "{job_title}": lead.job_title or "",
        "[JOB_TITLE]": lead.job_title or "",
        "{{Sender Name}}": sender_name or "",
    }
    for key, val in replacements.items():
        t = t.replace(key, val)
    return t



def is_linkedin_unsubscribed(workspace_id, linkedin_url: str) -> bool:
    url = linkedin_url.strip()
    return LinkedInUnsubscribe.objects.filter(
        workspace_id=workspace_id,
        linkedin_url=url,
    ).exists()


def record_linkedin_unsubscribe(workspace_id, linkedin_url: str) -> LinkedInUnsubscribe:
    url = linkedin_url.strip()
    unsub, created = LinkedInUnsubscribe.objects.get_or_create(
        workspace_id=workspace_id,
        linkedin_url=url,
    )
    return unsub


def _get_or_create_send_log(
    *,
    workspace_id,
    lead: Lead,
    recipient_linkedin_url: str,
    enrollment: LinkedInSequenceEnrollment | None = None,
    step: LinkedInSequenceStep | None = None,
    connection: LinkedInConnection | None = None,
) -> LinkedInSendLog | None:
    try:
        if enrollment is not None and step is not None:
            log, created = LinkedInSendLog.objects.get_or_create(
                sequence_enrollment=enrollment,
                sequence_step=step,
                defaults={
                    'workspace_id': workspace_id,
                    'lead': lead,
                    'recipient_linkedin_url': recipient_linkedin_url,
                    'sender_connection': connection,
                    'status': LinkedInSendLogStatus.QUEUED,
                    'source': LinkedInSendLogSource.SEQUENCE,
                },
            )
            if not created and log.status == LinkedInSendLogStatus.SENT:
                return None
            return log
        else:
            return None
    except IntegrityError:
        return None


def is_first_degree_connection(raw_dist: any) -> bool:
    if raw_dist is None:
        return False
    if raw_dist in (1, "1", 1.0, True):
        return True
    dist_str = str(raw_dist).upper().strip()
    if dist_str in ("1", "1ST", "FIRST", "FIRST_DEGREE", "DISTANCE_1", "DISTANCE_1ST", "TRUE", "CONNECTED", "DIRECT", "ACCEPTED"):
        return True
    return any(k in dist_str for k in ("FIRST", "1ST", "DISTANCE_1", "CONNECTED"))


def is_connected_from_profile(profile: dict) -> bool:
    if profile.get('is_connection') is True or profile.get('is_first_degree') is True:
        return True
    if profile.get('is_connected') is True:
        return True

    relation_type = str(profile.get('relation_type') or '').upper().strip()
    connection_state = str(profile.get('connection_state') or '').upper().strip()
    connection_status = str(profile.get('connection_status') or '').upper().strip()
    network_distance = profile.get('network_distance') or profile.get('distance') or profile.get('networkDistance')

    if relation_type in ('FIRST_DEGREE', 'CONNECTED', '1ST', 'FIRST', '1'):
        return True
    if connection_state in ('CONNECTED', 'FIRST_DEGREE', 'ACCEPTED', '1'):
        return True
    if connection_status in ('CONNECTED', 'FIRST_DEGREE', 'ACCEPTED', '1'):
        return True

    return is_first_degree_connection(network_distance)


_OUTBOUND_ACTIONS = frozenset({
    'message', 'direct_message', 'inmail', 'connection_request', 'invite',
})


def record_step_execution(*, sequence, enrollment, step, connection, status, **fields):
    from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus

    values = {'sender_connection': connection, 'status': status, **fields}

    open_execution = LinkedInStepExecution.objects.filter(
        enrollment=enrollment,
        step=step,
        status__in=(
            LinkedInStepExecutionStatus.SCHEDULED,
            LinkedInStepExecutionStatus.RUNNING,
        ),
    ).order_by('-attempt_number').first()

    if open_execution is not None:
        for field, value in values.items():
            setattr(open_execution, field, value)
        open_execution.save()
        return open_execution

    next_attempt = (
        LinkedInStepExecution.objects.filter(enrollment=enrollment, step=step)
        .aggregate(highest=Max('attempt_number'))['highest'] or 0
    ) + 1
    return LinkedInStepExecution.objects.create(
        workspace_id=sequence.workspace_id,
        sequence=sequence,
        enrollment=enrollment,
        step=step,
        attempt_number=next_attempt,
        **values,
    )


STEP_CLAIM_LEASE = timedelta(minutes=30)


def claim_step_for_send(*, sequence, enrollment, step, connection) -> bool:
    from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus
    from django.db.models import Q

    now = timezone.now()
    expired = now - STEP_CLAIM_LEASE

    open_row = LinkedInStepExecution.objects.filter(
        enrollment=enrollment,
        step=step,
        status__in=(
            LinkedInStepExecutionStatus.SCHEDULED,
            LinkedInStepExecutionStatus.RUNNING,
        ),
    ).order_by('-attempt_number').first()

    if open_row is not None:
        claimable = Q(status=LinkedInStepExecutionStatus.SCHEDULED) | (
            Q(status=LinkedInStepExecutionStatus.RUNNING)
            & (Q(started_at__lt=expired) | Q(started_at__isnull=True))
        )
        won = LinkedInStepExecution.objects.filter(Q(pk=open_row.pk) & claimable).update(
            status=LinkedInStepExecutionStatus.RUNNING,
            started_at=now,
            sender_connection=connection,
            updated_at=now,
        )
        if won != 1:
            logger.info(
                'Step %s for enrollment %s is already being sent by another worker — skipping.',
                step.id, enrollment.id,
            )
        return won == 1

    next_attempt = (
        LinkedInStepExecution.objects.filter(enrollment=enrollment, step=step)
        .aggregate(highest=Max('attempt_number'))['highest'] or 0
    ) + 1
    try:
        LinkedInStepExecution.objects.create(
            workspace_id=sequence.workspace_id,
            sequence=sequence,
            enrollment=enrollment,
            step=step,
            sender_connection=connection,
            attempt_number=next_attempt,
            status=LinkedInStepExecutionStatus.RUNNING,
            scheduled_at=enrollment.next_send_at,
            configured_at=step.configured_at,
            started_at=now,
        )
    except IntegrityError:
        logger.info(
            'Lost the race to claim step %s for enrollment %s — another worker has it.',
            step.id, enrollment.id,
        )
        return False
    return True


def cancel_pending_step_executions(enrollment, note: str) -> int:
    from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus

    return LinkedInStepExecution.objects.filter(
        enrollment=enrollment,
        status=LinkedInStepExecutionStatus.SCHEDULED,
    ).update(
        status=LinkedInStepExecutionStatus.SKIPPED,
        completed_at=timezone.now(),
        error_message=note[:2000],
    )


def _stop_for_reply_before_send(enrollment, sequence, step) -> bool:
    if step.action_type not in _OUTBOUND_ACTIONS:
        return False
    if not getattr(sequence, 'stop_on_reply', True):
        return False

    from apps.linkedin_campaigns.services.reply_detection import (
        check_linkedin_enrollment_for_reply,
        mark_linkedin_enrollment_replied,
    )

    replied_log = enrollment.send_logs.filter(replied_at__isnull=False).order_by('-replied_at').first()
    if enrollment.status == LinkedInEnrollmentStatus.REPLIED or replied_log:
        mark_linkedin_enrollment_replied(enrollment, replied_log)
        cancelled = cancel_pending_step_executions(enrollment, 'Lead replied — follow-up cancelled')
        _log_reply_stop(enrollment.lead, step, cancelled)
        return True

    try:
        stopped = check_linkedin_enrollment_for_reply(enrollment)
    except Exception as exc:
        logger.warning(
            "Pre-send reply check failed for lead %s: %s — proceeding with send.",
            enrollment.lead.display_name, exc,
        )
        return False

    if stopped:
        cancelled = cancel_pending_step_executions(enrollment, 'Lead replied — follow-up cancelled')
        _log_reply_stop(enrollment.lead, step, cancelled)
        return True

    return False


def _log_reply_stop(lead, step, cancelled_count: int) -> None:
    from apps.linkedin_campaigns.services.lead_state import log_sequence_decision

    log_sequence_decision(
        lead,
        reply_detected='YES',
        action='STOP_LEAD_SEQUENCE',
        skipped_step=step.action_type,
        future_steps=f'SKIPPED ({cancelled_count} cancelled)',
    )


def _is_already_invited_error(exc: Exception) -> bool:
    if not isinstance(exc, UnipileError) or exc.status != 422:
        return False
    body = exc.body
    if isinstance(body, dict):
        haystack = f"{body.get('type') or ''} {body.get('title') or ''} {body.get('detail') or ''}"
    else:
        haystack = str(body or '')
    haystack = haystack.lower()
    return 'already_invited' in haystack or 'invitation has already been sent' in haystack


def has_pending_sent_invitation(profile: dict) -> bool:
    from apps.linkedin_campaigns.services.lead_state import (
        InviteState,
        invite_state_from_profile,
    )

    return invite_state_from_profile(profile) == InviteState.SENT_PENDING


def send_linkedin_sequence_step(enrollment: LinkedInSequenceEnrollment) -> dict:
    sequence = enrollment.sequence

    if sequence.status not in (LinkedInSequenceStatus.ACTIVE, LinkedInSequenceStatus.RUNNING):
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
        return {'status': 'skipped', 'reason': f'enrollment_status_{enrollment.status}'}

    lead = enrollment.lead
    linkedin_url = lead.linkedin_url
    if not linkedin_url:
        enrollment.status = LinkedInEnrollmentStatus.SKIPPED
        enrollment.save(update_fields=['status'])
        return {'status': 'skipped', 'reason': 'no_linkedin_url'}

    if sequence.require_consent and not lead.consent_given and sequence.trigger_type != 'manual_enrollment':
        enrollment.status = LinkedInEnrollmentStatus.SKIPPED
        enrollment.save(update_fields=['status'])
        return {'status': 'skipped', 'reason': 'no_consent'}

    if is_linkedin_unsubscribed(sequence.workspace_id, linkedin_url):
        enrollment.status = LinkedInEnrollmentStatus.UNSUBSCRIBED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        return {'status': 'skipped', 'reason': 'unsubscribed'}

    step = enrollment.current_step
    if not step:
        step = sequence.steps.filter(
            step_order=enrollment.current_step_order,
            is_enabled=True,
        ).first()
    if not step or not step.is_enabled:
        return {'status': 'skipped', 'reason': 'no_step'}

    if step.step_type in ('delay', 'wait') or step.action_type == 'wait':
        return {'status': 'deferred', 'reason': 'delay_step'}

    from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus
    existing_success = LinkedInStepExecution.objects.filter(
        enrollment=enrollment,
        step=step,
        status=LinkedInStepExecutionStatus.SUCCESS,
    ).first()

    if existing_success and step.action_type in ('connection_request', 'invite'):
        logger.info(
            "Invite step %s already executed for enrollment %s — re-checking live "
            "state to choose accepted vs pending rather than assuming acceptance.",
            step.id, enrollment.id,
        )
        existing_success = None

    if existing_success:
        logger.info(
            "Idempotency hit: Step %s already successfully executed for Enrollment %s (Exec ID: %s). Advancing.",
            step.id, enrollment.id, existing_success.id,
        )
        from apps.linkedin_campaigns.services.enrollment import advance_linkedin_enrollment_after_send
        advance_linkedin_enrollment_after_send(enrollment)
        return {
            'status': 'already_executed',
            'reason': 'idempotent_duplicate_prevented',
            'execution_id': str(existing_success.id),
        }

    from apps.linkedin_campaigns.services.sender_pool import resolve_sequence_connection, check_linkedin_send_limit
    connection = resolve_sequence_connection(sequence)
    
    from apps.linkedin_campaigns.services.sender_reassignment import (
        block_enrollment_without_sender,
        pick_replacement_sender,
    )

    if not connection or connection.workspace_id != sequence.workspace_id:
        block_enrollment_without_sender(enrollment)
        return {'status': 'paused', 'reason': 'account_not_found_or_workspace_mismatch'}

    if connection.status in ('disconnected', 'expired', 'error') or not connection.unipile_account_id:
        replacement = pick_replacement_sender(
            sequence, exclude_ids=[connection.id], action_type=step.action_type,
        )
        if replacement is not None:
            logger.info(
                'Resolved account %s is %s — handing enrollment %s to %s.',
                connection.id, connection.status, enrollment.id, replacement.id,
            )
            enrollment.sender_connection = replacement
            enrollment.save(update_fields=['sender_connection'])
            connection = replacement
        else:
            block_enrollment_without_sender(enrollment)
            logger.warning(
                "Paused enrollment %s for lead %s: LinkedIn account %s is %s (Unipile ID: %s)",
                enrollment.id, lead.display_name, connection.id, connection.status,
                connection.unipile_account_id,
            )
            return {
                'status': 'paused',
                'reason': f'account_{connection.status}',
                'account_id': str(connection.id),
                'last_error': connection.last_error or 'Account disconnected',
            }

    if sequence.start_date and date.today() < sequence.start_date:
        retry_at = timezone.make_aware(
            timezone.datetime.combine(sequence.start_date, (sequence.send_window_start or __import__('datetime').time(9, 0))),
            zoneinfo.ZoneInfo(sequence.timezone or 'UTC'),
        )
        enrollment.next_send_at = retry_at
        enrollment.save(update_fields=['next_send_at'])
        logger.info(
            "Enrollment %s deferred: campaign start_date %s not reached yet",
            enrollment.id, sequence.start_date,
        )
        return {'status': 'deferred', 'reason': 'campaign_not_started_yet', 'until': retry_at.isoformat()}

    raw_weekdays = getattr(sequence, 'send_weekdays', None)
    allowed_weekdays = (
        set(int(d) for d in raw_weekdays if isinstance(d, (int, str)) and str(d).isdigit())
        if isinstance(raw_weekdays, list) and len(raw_weekdays) > 0
        else {0, 1, 2, 3, 4}
    )

    if sequence.send_window_start and sequence.send_window_end:
        try:
            tz = zoneinfo.ZoneInfo(sequence.timezone or 'UTC')
        except Exception:
            tz = zoneinfo.ZoneInfo('UTC')
        local_now = timezone.now().astimezone(tz)
        local_time = local_now.time()
        win_start = sequence.send_window_start
        win_end = sequence.send_window_end
        if not (win_start <= local_time <= win_end) or local_now.weekday() not in allowed_weekdays:
            import datetime as _dt
            if local_time < win_start and local_now.weekday() in allowed_weekdays:
                next_window_dt = local_now.replace(
                    hour=win_start.hour, minute=win_start.minute, second=0, microsecond=0
                )
            else:
                next_window_dt = (local_now + _dt.timedelta(days=1)).replace(
                    hour=win_start.hour, minute=win_start.minute, second=0, microsecond=0
                )
                for _ in range(7):
                    if next_window_dt.weekday() in allowed_weekdays:
                        break
                    next_window_dt = next_window_dt + _dt.timedelta(days=1)
            enrollment.next_send_at = next_window_dt.astimezone(dt_timezone.utc)
            enrollment.save(update_fields=['next_send_at'])
            logger.info(
                "Enrollment %s deferred: outside sending window %s-%s or weekday constraint (%s)",
                enrollment.id, win_start, win_end, sequence.timezone,
            )
            return {
                'status': 'deferred',
                'reason': 'outside_sending_window',
                'until': enrollment.next_send_at.isoformat(),
            }

    is_read_only_action = step.action_type in (
        LinkedInSequenceActionType.CHECK_CONNECTION,
        'check_connection',
        'is_connected',
    )

    if not is_read_only_action:
        if check_linkedin_send_limit(connection, step.action_type):
            return _defer_enrollment_for_account_capacity(enrollment, sequence, connection, step)

    if enrollment.sender_connection_id is None:
        enrollment.sender_connection = connection
        enrollment.save(update_fields=['sender_connection'])
    elif enrollment.sender_connection_id != connection.id:
        locked_conn = enrollment.sender_connection
        if not locked_conn or locked_conn.status != 'connected' or not locked_conn.unipile_account_id:
            replacement = pick_replacement_sender(
                sequence,
                exclude_ids=[enrollment.sender_connection_id],
                action_type=step.action_type,
            )
            if replacement is None:
                block_enrollment_without_sender(enrollment)
                return {
                    'status': 'paused',
                    'reason': f'locked_account_{getattr(locked_conn, "status", "unavailable")}',
                    'account_id': str(enrollment.sender_connection_id),
                }
            logger.info(
                'Locked account %s for enrollment %s is unusable — handing the lead to %s.',
                enrollment.sender_connection_id, enrollment.id, replacement.id,
            )
            enrollment.sender_connection = replacement
            enrollment.save(update_fields=['sender_connection'])
            connection = replacement
        else:
            connection = locked_conn

    if _stop_for_reply_before_send(enrollment, sequence, step):
        return {'status': 'skipped', 'reason': 'lead_replied'}

    log = _get_or_create_send_log(
        workspace_id=sequence.workspace_id,
        lead=lead,
        recipient_linkedin_url=linkedin_url,
        enrollment=enrollment,
        step=step,
        connection=connection,
    )
    if log is None:
        if step.action_type in ('connection_request', 'invite'):
            from apps.linkedin_campaigns.services.sequence_engine import (
                schedule_acceptance_recheck,
            )
            schedule_acceptance_recheck(enrollment, step)
            return {'status': 'skipped', 'reason': 'already_sent', 'awaiting': 'acceptance'}

        logger.info(
            'Step %s was already sent for enrollment %s — advancing rather than re-sending.',
            step.id, enrollment.id,
        )
        from apps.linkedin_campaigns.services.enrollment import advance_linkedin_enrollment_after_send
        advance_linkedin_enrollment_after_send(enrollment)
        return {'status': 'skipped', 'reason': 'already_sent'}

    if not claim_step_for_send(
        sequence=sequence, enrollment=enrollment, step=step, connection=connection,
    ):
        return {'status': 'skipped', 'reason': 'already_in_progress'}

    sender_name = connection.label or connection.linkedin_username or ""
    text = render_linkedin_content(step.message_text, lead, sender_name=sender_name)
    print(f"\n[LINKEDIN EXECUTION] Step Action: '{step.action_type}' | Target: {lead.display_name or lead.email} ({linkedin_url}) | Sender: {connection.linkedin_username or connection.label}")

    client = Unipile()
    try:
        slug = extract_linkedin_slug(linkedin_url)
        profile = client.get_profile(connection.unipile_account_id, slug)
        provider_id = profile.get("provider_id")
        if not provider_id:
            raise ValueError("Could not resolve LinkedIn provider_id from profile lookup")

        raw_dist = profile.get("network_distance")
        is_connected = is_connected_from_profile(profile)
        logger.info(
            "Profile resolved for %s: provider_id=%s, network_distance=%s, "
            "relation_type=%s, connection_state=%s, is_connection=%s -> is_connected=%s",
            lead.display_name, provider_id, raw_dist,
            profile.get('relation_type'), profile.get('connection_state'),
            profile.get('is_connection'), is_connected,
        )

        action_result = {}
        should_record_message = False
        note_attached = False

        if step.action_type in (LinkedInSequenceActionType.CHECK_CONNECTION, 'check_connection', 'is_connected'):
            norm_status = 'CONNECTED' if is_connected else 'NOT_CONNECTED'
            enrollment.status = LinkedInEnrollmentStatus.ACTIVE
            enrollment.save(update_fields=['status'])
            from apps.linkedin_campaigns.services.lead_state import log_sequence_decision
            _branch_target = step.next_step_yes if is_connected else step.next_step_no
            log_sequence_decision(
                lead,
                step=step.action_type,
                connection_state=norm_status,
                branch='YES' if is_connected else 'NO',
                next_node=_branch_target.action_type if _branch_target else 'END_OF_SEQUENCE',
            )
            action_result = {
                'status': norm_status,
                'is_connected': is_connected,
                'provider_id': provider_id,
            }
            log.unipile_message_id = f"check_{provider_id}_{norm_status.lower()}"

        elif step.action_type in (LinkedInSequenceActionType.INVITE, LinkedInSequenceActionType.CONNECTION_REQUEST, 'connection_request', 'invite'):
            if not is_connected:
                from apps.linkedin_campaigns.services.lead_state import resolve_lead_linkedin_state
                from apps.linkedin_campaigns.services.sender_reassignment import (
                    relationship_connection,
                )
                inviter = relationship_connection(enrollment)
                if inviter is not None and inviter.id != connection.id:
                    inviter_state = resolve_lead_linkedin_state(enrollment, inviter, client=client)
                    if inviter_state.is_connected:
                        logger.info(
                            'Lead %s is already connected to the original inviting account %s — '
                            'not re-inviting from %s.',
                            lead.display_name, inviter.id, connection.id,
                        )
                        is_connected = True

            if is_connected:
                logger.info("Skipping invitation for %s: Already a 1st-degree connection", lead.display_name)
                log.status = LinkedInSendLogStatus.SKIPPED
                log.error_message = "Already connected"
                log.save(update_fields=['status', 'error_message'])
                record_step_execution(
                    sequence=sequence,
                    enrollment=enrollment,
                    step=step,
                    connection=connection,
                    status=LinkedInStepExecutionStatus.SKIPPED,
                    configured_at=step.configured_at,
                    scheduled_at=enrollment.next_send_at,
                    started_at=timezone.now(),
                    completed_at=timezone.now(),
                    provider_request_id=provider_id,
                    error_message='Already connected',
                )
                enrollment.status = LinkedInEnrollmentStatus.CONNECTED
                enrollment.save(update_fields=['status'])
                from apps.linkedin_campaigns.services.enrollment import advance_linkedin_enrollment_after_send
                advance_linkedin_enrollment_after_send(enrollment, branch_result=True)
                return {'status': 'skipped', 'reason': 'already_connected'}

            def _skip_as_already_invited(note: str) -> dict:
                from apps.linkedin_campaigns.services.lead_state import (
                    InviteState,
                    log_sequence_decision,
                )
                log_sequence_decision(
                    lead,
                    step=step.action_type,
                    connection_request=InviteState.SENT_PENDING.upper(),
                    action='SKIP_DUPLICATE_REQUEST',
                    detail=note,
                    next_node=(
                        step.next_step_no.action_type if step.next_step_no
                        else 'END_OF_SEQUENCE'
                    ),
                )
                log.status = LinkedInSendLogStatus.SKIPPED
                log.error_message = note[:2000]
                log.save(update_fields=['status', 'error_message'])

                try:
                    record_step_execution(
                        sequence=sequence,
                        enrollment=enrollment,
                        step=step,
                        connection=connection,
                        status=LinkedInStepExecutionStatus.SKIPPED,
                        configured_at=step.configured_at,
                        scheduled_at=enrollment.next_send_at,
                        started_at=timezone.now(),
                        completed_at=timezone.now(),
                        provider_request_id=provider_id,
                        error_message=note[:2000],
                    )
                except Exception as exec_err:
                    logger.warning('Failed to log skipped invite execution: %s', exec_err)

                enrollment.status = LinkedInEnrollmentStatus.CONNECTION_SENT
                enrollment.save(update_fields=['status'])

                from apps.linkedin_campaigns.services.enrollment import advance_linkedin_enrollment_after_send
                advance_linkedin_enrollment_after_send(
                    enrollment,
                    branch_result=False if step.next_step_no_id else None,
                )
                return {'status': 'skipped', 'reason': 'invitation_already_pending'}

            from apps.linkedin_campaigns.services.lead_state import (
                InviteState,
                invitation_sent_previously,
                invite_state_from_profile,
            )

            invite_state = invite_state_from_profile(profile)
            if invite_state is None:
                invite_state = (
                    InviteState.SENT_PENDING
                    if invitation_sent_previously(enrollment)
                    else InviteState.NOT_SENT
                )

            if invite_state == InviteState.SENT_PENDING:
                return _skip_as_already_invited('Connection request already pending')

            from apps.linkedin_campaigns.services.sender_pool import (
                atomic_reserve_connection_note as _reserve_note,
                release_connection_note_capacity as _release_note,
            )
            exhausted = reserve_send_slot(sequence, connection, step.action_type)
            if exhausted:
                return _defer_enrollment_for_account_capacity(
                    enrollment, sequence, connection, step, limit=exhausted,
                )

            invite_note = None
            if step.send_note and text:
                note_attached = _reserve_note(connection.id)
                if note_attached:
                    invite_note = text[:300]
                else:
                    logger.info(
                        "Note allowance for account %s is used up for today — sending the "
                        "connection request to %s without a note.",
                        connection.linkedin_username or connection.label or connection.id,
                        lead.display_name,
                    )
            logger.info("Sending connection request to %s (Note: %s)", lead.display_name, invite_note)
            try:
                res = client.send_invitation(connection.unipile_account_id, provider_id, invite_note)
            except Exception as invite_err:
                release_send_slot(sequence, connection, step.action_type)
                if note_attached:
                    _release_note(connection.id)
                    note_attached = False
                if _is_already_invited_error(invite_err):
                    return _skip_as_already_invited(str(invite_err)[:500])
                raise
            invitation_id = res.get("invitation_id") or res.get("id") or f"invite_{provider_id}"
            log.unipile_message_id = invitation_id
            enrollment.status = LinkedInEnrollmentStatus.CONNECTION_SENT
            enrollment.save(update_fields=['status'])
            action_result = {'status': 'CONNECTION_SENT', 'invitation_id': invitation_id, 'provider_id': provider_id}

        elif step.action_type in (LinkedInSequenceActionType.INMAIL, 'inmail'):
            exhausted = reserve_send_slot(sequence, connection, step.action_type)
            if exhausted:
                return _defer_enrollment_for_account_capacity(
                    enrollment, sequence, connection, step, limit=exhausted,
                )
            inmail_api = resolve_inmail_api(connection, client)
            logger.info("Sending InMail to %s via '%s' product", lead.display_name, inmail_api)
            try:
                chat = client.start_chat(
                    connection.unipile_account_id, [provider_id], text,
                    inmail=True, linkedin_api=inmail_api,
                )
            except Exception:
                release_send_slot(sequence, connection, step.action_type)
                raise
            chat_id = chat.get("chat_id") or chat.get("id") or ""
            message_id = chat.get("message_id") or chat.get("id") or f"inmail_{provider_id}"
            log.unipile_chat_id = chat_id
            log.unipile_message_id = message_id
            enrollment.status = LinkedInEnrollmentStatus.MESSAGE_SENT
            enrollment.save(update_fields=['status'])
            action_result = {'status': 'MESSAGE_SENT', 'chat_id': chat_id, 'message_id': message_id, 'provider_id': provider_id}
            should_record_message = True

        elif step.action_type in (LinkedInSequenceActionType.MESSAGE, LinkedInSequenceActionType.DIRECT_MESSAGE, 'direct_message', 'message'):
            if not is_connected:
                logger.info("Skipping Direct Message for %s: Target lead is not connected yet.", lead.display_name)
                log.status = LinkedInSendLogStatus.SKIPPED
                log.error_message = "Target lead is not connected for DIRECT_MESSAGE"
                log.save(update_fields=['status', 'error_message'])

                record_step_execution(
                    sequence=sequence,
                    enrollment=enrollment,
                    step=step,
                    connection=connection,
                    status=LinkedInStepExecutionStatus.SKIPPED,
                    configured_at=step.configured_at,
                    scheduled_at=enrollment.next_send_at,
                    started_at=timezone.now(),
                    completed_at=timezone.now(),
                    provider_request_id=provider_id,
                    error_message="Target lead is not a 1st-degree connection for DIRECT_MESSAGE",
                )

                from apps.linkedin_campaigns.services.enrollment import advance_linkedin_enrollment_after_send
                advance_linkedin_enrollment_after_send(enrollment)
                return {'status': 'skipped', 'reason': 'not_connected_for_direct_message'}

            exhausted = reserve_send_slot(sequence, connection, step.action_type)
            if exhausted:
                return _defer_enrollment_for_account_capacity(
                    enrollment, sequence, connection, step, limit=exhausted,
                )
            logger.info("Sending Direct Message to %s", lead.display_name)
            try:
                chat = client.start_chat(connection.unipile_account_id, [provider_id], text)
            except Exception:
                release_send_slot(sequence, connection, step.action_type)
                raise
            chat_id = chat.get("chat_id") or chat.get("id") or ""
            message_id = chat.get("message_id") or chat.get("id") or f"msg_{provider_id}"
            log.unipile_chat_id = chat_id
            log.unipile_message_id = message_id
            enrollment.status = LinkedInEnrollmentStatus.ACTIVE
            enrollment.save(update_fields=['status'])
            action_result = {'status': 'MESSAGE_SENT', 'chat_id': chat_id, 'message_id': message_id, 'provider_id': provider_id}
            should_record_message = True

        else:
            log.unipile_message_id = f"step_{step.action_type}_{timezone.now().timestamp()}"
            action_result = {'status': 'SUCCESS', 'provider_id': provider_id}

        log.status = LinkedInSendLogStatus.SENT
        log.sent_at = timezone.now()
        log.save(update_fields=['status', 'unipile_message_id', 'unipile_chat_id', 'sent_at'])

        step_exec = None
        try:
            step_exec = record_step_execution(
                sequence=sequence,
                enrollment=enrollment,
                step=step,
                connection=connection,
                status=LinkedInStepExecutionStatus.SUCCESS,
                configured_at=step.configured_at,
                scheduled_at=enrollment.next_send_at,
                started_at=timezone.now(),
                completed_at=log.sent_at,
                provider_request_id=provider_id,
                provider_response_id=log.unipile_message_id,
                unipile_message_id=log.unipile_message_id,
                unipile_chat_id=log.unipile_chat_id,
            )
        except Exception as exec_err:
            logger.warning('Failed to create step execution log: %s', exec_err)

        if should_record_message:
            try:
                from apps.linkedin_campaigns.models import LinkedInMessageHistory, LinkedInMessageDirection
                LinkedInMessageHistory.objects.create(
                    workspace_id=sequence.workspace_id,
                    lead=lead,
                    sequence=sequence,
                    enrollment=enrollment,
                    step=step,
                    step_execution=step_exec,
                    sender_connection=connection,
                    direction=LinkedInMessageDirection.OUTBOUND,
                    action_type=step.action_type,
                    message_text=text,
                    unipile_message_id=log.unipile_message_id,
                    unipile_chat_id=log.unipile_chat_id,
                    timestamp=log.sent_at or timezone.now(),
                )
            except Exception as hist_err:
                logger.warning('Failed to log message history: %s', hist_err)

        if not is_read_only_action:
            from apps.linkedin_campaigns.models import record_daily_usage
            record_daily_usage(
                workspace_id=sequence.workspace_id,
                connection_id=connection.id,
                action_type=step.action_type,
                sequence_id=sequence.id,
            )
            if note_attached:
                record_daily_usage(
                    workspace_id=sequence.workspace_id,
                    connection_id=connection.id,
                    action_type='connection_request_note',
                    sequence_id=sequence.id,
                )

        from apps.linkedin_campaigns.services.enrollment import advance_linkedin_enrollment_after_send
        if is_read_only_action:
            advance_linkedin_enrollment_after_send(enrollment, branch_result=is_connected)
        elif step.action_type in ('connection_request', 'invite') and (
            step.next_step_yes_id or step.next_step_no_id
        ):
            from apps.linkedin_campaigns.services.sequence_engine import schedule_acceptance_recheck
            schedule_acceptance_recheck(enrollment, step)
        else:
            advance_linkedin_enrollment_after_send(enrollment)
        return {'status': 'sent', 'log_id': str(log.id), 'action_result': action_result}


    except Exception as exc:
        from apps.linkedin_campaigns.services.lead_state import is_transient_provider_error

        if is_transient_provider_error(exc):
            from apps.linkedin_campaigns.services.sequence_engine import _defer_for_unknown_state

            log.status = LinkedInSendLogStatus.QUEUED
            log.error_message = f'Transient provider error, will retry: {exc}'[:2000]
            log.save(update_fields=['status', 'error_message'])
            logger.warning(
                "Transient provider error for lead %s at step '%s' — state UNKNOWN, "
                "deferring without sending or branching: %s",
                lead.display_name, step.action_type, exc,
            )
            return _defer_for_unknown_state(enrollment, step, 'provider_error_unknown_state')

        log.status = LinkedInSendLogStatus.FAILED
        log.error_message = str(exc)[:2000]
        log.save(update_fields=['status', 'error_message'])

        from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus
        try:
            record_step_execution(
                sequence=sequence,
                enrollment=enrollment,
                step=step,
                connection=connection,
                status=LinkedInStepExecutionStatus.FAILED,
                scheduled_at=enrollment.next_send_at,
                started_at=timezone.now(),
                completed_at=timezone.now(),
                error_message=str(exc)[:2000],
            )
        except Exception:
            pass

        attempt_count = LinkedInStepExecution.objects.filter(
            enrollment=enrollment,
            step=step,
            status=LinkedInStepExecutionStatus.FAILED,
        ).count()

        if _is_account_not_found_error(exc):
            _mark_connection_account_missing(connection, exc)
            enrollment.status = LinkedInEnrollmentStatus.PAUSED
            enrollment.save(update_fields=['status'])
            logger.error(
                "LinkedIn account %s (%s) not found at provider — marked %s and paused enrollment %s. "
                "The account must be reconnected.",
                connection.id, connection.linkedin_username or connection.unipile_account_id,
                connection.status, enrollment.id,
            )
            return {
                'status': 'paused',
                'reason': 'account_not_found_at_provider',
                'account_id': str(connection.id),
            }

        if attempt_count >= MAX_STEP_FAILURE_RETRIES:
            enrollment.status = LinkedInEnrollmentStatus.FAILED
            enrollment.next_send_at = None
            enrollment.save(update_fields=['status', 'next_send_at'])
            logger.error(
                "Enrollment %s marked FAILED after %d attempts on step '%s': %s",
                enrollment.id, attempt_count, step.action_type, exc,
            )
            return {'status': 'failed', 'reason': str(exc), 'terminal': True}

        retry_at = timezone.now() + timedelta(hours=2)
        enrollment.next_send_at = retry_at
        enrollment.save(update_fields=['next_send_at'])
        return {'status': 'failed', 'reason': str(exc), 'retry_at': retry_at.isoformat()}

