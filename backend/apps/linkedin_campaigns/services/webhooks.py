
from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInSequenceEnrollment,
)

logger = logging.getLogger(__name__)


def _webhook_sender(data: dict[str, Any]) -> dict[str, Any]:
    sender = data.get('sender')
    return sender if isinstance(sender, dict) else {}


def _webhook_is_inbound(connection: LinkedInConnection, data: dict[str, Any]) -> bool:
    """
    Unipile's message_received fires for both directions and has no is_sender
    flag: a message is ours when sender.attendee_provider_id equals
    account_info.user_id. Payloads that carry is_sender are honoured as-is.
    Without either signal the message is never treated as a reply.
    """
    from apps.linkedin_campaigns.services.reply_detection import _is_inbound_message

    if 'is_sender' in data:
        return _is_inbound_message(data)

    sender_id = (
        _webhook_sender(data).get('attendee_provider_id')
        or data.get('sender_provider_id')
        or data.get('sender_id')
        or ''
    ).strip()
    account_info = data.get('account_info')
    own_id = (
        (account_info.get('user_id') if isinstance(account_info, dict) else '')
        or connection.linkedin_provider_id
        or ''
    ).strip()
    return bool(sender_id and own_id and sender_id != own_id)


def _enrollment_for_sender(connection: LinkedInConnection, sender: dict[str, Any]):
    """Recent enrollment on this sender whose lead profile matches the webhook sender."""
    from apps.linkedin_campaigns.services.send_orchestrator import extract_linkedin_slug

    slug = extract_linkedin_slug(sender.get('attendee_profile_url') or '')
    if not slug:
        return None
    return (
        LinkedInSequenceEnrollment.objects.filter(
            sequence__workspace_id=connection.workspace_id,
            sender_connection=connection,
            lead__linkedin_url__icontains=f'/in/{slug}',
        )
        .select_related('lead', 'sequence')
        .order_by('-last_sent_at', '-enrolled_at')
        .first()
    )


def process_inbound_message_webhook(
    connection: LinkedInConnection,
    data: dict[str, Any],
) -> dict:
    from apps.linkedin_campaigns.models import LinkedInMessageDirection, LinkedInMessageHistory
    from apps.linkedin_campaigns.services.reply_detection import _parse_message_timestamp

    if not _webhook_is_inbound(connection, data):
        return {'status': 'ignored', 'reason': 'outbound_or_unknown_direction'}

    chat_id = (
        data.get('chat_id')
        or data.get('account_chat_id')
        or data.get('conversation_id')
        or ''
    )
    message_id = data.get('message_id') or data.get('id') or ''

    if message_id and LinkedInMessageHistory.objects.filter(
        workspace_id=connection.workspace_id,
        unipile_message_id=message_id,
    ).exists():
        return {'status': 'ignored', 'reason': 'already_recorded'}

    reply_time = _parse_message_timestamp(
        data.get('timestamp') or data.get('created_at')
    ) or timezone.now()

    log = None
    if chat_id:
        log = (
            LinkedInSendLog.objects.filter(
                workspace_id=connection.workspace_id,
                sender_connection=connection,
                status=LinkedInSendLogStatus.SENT,
                unipile_chat_id=chat_id,
            )
            .order_by('-sent_at', '-created_at')
            .first()
        )

    stopped_enrollments = 0
    updated_recipients = 0

    if log and log.sent_at and reply_time < log.sent_at - timedelta(seconds=30):
        logger.info(
            'Ignoring inbound webhook dated %s — older than send %s on chat %s',
            reply_time, log.sent_at, chat_id,
        )
        return {'status': 'ignored', 'reason': 'predates_send'}

    target_enr = log.sequence_enrollment if log else None
    if target_enr is None and chat_id:
        # Chats started from the inbox (manual replies) are only in message history.
        known = (
            LinkedInMessageHistory.objects.filter(
                workspace_id=connection.workspace_id,
                unipile_chat_id=chat_id,
                enrollment__isnull=False,
            )
            .select_related('enrollment__lead', 'enrollment__sequence')
            .order_by('-timestamp')
            .first()
        )
        target_enr = known.enrollment if known else None
    if target_enr is None and log is None:
        # E.g. the invite note had no chat yet; match the sender's profile instead.
        target_enr = _enrollment_for_sender(connection, _webhook_sender(data))
        if target_enr is not None and chat_id:
            LinkedInSendLog.objects.filter(
                sequence_enrollment=target_enr,
                status=LinkedInSendLogStatus.SENT,
                unipile_chat_id='',
            ).update(unipile_chat_id=chat_id)

    if log:
        log.replied_at = reply_time
        log.save(update_fields=['replied_at'])

    if target_enr is not None:
        enrollment = target_enr
        if enrollment.status == LinkedInEnrollmentStatus.ACTIVE and getattr(enrollment.sequence, 'stop_on_reply', True):
            enrollment.status = LinkedInEnrollmentStatus.REPLIED
            enrollment.next_send_at = None
            enrollment.save(update_fields=['status', 'next_send_at'])

            from apps.linkedin_campaigns.models import LinkedInStepExecution, LinkedInStepExecutionStatus
            LinkedInStepExecution.objects.filter(
                enrollment=enrollment,
                status__in=[LinkedInStepExecutionStatus.SCHEDULED, LinkedInStepExecutionStatus.RUNNING]
            ).update(status=LinkedInStepExecutionStatus.SKIPPED)

            stopped_enrollments += 1

    try:
        msg_body = data.get('message') or data.get('text') or data.get('body') or data.get('content') or ''
        target_lead = log.lead if log else (target_enr.lead if target_enr else None)

        if target_lead:
            LinkedInMessageHistory.objects.create(
                workspace_id=connection.workspace_id,
                lead=target_lead,
                sequence=target_enr.sequence if target_enr else None,
                enrollment=target_enr,
                sender_connection=connection,
                direction=LinkedInMessageDirection.INBOUND,
                action_type='inbound_reply',
                message_text=msg_body,
                unipile_message_id=message_id,
                unipile_chat_id=chat_id,
                timestamp=reply_time,
            )
            if target_enr is not None and target_enr.inbox_handled_at is not None:
                target_enr.inbox_handled_at = None
                target_enr.save(update_fields=['inbox_handled_at'])
    except Exception as hist_err:
        logger.warning('Failed to record inbound message history: %s', hist_err)


    return {
        'status': 'processed',
        'stopped_enrollments': stopped_enrollments,
        'updated_recipients': updated_recipients,
    }


def process_relation_added_webhook(
    connection: LinkedInConnection,
    data: dict[str, Any],
) -> dict:
    member_id = data.get('member_id') or data.get('provider_id') or ''
    public_identifier = data.get('public_identifier') or ''

    waiting_statuses = [
        LinkedInEnrollmentStatus.ACTIVE,
        LinkedInEnrollmentStatus.CONNECTION_SENT,
        LinkedInEnrollmentStatus.WAITING,
        LinkedInEnrollmentStatus.PENDING,
    ]

    enrollment_qs = LinkedInSequenceEnrollment.objects.filter(
        sequence__workspace_id=connection.workspace_id,
        status__in=waiting_statuses,
    ).select_related('current_step', 'lead')

    if public_identifier:
        from apps.leads.models import Lead
        matched_leads = Lead.objects.filter(
            workspace_id=connection.workspace_id,
            linkedin_url__icontains=public_identifier,
        ).values_list('id', flat=True)
        if matched_leads.exists():
            enrollment_qs = enrollment_qs.filter(lead_id__in=matched_leads)

    condition_action_types = ('check_connection', 'is_connected')
    request_action_types = ('connection_request', 'invite', 'connect_request')

    evaluated = 0
    for enr in enrollment_qs:
        step = enr.current_step
        if not step:
            continue

        is_condition_step = (
            step.step_type == 'condition'
            or step.condition_type in ('is_connected', 'accepted_invite', 'check_connection')
            or step.action_type in condition_action_types
        )
        is_pending_request_step = (
            enr.status == LinkedInEnrollmentStatus.CONNECTION_SENT
            and step.action_type in request_action_types
        )

        if is_condition_step or is_pending_request_step:
            from apps.linkedin_campaigns.services.sequence_engine import evaluate_next_sequence_step
            evaluate_next_sequence_step(enr)
            evaluated += 1

    return {'status': 'processed', 'evaluated_enrollments': evaluated}


def process_account_status_webhook(
    connection: LinkedInConnection,
    data: dict[str, Any],
) -> dict:
    status_str = (data.get('status') or '').upper()
    error_msg = data.get('error') or data.get('reason') or ''

    if status_str in ('DISCONNECTED', 'REVOKED', 'EXPIRED'):
        connection.status = LinkedInConnectionStatus.EXPIRED
        connection.last_error = error_msg or f"Account connection {status_str}"
        connection.save(update_fields=['status', 'last_error', 'updated_at'])
    elif status_str in ('ERROR', 'FAILED'):
        connection.status = LinkedInConnectionStatus.ERROR
        connection.last_error = error_msg or 'Account error reported by Unipile'
        connection.save(update_fields=['status', 'last_error', 'updated_at'])
    elif status_str == 'OK':
        connection.status = LinkedInConnectionStatus.CONNECTED
        connection.last_error = ''
        connection.save(update_fields=['status', 'last_error', 'updated_at'])

    return {'status': 'processed', 'account_status': connection.status}


@transaction.atomic
def handle_unipile_webhook_event(payload: dict[str, Any]) -> dict:
    import hashlib
    import json

    event_type = payload.get('event') or payload.get('type') or ''
    account_id = payload.get('account_id') or payload.get('account') or ''
    data = payload.get('data') or payload
    event_id = str(payload.get('id') or payload.get('event_id') or '')

    if not event_id:
        raw_str = json.dumps(payload, sort_keys=True)
        event_id = hashlib.sha256(raw_str.encode('utf-8')).hexdigest()

    from apps.linkedin_campaigns.models import LinkedInWebhookEvent
    wh_event, created = LinkedInWebhookEvent.objects.get_or_create(
        event_id=event_id,
        defaults={
            'event_type': event_type,
            'account_id': account_id,
            'payload': payload,
        },
    )

    if not created and wh_event.is_processed:
        return {'status': 'skipped', 'reason': 'duplicate_event', 'event_id': event_id}

    if not account_id:
        wh_event.is_processed = True
        wh_event.processed_at = timezone.now()
        wh_event.error_message = 'missing_account_id'
        wh_event.save(update_fields=['is_processed', 'processed_at', 'error_message'])
        return {'status': 'skipped', 'reason': 'missing_account_id'}

    connection = LinkedInConnection.objects.filter(
        unipile_account_id=account_id
    ).exclude(status=LinkedInConnectionStatus.DISCONNECTED).first()

    if not connection:
        wh_event.is_processed = True
        wh_event.processed_at = timezone.now()
        wh_event.error_message = 'connection_not_found'
        wh_event.save(update_fields=['is_processed', 'processed_at', 'error_message'])
        return {'status': 'skipped', 'reason': 'connection_not_found'}

    res = {'status': 'ignored', 'event_type': event_type}
    try:
        if event_type in ('message_received', 'chat_message', 'new_message'):
            res = process_inbound_message_webhook(connection, data)
        elif event_type in ('relation_added', 'connection_accepted', 'new_relation'):
            res = process_relation_added_webhook(connection, data)
        elif event_type in ('account_status_changed', 'account_error'):
            res = process_account_status_webhook(connection, data)

        wh_event.is_processed = True
        wh_event.processed_at = timezone.now()
        wh_event.save(update_fields=['is_processed', 'processed_at'])
        return res
    except Exception as exc:
        wh_event.error_message = str(exc)[:2000]
        wh_event.save(update_fields=['error_message'])
        raise
