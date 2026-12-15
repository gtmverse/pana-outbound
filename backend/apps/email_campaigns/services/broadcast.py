"""Throttled broadcast send: freeze audience, capacity-aware ticks, ETA."""

from __future__ import annotations

from datetime import timezone as dt_timezone
import logging
import math
import zoneinfo
from datetime import date, datetime, time, timedelta
from typing import Any

from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from apps.email_campaigns.models import (
    CampaignRecipientStatus,
    CampaignStatus,
    EmailCampaign,
    EmailCampaignRecipient,
    MailboxConnection,
    MailboxConnectionStatus,
)
from apps.email_campaigns.services.audience import build_audience_queryset
from apps.email_campaigns.services.mailbox_send import (
    check_send_limit,
    _reset_daily_counter_if_needed,
)
from apps.email_campaigns.services.sender_pool import (
    normalize_sender_pool,
    resolve_weighted_sender,
)

logger = logging.getLogger(__name__)

TICK_INTERVAL_MINUTES = 12
MIN_PER_MAILBOX_DAILY = 30
MAX_PER_MAILBOX_DAILY = 50
DEFAULT_PER_MAILBOX_DAILY = 40
DEFAULT_WINDOW_START = time(9, 0)
DEFAULT_WINDOW_END = time(17, 0)


def clamp_per_mailbox_daily_limit(value: Any) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        n = DEFAULT_PER_MAILBOX_DAILY
    return max(MIN_PER_MAILBOX_DAILY, min(MAX_PER_MAILBOX_DAILY, n))


def campaign_timezone(campaign: EmailCampaign):
    try:
        return zoneinfo.ZoneInfo(campaign.timezone or 'UTC')
    except Exception:
        return zoneinfo.ZoneInfo('UTC')


def campaign_local_now(campaign: EmailCampaign, now: datetime | None = None) -> datetime:
    now = now or timezone.now()
    return now.astimezone(campaign_timezone(campaign))


def send_window_bounds(campaign: EmailCampaign) -> tuple[time, time]:
    start = campaign.send_window_start or DEFAULT_WINDOW_START
    end = campaign.send_window_end or DEFAULT_WINDOW_END
    return start, end


def is_within_send_window(
    campaign: EmailCampaign,
    now: datetime | None = None,
) -> bool:
    local = campaign_local_now(campaign, now)
    start, end = send_window_bounds(campaign)
    if start <= end:
        return start <= local.time() <= end
    # Overnight window (e.g. 22:00–06:00)
    return local.time() >= start or local.time() <= end


def window_duration_minutes(campaign: EmailCampaign) -> int:
    start, end = send_window_bounds(campaign)
    start_m = start.hour * 60 + start.minute
    end_m = end.hour * 60 + end.minute
    if end_m >= start_m:
        return max(1, end_m - start_m)
    return max(1, (24 * 60 - start_m) + end_m)


def slots_in_window(campaign: EmailCampaign) -> int:
    return max(1, math.ceil(window_duration_minutes(campaign) / TICK_INTERVAL_MINUTES))


def _pool_entries(campaign: EmailCampaign) -> list[dict]:
    pool = normalize_sender_pool(campaign.sender_pool)
    if pool:
        return pool
    if campaign.sender_connection_id:
        return [{'mailbox_id': str(campaign.sender_connection_id), 'weight': 1}]
    return []


def _connected_pool_mailboxes(campaign: EmailCampaign) -> dict[str, MailboxConnection]:
    entries = _pool_entries(campaign)
    if not entries:
        return {}
    ids = [e['mailbox_id'] for e in entries]
    return {
        str(m.id): m
        for m in MailboxConnection.objects.filter(
            workspace_id=campaign.workspace_id,
            id__in=ids,
            status=MailboxConnectionStatus.CONNECTED,
        )
    }


def _local_day_bounds_utc(
    campaign: EmailCampaign,
    day: date | None = None,
) -> tuple[datetime, datetime]:
    tz = campaign_timezone(campaign)
    local_now = campaign_local_now(campaign)
    day = day or local_now.date()
    start_local = datetime.combine(day, time.min, tzinfo=tz)
    end_local = start_local + timedelta(days=1)
    return start_local.astimezone(dt_timezone.utc), end_local.astimezone(dt_timezone.utc)


def campaign_mailbox_sent_today(
    campaign: EmailCampaign,
    mailbox_id,
    *,
    day: date | None = None,
) -> int:
    start_utc, end_utc = _local_day_bounds_utc(campaign, day)
    return EmailCampaignRecipient.objects.filter(
        campaign=campaign,
        mailbox_connection_id=mailbox_id,
        status=CampaignRecipientStatus.SENT,
        sent_at__gte=start_utc,
        sent_at__lt=end_utc,
    ).count()


def mailbox_remaining_for_campaign(
    campaign: EmailCampaign,
    connection: MailboxConnection,
) -> int:
    """Emails still allowed today for this mailbox under campaign + mailbox caps."""
    _reset_daily_counter_if_needed(connection)
    mailbox_left = max(0, connection.daily_send_limit - connection.daily_send_count)
    if mailbox_left <= 0 or check_send_limit(connection):
        return 0
    per_day = clamp_per_mailbox_daily_limit(campaign.per_mailbox_daily_limit)
    already = campaign_mailbox_sent_today(campaign, connection.id)
    campaign_left = max(0, per_day - already)
    return min(mailbox_left, campaign_left)


def resolve_campaign_sender_with_capacity(
    campaign: EmailCampaign,
) -> MailboxConnection | None:
    """Weighted pick among pool mailboxes that still have remaining daily capacity."""
    entries = _pool_entries(campaign)
    mailboxes = _connected_pool_mailboxes(campaign)
    if not entries or not mailboxes:
        return None

    eligible_pool = []
    for entry in entries:
        connection = mailboxes.get(entry['mailbox_id'])
        if not connection:
            continue
        if mailbox_remaining_for_campaign(campaign, connection) <= 0:
            continue
        eligible_pool.append(
            {'mailbox_id': entry['mailbox_id'], 'weight': entry['weight']}
        )

    if not eligible_pool:
        return None

    return resolve_weighted_sender(
        workspace_id=campaign.workspace_id,
        sender_pool=eligible_pool,
        # Do not fall back to over-limit mailboxes.
        sender_connection_id=None,
        sender_connection=None,
        allow_over_limit_fallback=False,
    )


def estimate_daily_capacity(campaign: EmailCampaign) -> dict:
    """
    Preview/ETA capacity using configured caps (not remaining-today for estimate days,
    but include remaining for live progress).
    """
    entries = _pool_entries(campaign)
    mailboxes = _connected_pool_mailboxes(campaign)
    per_day = clamp_per_mailbox_daily_limit(campaign.per_mailbox_daily_limit)
    per_mailbox = []
    configured_total = 0
    remaining_total = 0

    for entry in entries:
        mid = entry['mailbox_id']
        connection = mailboxes.get(mid)
        if not connection:
            per_mailbox.append({
                'mailbox_id': mid,
                'email_address': None,
                'weight': entry['weight'],
                'configured_daily': 0,
                'remaining_today': 0,
                'connected': False,
            })
            continue
        _reset_daily_counter_if_needed(connection)
        configured = min(per_day, connection.daily_send_limit)
        remaining = mailbox_remaining_for_campaign(campaign, connection)
        configured_total += configured
        remaining_total += remaining
        per_mailbox.append({
            'mailbox_id': mid,
            'email_address': connection.email_address,
            'weight': entry['weight'],
            'configured_daily': configured,
            'remaining_today': remaining,
            'connected': True,
        })

    return {
        'per_mailbox_daily_limit': per_day,
        'mailbox_count': sum(1 for p in per_mailbox if p['connected']),
        'daily_capacity': configured_total,
        'remaining_today': remaining_total,
        'per_mailbox': per_mailbox,
    }


def estimate_send(
    campaign: EmailCampaign,
    *,
    recipient_count: int | None = None,
) -> dict:
    if recipient_count is None:
        has_frozen = campaign.recipients.exists()
        if has_frozen and campaign.status in (
            CampaignStatus.SENDING,
            CampaignStatus.SCHEDULED,
            CampaignStatus.COMPLETED,
        ):
            pending = campaign.recipients.filter(
                status=CampaignRecipientStatus.PENDING,
            ).count()
            recipient_count = campaign.total_recipients or campaign.recipients.count()
        else:
            qs = build_audience_queryset(
                campaign.workspace_id,
                campaign.audience_filter,
                require_consent=campaign.require_consent,
                user=getattr(campaign, 'created_by', None),
            )
            recipient_count = qs.count()
            pending = recipient_count
    else:
        pending = recipient_count

    capacity = estimate_daily_capacity(campaign)
    daily = capacity['daily_capacity']
    if daily <= 0:
        estimated_days = None
    else:
        estimated_days = math.ceil(pending / daily) if pending > 0 else 0

    return {
        'recipient_count': recipient_count,
        'pending_count': pending,
        'daily_capacity': daily,
        'remaining_today': capacity['remaining_today'],
        'estimated_days': estimated_days,
        'per_mailbox_daily_limit': capacity['per_mailbox_daily_limit'],
        'mailbox_count': capacity['mailbox_count'],
        'per_mailbox': capacity['per_mailbox'],
        'timezone': campaign.timezone or 'UTC',
        'send_window_start': (
            campaign.send_window_start.strftime('%H:%M')
            if campaign.send_window_start
            else DEFAULT_WINDOW_START.strftime('%H:%M')
        ),
        'send_window_end': (
            campaign.send_window_end.strftime('%H:%M')
            if campaign.send_window_end
            else DEFAULT_WINDOW_END.strftime('%H:%M')
        ),
    }


@transaction.atomic
def freeze_audience(campaign: EmailCampaign) -> int:
    """Snapshot matching leads into EmailCampaignRecipient rows."""
    qs = build_audience_queryset(
        campaign.workspace_id,
        campaign.audience_filter,
        require_consent=campaign.require_consent,
        user=getattr(campaign, 'created_by', None),
    )
    # Clear any previous freeze (e.g. re-send from draft is not allowed, but safe)
    EmailCampaignRecipient.objects.filter(campaign=campaign).delete()

    batch: list[EmailCampaignRecipient] = []
    seen: set[str] = set()
    for lead in qs.iterator(chunk_size=500):
        email = (lead.email or '').strip().lower()
        if not email or email in seen:
            continue
        seen.add(email)
        batch.append(
            EmailCampaignRecipient(
                campaign=campaign,
                lead=lead,
                email=email,
                status=CampaignRecipientStatus.PENDING,
            )
        )
        if len(batch) >= 500:
            EmailCampaignRecipient.objects.bulk_create(batch, ignore_conflicts=True)
            batch = []
    if batch:
        EmailCampaignRecipient.objects.bulk_create(batch, ignore_conflicts=True)

    total = EmailCampaignRecipient.objects.filter(campaign=campaign).count()
    campaign.total_recipients = total
    campaign.sent_count = 0
    campaign.failed_count = 0
    campaign.skipped_count = 0
    campaign.save(
        update_fields=[
            'total_recipients',
            'sent_count',
            'failed_count',
            'skipped_count',
            'updated_at',
        ]
    )
    return total


def start_broadcast_campaign(campaign: EmailCampaign) -> EmailCampaign:
    """Freeze audience and mark campaign as sending."""
    if campaign.status in (CampaignStatus.COMPLETED, CampaignStatus.CANCELLED):
        return campaign
    freeze_audience(campaign)
    campaign.status = CampaignStatus.SENDING
    campaign.started_at = timezone.now()
    campaign.completed_at = None
    campaign.save(
        update_fields=['status', 'started_at', 'completed_at', 'updated_at']
    )
    return campaign


def tick_send_quota(campaign: EmailCampaign) -> int:
    """How many emails to attempt this beat tick to spread across the window."""
    capacity = estimate_daily_capacity(campaign)
    daily = capacity['daily_capacity']
    if daily <= 0:
        return 0
    slots = slots_in_window(campaign)
    return max(1, math.ceil(daily / slots))


def _refresh_campaign_counters(campaign: EmailCampaign) -> None:
    counts = (
        EmailCampaignRecipient.objects.filter(campaign=campaign)
        .values('status')
        .annotate(n=Count('id'))
    )
    by_status = {row['status']: row['n'] for row in counts}
    campaign.sent_count = by_status.get(CampaignRecipientStatus.SENT, 0)
    campaign.failed_count = by_status.get(CampaignRecipientStatus.FAILED, 0)
    campaign.skipped_count = by_status.get(CampaignRecipientStatus.SKIPPED, 0)
    campaign.save(
        update_fields=[
            'sent_count',
            'failed_count',
            'skipped_count',
            'updated_at',
        ]
    )


def _mark_completed_if_done(campaign: EmailCampaign) -> bool:
    pending = EmailCampaignRecipient.objects.filter(
        campaign=campaign,
        status=CampaignRecipientStatus.PENDING,
    ).exists()
    if pending:
        return False
    _refresh_campaign_counters(campaign)
    campaign.status = CampaignStatus.COMPLETED
    campaign.completed_at = timezone.now()
    campaign.save(update_fields=['status', 'completed_at', 'updated_at'])
    return True


def process_broadcast_campaign_tick(campaign: EmailCampaign) -> dict:
    """Send up to this tick's quota for one active campaign."""
    from apps.email_campaigns.services.send_orchestrator import (
        send_campaign_email_to_recipient,
    )

    if campaign.status != CampaignStatus.SENDING:
        return {'skipped': True, 'reason': 'not_sending'}

    if not is_within_send_window(campaign):
        return {'skipped': True, 'reason': 'outside_window'}

    if _mark_completed_if_done(campaign):
        return {'completed': True, 'sent': 0}

    quota = tick_send_quota(campaign)
    remaining_today = estimate_daily_capacity(campaign)['remaining_today']
    to_send = min(quota, remaining_today)
    if to_send <= 0:
        return {'skipped': True, 'reason': 'no_capacity_today', 'sent': 0}

    sent = failed = skipped = 0
    recipients = list(
        EmailCampaignRecipient.objects.filter(
            campaign=campaign,
            status=CampaignRecipientStatus.PENDING,
        )
        .select_related('lead')
        .order_by('created_at')[:to_send]
    )

    for recipient in recipients:
        connection = resolve_campaign_sender_with_capacity(campaign)
        if not connection:
            # No mailbox capacity left today — stop this tick.
            break
        try:
            result = send_campaign_email_to_recipient(
                campaign,
                recipient,
                connection=connection,
            )
        except Exception:
            logger.exception(
                'Broadcast send failed campaign=%s recipient=%s',
                campaign.id,
                recipient.id,
            )
            recipient.status = CampaignRecipientStatus.FAILED
            recipient.error_message = 'Unexpected send error'
            recipient.mailbox_connection = connection
            recipient.save(
                update_fields=[
                    'status',
                    'error_message',
                    'mailbox_connection',
                ]
            )
            failed += 1
            continue

        status = result.get('status')
        if status == 'sent':
            sent += 1
        elif status == 'failed':
            failed += 1
        elif status == 'deferred':
            break
        else:
            skipped += 1

    _refresh_campaign_counters(campaign)
    completed = _mark_completed_if_done(campaign)
    return {
        'sent': sent,
        'failed': failed,
        'skipped': skipped,
        'completed': completed,
        'quota': to_send,
    }


def process_broadcast_send_ticks() -> dict:
    """Beat entrypoint: start due scheduled campaigns and process sending ticks."""
    now = timezone.now()
    started = 0
    due = EmailCampaign.objects.filter(
        status=CampaignStatus.SCHEDULED,
        scheduled_at__lte=now,
    ).select_related('workspace', 'sender_connection')[:50]
    for campaign in due:
        try:
            start_broadcast_campaign(campaign)
            started += 1
        except Exception:
            logger.exception('Failed to start scheduled campaign %s', campaign.id)

    processed = 0
    results = []
    sending = EmailCampaign.objects.filter(
        status=CampaignStatus.SENDING,
    ).select_related('workspace', 'sender_connection')[:100]
    for campaign in sending:
        try:
            result = process_broadcast_campaign_tick(campaign)
            results.append({'campaign_id': str(campaign.id), **result})
            processed += 1
        except Exception:
            logger.exception('Broadcast tick failed for %s', campaign.id)

    return {'started': started, 'processed': processed, 'results': results}
