"""Workspace usage counters for plan quotas."""

from __future__ import annotations

from django.db.models import Count
from django.utils import timezone

from apps.billing.entitlements.resolver import get_workspace_entitlements
from apps.billing.services.credits.queries import get_workspace_credit_balance


def calendar_month_start_utc():
    """Start of the current UTC calendar month (aware)."""
    now = timezone.now()
    if timezone.is_naive(now):
        now = timezone.make_aware(now, timezone.utc)
    now = now.astimezone(timezone.utc)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _non_billable_user_ids(workspace) -> list:
    """
    Platform staff parked in a workspace they provisioned are not customer seats.

    They stay members after handover, so counting them would push single-seat
    individual plans over their limit before the customer is even invited.
    """
    from apps.platform.services.workspace_provision import (
        is_platform_provisioned_workspace,
    )

    if not is_platform_provisioned_workspace(workspace):
        return []

    from apps.platform.models.platform_admin import PlatformAdmin

    return list(
        PlatformAdmin.objects.filter(is_active=True).values_list('user_id', flat=True)
    )


def count_seats(workspace) -> int:
    """
    Billable seats = active members only.

    Pending invitations do not hold a seat; the limit is enforced again when an
    invite is accepted (see apps.users.api.auth_invite), so an unaccepted invite
    never shows up as used on the billing page.
    """
    from apps.workspaces.models import WorkspaceMembership

    return (
        WorkspaceMembership.objects.filter(
            workspace_id=workspace.pk,
            is_active=True,
        )
        .exclude(user_id__in=_non_billable_user_ids(workspace))
        .count()
    )


def count_pending_invites(workspace) -> int:
    """Outstanding invitations (not billable, shown alongside seat usage)."""
    from apps.workspaces.models import WorkspaceMembership

    return (
        WorkspaceMembership.objects.filter(
            workspace_id=workspace.pk,
            is_active=False,
            invite_token__isnull=False,
        )
        .exclude(user_id__in=_non_billable_user_ids(workspace))
        .count()
    )


# Individual plans never go above this, even if a higher tier is configured.
INDIVIDUAL_CONTACTS_CAP = 1000

# Olai plans above Starter have no contact cap (the pricing sheet sets none).
CONTACTS_CAP_EXEMPT_TIERS = frozenset({'olai_pro', 'olai_team', 'olai_enterprise'})


def effective_contacts_limit(ent) -> int | None:
    """
    Contacts cap for a workspace.

    Team plans keep their catalog limit. Individual plans keep a lower limit
    (Free, Solo, Lite) and cannot exceed 1,000 in total. Olai Pro, Team and
    Enterprise use their catalog limit (unlimited by default).
    """
    limit = ent.limit('contacts') if ent is not None else None
    segment = (getattr(ent, 'segment', None) or '').lower()
    if segment != 'individual':
        return limit
    if getattr(ent, 'plan_tier', None) in CONTACTS_CAP_EXEMPT_TIERS:
        return limit
    if limit is None:
        return INDIVIDUAL_CONTACTS_CAP
    return min(int(limit), INDIVIDUAL_CONTACTS_CAP)


def count_contacts(workspace) -> int:
    """Workspace leads count toward the contacts quota."""
    from apps.leads.models import Lead

    return Lead.objects.filter(workspace_id=workspace.pk).count()


def count_digital_cards(workspace) -> int:
    """Workspace digital business cards count toward the digital_cards quota."""
    from apps.users.models import BusinessCard

    return BusinessCard.objects.filter(workspace_id=workspace.pk).count()


def count_emails_month(workspace) -> int:
    """Successful campaign/sequence (etc.) sends in the current UTC month."""
    from apps.email_campaigns.models.send_log import EmailSendLog, SendLogStatus

    start = calendar_month_start_utc()
    return EmailSendLog.objects.filter(
        workspace_id=workspace.pk,
        status=SendLogStatus.SENT,
        sent_at__gte=start,
    ).count()


def count_badge_scans(workspace) -> int:
    """
    Badge / business-card OCR scans in the current UTC month.

    Counts completed bulk scan items plus quick-lead OCR captures that are not
    already tied to a scan item (avoids double-counting). Extract-only OCR
    (LeadOcrView) is gated against this total but is not counted until a lead
    or scan item exists.
    """
    from apps.leads.models import Lead
    from apps.leads.models.card_scan import LeadCardScanItem

    start = calendar_month_start_utc()
    items = LeadCardScanItem.objects.filter(
        batch__workspace_id=workspace.pk,
        status=LeadCardScanItem.Status.COMPLETED,
        updated_at__gte=start,
    ).count()
    quick = (
        Lead.objects.filter(
            workspace_id=workspace.pk,
            source__in=('ocr', 'business_card'),
            captured_at__gte=start,
        )
        .annotate(_scan_n=Count('card_scan_items'))
        .filter(_scan_n=0)
        .count()
    )
    return items + quick


def count_card_scans(workspace) -> int:
    """Olai business card scans this UTC month (badge scans use credits instead)."""
    from apps.billing.models import PlanUsageEvent

    return PlanUsageEvent.objects.filter(
        workspace_id=workspace.pk,
        key=PlanUsageEvent.KEY_CARD_SCAN,
        created_at__gte=calendar_month_start_utc(),
    ).count()


def count_trial_badge_scans(workspace) -> int:
    """Olai Free trial badge scans ever used (lifetime, not monthly)."""
    from apps.billing.models import PlanUsageEvent

    return PlanUsageEvent.objects.filter(
        workspace_id=workspace.pk,
        key=PlanUsageEvent.KEY_BADGE_SCAN,
    ).count()


def usage_snapshot(workspace) -> dict:
    """Current usage vs entitlements limits for billing/UI."""
    ent = get_workspace_entitlements(workspace)
    seats_used = count_seats(workspace)
    pending_invites = count_pending_invites(workspace)
    contacts_used = count_contacts(workspace)
    emails_used = count_emails_month(workspace)
    scans_used = count_badge_scans(workspace)
    cards_used = count_digital_cards(workspace)
    credits = get_workspace_credit_balance(workspace.id)
    from apps.billing.services.credits.grants import (
        period_key_for_workspace,
        plan_credits_roll_over,
        plan_spent_for_period,
    )

    period_key = period_key_for_workspace(workspace, ent)
    plan_spent = plan_spent_for_period(
        workspace.id,
        period_key,
        credits.get('plan_balance'),
    )
    return {
        'seats': {
            'used': seats_used,
            'limit': ent.limit('seats'),
            'pending_invites': pending_invites,
        },
        'contacts': {
            'used': contacts_used,
            'limit': effective_contacts_limit(ent),
        },
        'emails_month': {
            'used': emails_used,
            'limit': ent.limit('emails_month'),
        },
        'badge_scans': {
            'used': scans_used,
            'limit': ent.limit('badge_scans'),
        },
        # Olai plans only: business card scans vs the monthly quota.
        'card_scans': (
            {
                'used': count_card_scans(workspace),
                'limit': ent.limit('card_scans_month'),
            }
            if 'card_scans_month' in ent.limits
            else None
        ),
        # Olai Free only: the one-time free event badge scan.
        'trial_badge_scans': (
            {
                'used': count_trial_badge_scans(workspace),
                'limit': ent.limit('badge_scans_lifetime'),
            }
            if 'badge_scans_lifetime' in ent.limits
            else None
        ),
        'digital_cards': {
            'used': cards_used,
            'limit': (
                None
                if (ent.segment or '').lower() == 'individual'
                else ent.limit('digital_cards')
            ),
        },
        'ai_credits': {
            'balance': credits.get('balance'),
            'plan_balance': credits.get('plan_balance'),
            'purchased_balance': credits.get('purchased_balance'),
            'plan_period_key': credits.get('plan_period_key'),
            'lifetime_debited': credits.get('lifetime_debited'),
            'lifetime_credited': credits.get('lifetime_credited'),
            'monthly_grant': ent.limit('ai_credits_month'),
            # Olai Team+: unused plan credits carry into the next month.
            'rolls_over': plan_credits_roll_over(workspace, ent),
            # Ledger spend for this period, not (cap − remaining).
            'plan_spent': format(plan_spent, 'f'),
        },
        'plan_tier': ent.plan_tier,
        'segment': ent.segment,
        'period': 'calendar_month_utc',
    }
