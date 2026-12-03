"""Celery tasks for email campaigns."""

from __future__ import annotations

import logging

from celery import shared_task
from django.utils import timezone

logger = logging.getLogger(__name__)


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=30,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=300,
)
def start_broadcast_campaign_task(self, campaign_id: str):
    """Freeze audience and mark campaign sending (beat ticks do the actual sends)."""
    from apps.email_campaigns.models import CampaignStatus, EmailCampaign
    from apps.email_campaigns.services.broadcast import start_broadcast_campaign

    try:
        campaign = EmailCampaign.objects.select_related(
            'workspace', 'sender_connection'
        ).get(id=campaign_id)
    except EmailCampaign.DoesNotExist:
        logger.warning('Campaign %s not found', campaign_id)
        return

    if campaign.status in (CampaignStatus.CANCELLED, CampaignStatus.COMPLETED):
        return {'skipped': True}

    start_broadcast_campaign(campaign)
    return {'started': True, 'total_recipients': campaign.total_recipients}


# Backwards-compatible alias for older call sites / queued jobs.
@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=30,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=300,
)
def execute_broadcast_campaign(self, campaign_id: str):
    return start_broadcast_campaign_task(campaign_id)


@shared_task
def process_broadcast_send_tick():
    from apps.email_campaigns.services.broadcast import process_broadcast_send_ticks

    return process_broadcast_send_ticks()


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=30,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def send_sequence_step_task(self, enrollment_id: str):
    from apps.email_campaigns.models import SequenceEnrollment
    from apps.email_campaigns.services.send_orchestrator import send_sequence_step_email
    from apps.email_campaigns.services.token_refresh import TransientProviderError

    try:
        enrollment = SequenceEnrollment.objects.select_related(
            'sequence',
            'sequence__workspace',
            'lead',
            'sender_connection',
            'sequence__sender_connection',
        ).prefetch_related('sequence__steps').get(id=enrollment_id)
    except SequenceEnrollment.DoesNotExist:
        return

    relay = _relay_run(enrollment)
    try:
        result = send_sequence_step_email(enrollment)
    except TransientProviderError as exc:
        _close_relay(relay, failed=True, text="Mailbox busy; will retry")
        raise self.retry(exc=exc)
    except Exception:
        _close_relay(relay, failed=True, text="Send failed")
        raise
    _close_relay(relay, result=result)
    return result


def _relay_run(enrollment):
    """Show Relay sending this step on the live agents view (autopilot sequences only)."""
    try:
        from apps.outbound.models import AutopilotCampaign
        from apps.outbound.services import agent_runs

        campaign = AutopilotCampaign.objects.filter(email_sequence_id=enrollment.sequence_id).only("id").first()
        if campaign is None:
            return None
        lead = enrollment.lead
        who = (
            " ".join(x for x in (getattr(lead, 'first_name', ''), getattr(lead, 'last_name', '')) if x)
            or getattr(lead, 'email', '')
            or 'a prospect'
        )
        run = agent_runs.start(
            enrollment.sequence.workspace_id, "relay", "Sending emails",
            detail=f"Sending step {enrollment.current_step_order} to {who}", total=1, campaign=campaign,
        )
        if run is not None:
            run._who = who
            run._step = enrollment.current_step_order
        return run
    except Exception:
        return None


def _close_relay(run, *, result=None, failed=False, text=""):
    if run is None:
        return
    from apps.outbound.services import agent_runs

    if failed:
        agent_runs.close(run, status="failed", result=text)
        return
    status = (result or {}).get("status") if isinstance(result, dict) else None
    who, step = getattr(run, "_who", "a prospect"), getattr(run, "_step", "")
    if status == "sent":
        agent_runs.close(run, result=f"Sent step {step} to {who}")
    elif status == "deferred":
        # Nothing was sent (no capacity yet): not work worth showing.
        try:
            run.delete()
        except Exception:
            agent_runs.close(run, result=f"Holding step {step} for {who} until there's sending capacity")
    elif status == "failed":
        agent_runs.close(run, status="failed", result=f"Couldn't send step {step} to {who}")
    else:
        agent_runs.close(run, result=f"Skipped step {step} for {who}")


@shared_task
def process_due_sequence_enrollments():
    from datetime import timedelta

    from django.db import transaction

    from apps.email_campaigns.models import (
        EnrollmentStatus,
        SequenceEnrollment,
        SequenceStatus,
    )

    now = timezone.now()
    # Short lease so overlapping beat ticks don't double-enqueue the same rows.
    lease_until = now + timedelta(minutes=5)
    with transaction.atomic():
        due = list(
            SequenceEnrollment.objects.select_for_update(skip_locked=True)
            .filter(
                status=EnrollmentStatus.ACTIVE,
                sequence__status=SequenceStatus.ACTIVE,
                next_send_at__lte=now,
            )
            .order_by('next_send_at', 'id')[:200]
        )
        due_ids = []
        for enrollment in due:
            enrollment.next_send_at = lease_until
            enrollment.save(update_fields=['next_send_at'])
            due_ids.append(enrollment.id)

    for enrollment_id in due_ids:
        send_sequence_step_task.delay(str(enrollment_id))
    return {'processed': len(due_ids)}


@shared_task
def process_sequence_reply_checks():
    from apps.email_campaigns.services.bounce_detection import (
        process_sequence_bounce_checks,
    )
    from apps.email_campaigns.services.reply_detection import (
        process_sequence_reply_checks as run_replies,
    )

    # Bounces first so hard-bounce doesn't get counted as a reply edge case.
    bounces = process_sequence_bounce_checks(limit=200)
    replies = run_replies(limit=200)
    return {'replies': replies, 'bounces': bounces}


@shared_task(
    bind=True,
    max_retries=2,
    default_retry_delay=60,
)
def ensure_mailbox_push_task(self, connection_id: str):
    """Start or renew Gmail watch / Outlook Graph subscription for a mailbox."""
    from apps.email_campaigns.models import MailboxConnection, MailboxConnectionStatus
    from apps.email_campaigns.services.mailbox_push import start_mailbox_push

    try:
        connection = MailboxConnection.objects.get(id=connection_id)
    except MailboxConnection.DoesNotExist:
        return {'skipped': True, 'reason': 'not_found'}
    if connection.status != MailboxConnectionStatus.CONNECTED:
        return {'skipped': True, 'reason': 'not_connected'}
    return start_mailbox_push(connection)


@shared_task
def renew_mailbox_push_watches():
    """Renew expiring Gmail watches and Outlook subscriptions."""
    from apps.email_campaigns.services.mailbox_push import renew_all_mailbox_push

    return renew_all_mailbox_push(limit=200)


@shared_task
def sync_audience_sequence_enrollments():
    """Add new matching leads to keep-in-sync audience campaigns."""
    from apps.email_campaigns.services.enrollment import (
        sync_active_audience_sequences,
    )

    return sync_active_audience_sequences()


@shared_task
def refresh_expiring_mailbox_tokens():
    from datetime import timedelta

    from apps.email_campaigns.models import (
        MailboxConnection,
        MailboxConnectionStatus,
        MailboxProvider,
    )
    from apps.email_campaigns.services.token_refresh import ensure_valid_access_token

    threshold = timezone.now() + timedelta(hours=24)
    candidates = (
        MailboxConnection.objects.filter(
            provider__in=[MailboxProvider.GMAIL, MailboxProvider.OUTLOOK],
        )
        .exclude(status=MailboxConnectionStatus.DISCONNECTED)
        .order_by('expires_at')[:100]
    )
    refreshed = 0
    healed = 0
    for conn in candidates:
        try:
            creds = conn.credentials or {}
            if not creds.get('refresh_token'):
                continue

            needs_refresh = (
                conn.status == MailboxConnectionStatus.CONNECTED
                and conn.expires_at is not None
                and conn.expires_at <= threshold
            )
            needs_heal = conn.status in (
                MailboxConnectionStatus.ERROR,
                MailboxConnectionStatus.EXPIRED,
            )
            if not needs_refresh and not needs_heal:
                continue

            prior_status = conn.status
            ensure_valid_access_token(conn)
            refreshed += 1
            if prior_status != MailboxConnectionStatus.CONNECTED:
                healed += 1
        except Exception:
            logger.exception('Failed to refresh mailbox token %s', conn.id)
    return {'refreshed': refreshed, 'healed': healed}


@shared_task
def reset_daily_send_counters():
    from datetime import date

    from apps.email_campaigns.models import MailboxConnection

    today = date.today()
    updated = MailboxConnection.objects.exclude(
        daily_send_reset_at=today,
    ).update(daily_send_count=0, daily_send_reset_at=today)
    return {'reset': updated}
