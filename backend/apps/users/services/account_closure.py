"""
Olai self-serve "Delete my account": removes the user's own workspace(s) and login together.

Both deletions use the existing scheduled pipelines: access is revoked immediately and data
is purged after the grace period. Paid plans must be cancelled first — App Store / Google Play
subscriptions can't be cancelled server-side, so Stripe is held to the same rule for clarity.
"""

from __future__ import annotations

from django.db import transaction

from apps.billing.services.revenuecat_service import inferred_billing_source
from apps.users.models import AccountClosureFeedback, User
from apps.users.services.account_deletion import schedule_account_deletion
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.services.workspace_deletion import (
    ACTIVE_SUBSCRIPTION_STATUSES,
    schedule_workspace_deletion,
)

STORE_APP_STORE = 'app_store'
STORE_PLAY_STORE = 'play_store'
STORE_MOBILE = 'mobile'  # RevenueCat, store not recorded yet
STORE_STRIPE = 'stripe'

_RC_STORE_MAP = {
    'APP_STORE': STORE_APP_STORE,
    'MAC_APP_STORE': STORE_APP_STORE,
    'PLAY_STORE': STORE_PLAY_STORE,
}


def subscription_store(workspace: Workspace) -> str:
    source = inferred_billing_source(workspace)
    if source == Workspace.BILLING_SOURCE_STRIPE:
        return STORE_STRIPE
    if source == Workspace.BILLING_SOURCE_REVENUECAT:
        raw = str((workspace.metadata or {}).get('revenuecat_store') or '').upper()
        return _RC_STORE_MAP.get(raw, STORE_MOBILE)
    return ''


def active_subscription(workspace: Workspace) -> dict | None:
    """A renewing paid plan on this workspace, or None (already cancelled / free)."""
    status = (workspace.subscription_status or '').strip().lower()
    if status not in ACTIVE_SUBSCRIPTION_STATUSES:
        return None
    if not workspace.subscription_auto_renew:
        return None
    store = subscription_store(workspace)
    if not store:
        return None
    period_end = workspace.subscription_current_period_end
    return {
        'workspace_id': str(workspace.id),
        'store': store,
        'plan_tier': workspace.plan_tier or '',
        'status': status,
        'renews_at': period_end.isoformat() if period_end else None,
        'manage_url': f'/events/{workspace.id}/settings/billing' if store == STORE_STRIPE else '',
    }


def _owned_workspaces(user: User):
    return Workspace.objects.filter(owner=user, deletion_scheduled_at__isnull=True)


def _other_member_count(workspace: Workspace, user: User) -> int:
    return (
        WorkspaceMembership.objects.filter(
            workspace=workspace, is_active=True, invite_token__isnull=True
        )
        .exclude(user=user)
        .count()
    )


def build_closure_eligibility(user: User) -> dict:
    blockers: list[dict] = []
    subscription = None

    if user.deletion_scheduled_at:
        blockers.append({'type': 'already_scheduled'})

    for ws in _owned_workspaces(user):
        sub = active_subscription(ws)
        if sub and subscription is None:
            subscription = sub
            blockers.append({'type': 'active_subscription', **sub})
        others = _other_member_count(ws, user)
        if others:
            blockers.append({
                'type': 'shared_workspace',
                'workspace_id': str(ws.id),
                'workspace_name': ws.name,
                'member_count': others,
                'action_url': f'/events/{ws.id}/settings/team',
            })

    return {
        'eligible': not blockers,
        'blockers': blockers,
        'active_subscription': subscription,
    }


def close_account(user: User, *, reason: str = '', detail: str = '') -> dict:
    """Record feedback, schedule deletion of owned workspaces, then of the account."""
    eligibility = build_closure_eligibility(user)
    if not eligibility['eligible']:
        raise ValueError('blocked')

    workspaces = list(_owned_workspaces(user))
    original_email = user.email

    with transaction.atomic():
        AccountClosureFeedback.objects.create(
            user=user,
            email=original_email,
            plan_tier=workspaces[0].plan_tier if workspaces else '',
            workspace_ids=[str(ws.id) for ws in workspaces],
            reason=reason if reason in AccountClosureFeedback.Reason.values else '',
            detail=(detail or '').strip()[:2000],
        )
        for ws in workspaces:
            schedule_workspace_deletion(workspace=ws, requested_by=user)
        result = schedule_account_deletion(user, original_email=original_email)

    return {
        'scheduled_at': result['scheduled_at'],
        'grace_period_days': result['grace_period_days'],
        'workspaces_scheduled': len(workspaces),
    }
