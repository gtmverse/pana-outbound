"""Orchestrate individual email sends for campaigns and sequences."""

from __future__ import annotations

import logging

from django.db import IntegrityError
from django.utils import timezone

from apps.email_campaigns.models import (
    CampaignRecipientStatus,
    EmailCampaign,
    EmailCampaignRecipient,
    EmailSendLog,
    EnrollmentStatus,
    MailboxConnection,
    SendLogSource,
    SendLogStatus,
    SequenceEnrollment,
    SequenceStep,
)
from apps.email_campaigns.services.mailbox_send import send_via_mailbox
from apps.email_campaigns.services.template_render import render_email_content, step_content_for_lead
from apps.email_campaigns.services.unsubscribe import (
    append_tracking_pixel,
    append_unsubscribe_footer,
    build_tracking_pixel_url,
    build_unsubscribe_url,
    generate_tracking_token,
    is_excluded,
    is_unsubscribed,
    list_unsubscribe_headers,
    wrap_tracked_links,
)
from apps.leads.models.lead import Lead

logger = logging.getLogger(__name__)


def _emails_month_quota_block(workspace) -> dict | None:
    """
    When hard enforcement blocks another send this month, return a skip payload.
    Soft/off modes allow the send.
    """
    from apps.billing.entitlements import (
        PlanGateError,
        assert_quota,
        count_emails_month,
    )

    try:
        assert_quota(
            workspace,
            'emails_month',
            used=count_emails_month(workspace),
            delta=1,
        )
    except PlanGateError as exc:
        logger.warning(
            'emails_month quota blocked workspace=%s used=%s limit=%s',
            getattr(workspace, 'pk', None),
            exc.used,
            exc.limit,
        )
        return {
            'status': 'skipped',
            'reason': 'plan_quota_emails_month',
            'code': exc.code,
        }
    return None


def _get_or_create_send_log(
    *,
    workspace_id,
    lead: Lead,
    recipient_email: str,
    campaign: EmailCampaign | None = None,
    enrollment: SequenceEnrollment | None = None,
    step: SequenceStep | None = None,
    connection: MailboxConnection | None = None,
    source: str = '',
) -> EmailSendLog | None:
    """
    Create a QUEUED send log, or reclaim a FAILED one for retry.

    Returns None when this step/campaign was already SENT (idempotent skip).
    Returns the log with attribute ``_reclaim_exhausted`` True when a FAILED log
    already consumed its retry — caller should fail the enrollment.
    """
    tracking_token = generate_tracking_token()
    defaults = {
        'workspace_id': workspace_id,
        'recipient_email': recipient_email,
        'mailbox_connection': connection,
        'status': SendLogStatus.QUEUED,
        'tracking_token': tracking_token,
        'source': source or '',
        'error_message': '',
    }
    try:
        if campaign is not None:
            log, created = EmailSendLog.objects.get_or_create(
                campaign=campaign,
                lead=lead,
                defaults=defaults,
            )
        elif enrollment is not None and step is not None:
            defaults['lead'] = lead
            log, created = EmailSendLog.objects.get_or_create(
                sequence_enrollment=enrollment,
                sequence_step=step,
                defaults=defaults,
            )
        else:
            return None
        if created:
            return log
        if log.status == SendLogStatus.SENT:
            return None
        if log.status == SendLogStatus.FAILED:
            # One automatic retry: if error already marked as retried, give up.
            if (log.error_message or '').startswith('[retried]'):
                log._reclaim_exhausted = True  # type: ignore[attr-defined]
                return log
            log.status = SendLogStatus.QUEUED
            log.error_message = '[retried]'
            log.tracking_token = tracking_token
            log.mailbox_connection = connection
            if source and not log.source:
                log.source = source
            log.save(
                update_fields=[
                    'status',
                    'error_message',
                    'tracking_token',
                    'mailbox_connection',
                    'source',
                ]
            )
            return log
        # QUEUED / SKIPPED — allow this worker to proceed with existing row
        if connection and log.mailbox_connection_id != connection.id:
            log.mailbox_connection = connection
            log.save(update_fields=['mailbox_connection'])
        return log
    except IntegrityError:
        return None


def _is_permanent_send_failure(error: str) -> bool:
    text = (error or '').lower()
    markers = (
        'invalid recipient',
        'user unknown',
        'mailbox unavailable',
        'address rejected',
        '550 ',
        '551 ',
        '553 ',
        '5.1.1',
        '5.1.2',
        'blocked',
        'disabled',
    )
    return any(m in text for m in markers)

def send_campaign_email_to_lead(campaign: EmailCampaign, lead: Lead) -> dict:
    email = (lead.email or '').strip()
    if not email:
        return {'status': 'skipped', 'reason': 'no_email'}

    if campaign.require_consent and not lead.consent_given:
        return {'status': 'skipped', 'reason': 'no_consent'}

    if is_unsubscribed(campaign.workspace_id, email):
        return {'status': 'skipped', 'reason': 'unsubscribed'}
    if is_excluded(campaign.workspace_id, email):
        return {'status': 'skipped', 'reason': 'excluded'}

    from apps.email_campaigns.services.sender_pool import resolve_campaign_sender

    connection = resolve_campaign_sender(campaign)
    if not connection:
        return {'status': 'failed', 'reason': 'no_sender'}

    log = _get_or_create_send_log(
        workspace_id=campaign.workspace_id,
        lead=lead,
        recipient_email=email,
        campaign=campaign,
        connection=connection,
        source=SendLogSource.CAMPAIGN,
    )
    if log is None:
        return {'status': 'skipped', 'reason': 'already_sent'}
    if getattr(log, '_reclaim_exhausted', False):
        return {'status': 'failed', 'reason': 'send_retries_exhausted'}

    blocked = _emails_month_quota_block(campaign.workspace)
    if blocked:
        return blocked

    subject, body_html = render_email_content(
        subject=campaign.subject,
        body_html=campaign.body_html,
        lead=lead,
        workspace=campaign.workspace,
        email_template=campaign.email_template,
        mailbox=connection,
    )
    unsubscribe_url = build_unsubscribe_url(
        campaign.workspace_id,
        email,
        tracking_token=log.tracking_token,
    )
    body_html = append_unsubscribe_footer(body_html, unsubscribe_url)
    body_html = wrap_tracked_links(
        body_html,
        log.tracking_token,
        unsubscribe_url=unsubscribe_url,
    )
    pixel_url = build_tracking_pixel_url(log.tracking_token)
    body_html = append_tracking_pixel(body_html, pixel_url)

    result = send_via_mailbox(
        connection,
        to=email,
        subject=subject,
        html=body_html,
        extra_headers=list_unsubscribe_headers(unsubscribe_url),
    )

    if result.success:
        log.status = SendLogStatus.SENT
        log.provider_message_id = result.provider_message_id
        log.provider_thread_id = getattr(result, 'provider_thread_id', '') or ''
        log.mime_message_id = getattr(result, 'mime_message_id', '') or ''
        log.sent_at = timezone.now()
        log.save(
            update_fields=[
                'status',
                'provider_message_id',
                'provider_thread_id',
                'mime_message_id',
                'sent_at',
            ]
        )
        from apps.leads.services.lead_email_activity import (
            CAMPAIGN_EMAIL_ACTION,
            log_lead_email_contact,
        )

        log_lead_email_contact(
            lead,
            email_kind=CAMPAIGN_EMAIL_ACTION,
            subject=subject,
            details=f'Broadcast email sent — “{subject or campaign.name}”',
            changes={
                'campaign_id': str(campaign.id),
                'campaign_name': campaign.name,
                'send_log_id': str(log.id),
            },
        )
        return {'status': 'sent', 'log_id': str(log.id)}

    log.status = SendLogStatus.FAILED
    log.error_message = result.error[:2000]
    log.save(update_fields=['status', 'error_message'])
    return {'status': 'failed', 'reason': result.error}


def send_campaign_email_to_recipient(
    campaign: EmailCampaign,
    recipient: EmailCampaignRecipient,
    *,
    connection: MailboxConnection | None = None,
) -> dict:
    """Send one frozen broadcast recipient and update its status."""
    email = (recipient.email or '').strip()
    lead = recipient.lead

    def _mark(status: str, *, error: str = '', reason: str = '') -> dict:
        recipient.status = status
        recipient.mailbox_connection = connection
        recipient.error_message = (error or reason or '')[:2000]
        update_fields = ['status', 'mailbox_connection', 'error_message']
        if status == CampaignRecipientStatus.SENT:
            recipient.sent_at = timezone.now()
            update_fields.append('sent_at')
        recipient.save(update_fields=update_fields)
        status_label = {
            CampaignRecipientStatus.SENT: 'sent',
            CampaignRecipientStatus.FAILED: 'failed',
            CampaignRecipientStatus.SKIPPED: 'skipped',
        }.get(status, status)
        return {'status': status_label, 'reason': reason or error}

    if not email:
        return _mark(CampaignRecipientStatus.SKIPPED, reason='no_email')

    if is_unsubscribed(campaign.workspace_id, email):
        return _mark(CampaignRecipientStatus.SKIPPED, reason='unsubscribed')
    if is_excluded(campaign.workspace_id, email):
        return _mark(CampaignRecipientStatus.SKIPPED, reason='excluded')

    if lead is None:
        return _mark(CampaignRecipientStatus.SKIPPED, reason='lead_missing')

    if campaign.require_consent and not lead.consent_given:
        return _mark(CampaignRecipientStatus.SKIPPED, reason='no_consent')

    if connection is None:
        from apps.email_campaigns.services.broadcast import (
            resolve_campaign_sender_with_capacity,
        )

        connection = resolve_campaign_sender_with_capacity(campaign)
    if not connection:
        # Leave pending so a later tick can retry when capacity returns.
        return {'status': 'deferred', 'reason': 'no_capacity'}

    log = _get_or_create_send_log(
        workspace_id=campaign.workspace_id,
        lead=lead,
        recipient_email=email,
        campaign=campaign,
        connection=connection,
        source=SendLogSource.CAMPAIGN,
    )
    if log is None:
        return _mark(CampaignRecipientStatus.SKIPPED, reason='already_sent')
    if getattr(log, '_reclaim_exhausted', False):
        return _mark(
            CampaignRecipientStatus.FAILED,
            reason='send_retries_exhausted',
        )

    blocked = _emails_month_quota_block(campaign.workspace)
    if blocked:
        return _mark(
            CampaignRecipientStatus.SKIPPED,
            reason=blocked.get('reason') or 'plan_quota_emails_month',
        )

    subject, body_html = render_email_content(
        subject=campaign.subject,
        body_html=campaign.body_html,
        lead=lead,
        workspace=campaign.workspace,
        email_template=campaign.email_template,
        mailbox=connection,
    )
    unsubscribe_url = build_unsubscribe_url(
        campaign.workspace_id,
        email,
        tracking_token=log.tracking_token,
    )
    body_html = append_unsubscribe_footer(body_html, unsubscribe_url)
    body_html = wrap_tracked_links(
        body_html,
        log.tracking_token,
        unsubscribe_url=unsubscribe_url,
    )
    pixel_url = build_tracking_pixel_url(log.tracking_token)
    body_html = append_tracking_pixel(body_html, pixel_url)

    result = send_via_mailbox(
        connection,
        to=email,
        subject=subject,
        html=body_html,
        extra_headers=list_unsubscribe_headers(unsubscribe_url),
    )

    if result.success:
        log.status = SendLogStatus.SENT
        log.provider_message_id = result.provider_message_id
        log.provider_thread_id = getattr(result, 'provider_thread_id', '') or ''
        log.mime_message_id = getattr(result, 'mime_message_id', '') or ''
        log.sent_at = timezone.now()
        log.save(
            update_fields=[
                'status',
                'provider_message_id',
                'provider_thread_id',
                'mime_message_id',
                'sent_at',
            ]
        )
        marked = _mark(CampaignRecipientStatus.SENT)
        marked['log_id'] = str(log.id)
        from apps.leads.services.lead_email_activity import (
            CAMPAIGN_EMAIL_ACTION,
            log_lead_email_contact,
        )

        log_lead_email_contact(
            lead,
            email_kind=CAMPAIGN_EMAIL_ACTION,
            subject=subject,
            details=f'Broadcast email sent — “{subject or campaign.name}”',
            changes={
                'campaign_id': str(campaign.id),
                'campaign_name': campaign.name,
                'send_log_id': str(log.id),
            },
        )
        return marked

    log.status = SendLogStatus.FAILED
    log.error_message = result.error[:2000]
    log.save(update_fields=['status', 'error_message'])
    return _mark(CampaignRecipientStatus.FAILED, error=result.error)


def send_sequence_step_email(enrollment: SequenceEnrollment) -> dict:
    from apps.email_campaigns.models import EnrollmentStatus, SequenceStatus

    sequence = enrollment.sequence
    if enrollment.status != EnrollmentStatus.ACTIVE:
        return {'status': 'skipped', 'reason': 'enrollment_not_active'}
    if sequence.status != SequenceStatus.ACTIVE:
        return {'status': 'skipped', 'reason': 'sequence_not_active'}

    lead = enrollment.lead
    email = (lead.email or '').strip()
    if not email:
        return {'status': 'skipped', 'reason': 'no_email'}

    if sequence.require_consent and not lead.consent_given:
        return {'status': 'skipped', 'reason': 'no_consent'}

    if is_unsubscribed(sequence.workspace_id, email):
        enrollment.status = EnrollmentStatus.UNSUBSCRIBED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        return {'status': 'skipped', 'reason': 'unsubscribed'}
    if is_excluded(sequence.workspace_id, email):
        # Added to the do-not-contact list after they were enrolled.
        enrollment.status = EnrollmentStatus.REMOVED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        return {'status': 'skipped', 'reason': 'excluded'}

    step = sequence.steps.filter(
        step_order=enrollment.current_step_order,
        is_enabled=True,
    ).first()
    if not step:
        return {'status': 'skipped', 'reason': 'no_step'}

    from apps.email_campaigns.services.sender_pool import resolve_enrollment_sender

    connection = resolve_enrollment_sender(sequence, enrollment)
    if not connection:
        # All pool mailboxes at capacity (or none configured). Push to next day
        # so beat does not spin every minute on the same due rows.
        from apps.email_campaigns.services.enrollment import (
            defer_enrollment_to_next_capacity_day,
        )

        next_at = defer_enrollment_to_next_capacity_day(enrollment)
        return {
            'status': 'deferred',
            'reason': 'no_capacity',
            'next_send_at': next_at.isoformat() if next_at else None,
        }
    # Pin sender on first successful resolve; update only on failover.
    if enrollment.sender_connection_id != connection.id:
        enrollment.sender_connection = connection
        enrollment.save(update_fields=['sender_connection'])

    log = _get_or_create_send_log(
        workspace_id=sequence.workspace_id,
        lead=lead,
        recipient_email=email,
        enrollment=enrollment,
        step=step,
        connection=connection,
        source=SendLogSource.SEQUENCE,
    )
    if log is None:
        return {'status': 'skipped', 'reason': 'already_sent'}
    if getattr(log, '_reclaim_exhausted', False):
        enrollment.status = EnrollmentStatus.FAILED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        return {'status': 'failed', 'reason': 'send_retries_exhausted'}

    blocked = _emails_month_quota_block(sequence.workspace)
    if blocked:
        return blocked

    step_subject, step_body = step_content_for_lead(step, lead)
    subject, body_html = render_email_content(
        subject=step_subject,
        body_html=step_body,
        lead=lead,
        workspace=sequence.workspace,
        email_template=step.email_template,
        mailbox=connection,
    )
    unsubscribe_url = build_unsubscribe_url(
        sequence.workspace_id,
        email,
        tracking_token=log.tracking_token,
    )
    body_html = append_unsubscribe_footer(body_html, unsubscribe_url)
    body_html = wrap_tracked_links(
        body_html,
        log.tracking_token,
        unsubscribe_url=unsubscribe_url,
    )
    pixel_url = build_tracking_pixel_url(log.tracking_token)
    body_html = append_tracking_pixel(body_html, pixel_url)

    result = send_via_mailbox(
        connection,
        to=email,
        subject=subject,
        html=body_html,
        extra_headers=list_unsubscribe_headers(unsubscribe_url),
    )

    if result.success:
        log.status = SendLogStatus.SENT
        log.provider_message_id = result.provider_message_id
        log.provider_thread_id = getattr(result, 'provider_thread_id', '') or ''
        log.mime_message_id = getattr(result, 'mime_message_id', '') or ''
        log.sent_at = timezone.now()
        log.save(
            update_fields=[
                'status',
                'provider_message_id',
                'provider_thread_id',
                'mime_message_id',
                'sent_at',
            ]
        )
        from apps.email_campaigns.services.enrollment import advance_enrollment_after_send

        advance_enrollment_after_send(enrollment)
        from apps.leads.services.lead_email_activity import (
            SEQUENCE_EMAIL_ACTION,
            log_lead_email_contact,
        )

        log_lead_email_contact(
            lead,
            email_kind=SEQUENCE_EMAIL_ACTION,
            subject=subject,
            details=(
                f'Sequence email sent (step {step.step_order}'
                f'{f" — {sequence.name}" if sequence.name else ""})'
                f' — “{subject or "Untitled"}”'
            ),
            changes={
                'sequence_id': str(sequence.id),
                'sequence_name': sequence.name,
                'step_id': str(step.id),
                'step_order': step.step_order,
                'send_log_id': str(log.id),
            },
        )
        return {'status': 'sent', 'log_id': str(log.id)}

    # Daily limit: defer to next capacity day; keep enrollment active.
    if 'Daily send limit' in (result.error or ''):
        log.delete()
        from apps.email_campaigns.services.enrollment import (
            defer_enrollment_to_next_capacity_day,
        )

        next_at = defer_enrollment_to_next_capacity_day(enrollment)
        return {
            'status': 'deferred',
            'reason': 'daily_limit',
            'next_send_at': next_at.isoformat() if next_at else None,
        }

    # Permanent provider rejection → stop enrollment.
    if _is_permanent_send_failure(result.error or ''):
        log.status = SendLogStatus.FAILED
        log.error_message = (result.error or '')[:2000]
        log.save(update_fields=['status', 'error_message'])
        enrollment.status = EnrollmentStatus.FAILED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        return {'status': 'failed', 'reason': result.error}

    # Transient failure: keep FAILED log for one reclaim cycle, defer 30 minutes.
    from datetime import timedelta

    was_retry = (log.error_message or '').startswith('[retried]')
    log.status = SendLogStatus.FAILED
    prefix = '[retried] ' if was_retry or log.error_message == '[retried]' else ''
    log.error_message = f'{prefix}{(result.error or "")}'[:2000]
    log.save(update_fields=['status', 'error_message'])

    if was_retry or (log.error_message or '').startswith('[retried]'):
        # Second failure after reclaim — stop spinning.
        enrollment.status = EnrollmentStatus.FAILED
        enrollment.next_send_at = None
        enrollment.save(update_fields=['status', 'next_send_at'])
        return {'status': 'failed', 'reason': result.error}

    enrollment.next_send_at = timezone.now() + timedelta(minutes=30)
    enrollment.save(update_fields=['next_send_at'])
    return {
        'status': 'deferred',
        'reason': 'transient_failure',
        'next_send_at': enrollment.next_send_at.isoformat(),
    }
