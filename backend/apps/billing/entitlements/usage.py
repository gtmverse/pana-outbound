"""Workspace usage counters for plan quotas."""

from __future__ import annotations

from datetime import timezone as dt_timezone
from django.utils import timezone

from apps.billing.entitlements.resolver import get_workspace_entitlements
from apps.billing.services.credits.queries import get_workspace_credit_balance


def calendar_month_start_utc():
    """Start of the current UTC calendar month (aware)."""
    now = timezone.now()
    if timezone.is_naive(now):
        now = timezone.make_aware(now, dt_timezone.utc)
    now = now.astimezone(dt_timezone.utc)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _non_billable_user_ids(workspace) -> list:
    """
    Platform staff parked in a workspace they provisioned are not customer seats.

    They stay members after handover, so counting them would push single-seat
    plans over their limit before the customer is even invited.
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


def effective_contacts_limit(ent) -> int | None:
    """Contacts cap for a workspace: the plan's catalog limit (None = unlimited)."""
    return ent.limit('contacts') if ent is not None else None


def count_contacts(workspace) -> int:
    """Workspace leads count toward the contacts quota."""
    from apps.leads.models import Lead

    return Lead.objects.filter(workspace_id=workspace.pk).count()


def count_emails_month(workspace) -> int:
    """Successful campaign/sequence (etc.) sends in the current UTC month."""
    from apps.email_campaigns.models.send_log import EmailSendLog, SendLogStatus

    start = calendar_month_start_utc()
    return EmailSendLog.objects.filter(
        workspace_id=workspace.pk,
        status=SendLogStatus.SENT,
        sent_at__gte=start,
    ).count()


def usage_snapshot(workspace) -> dict:
    """Current usage vs entitlements limits for billing/UI."""
    ent = get_workspace_entitlements(workspace)
    seats_used = count_seats(workspace)
    pending_invites = count_pending_invites(workspace)
    contacts_used = count_contacts(workspace)
    emails_used = count_emails_month(workspace)
    credits = get_workspace_credit_balance(workspace.id)
    from apps.billing.services.credits.grants import (
        period_key_for_workspace,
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
        'ai_credits': {
            'balance': credits.get('balance'),
            'plan_balance': credits.get('plan_balance'),
            'purchased_balance': credits.get('purchased_balance'),
            'plan_period_key': credits.get('plan_period_key'),
            'lifetime_debited': credits.get('lifetime_debited'),
            'lifetime_credited': credits.get('lifetime_credited'),
            'monthly_grant': ent.limit('ai_credits_month'),
            # Ledger spend for this period, not (cap − remaining).
            'plan_spent': format(plan_spent, 'f'),
        },
        'plan_tier': ent.plan_tier,
        'segment': ent.segment,
        'period': 'calendar_month_utc',
    }
