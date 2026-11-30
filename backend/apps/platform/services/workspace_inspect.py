from __future__ import annotations

import uuid

from django.db.models import Count, Q
from django.shortcuts import get_object_or_404

from apps.billing.services.credits.queries import get_workspace_credit_balance
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership

_ACTIVE_SUBSCRIPTION_STATUSES = {
    'active',
    'trialing',
    'past_due',
    'paused',
    'in_trial',
    'non_renewing',
    'future',
}


def _iso(value):
    return value.isoformat() if value else None


def _owner_fields(workspace: Workspace) -> dict:
    owner = workspace.owner
    return {
        'owner_id': str(owner.id) if owner else None,
        'owner_email': owner.email if owner else None,
        'owner_name': (owner.name or owner.email) if owner else None,
    }


def serialize_workspace_list_item(
    workspace: Workspace,
    membership: WorkspaceMembership | None = None,
) -> dict:
    credits = get_workspace_credit_balance(workspace.id)
    data = {
        'id': str(workspace.id),
        'name': workspace.name,
        'slug': workspace.slug or '',
        'domain': workspace.domain or '',
        'created_at': _iso(workspace.created_at),
        'subscription_status': workspace.subscription_status or '',
        'billing_price_id': workspace.billing_price_id or '',
        'member_count': getattr(workspace, 'member_count', None),
        'credits': credits,
        **_owner_fields(workspace),
    }
    if membership is not None:
        data['matched_membership'] = serialize_membership(membership)
    return data


def _owner_as_membership(workspace: Workspace) -> dict:
    owner = workspace.owner
    return {
        'id': None,
        'user_id': str(owner.id) if owner else None,
        'email': owner.email if owner else '',
        'name': (owner.name or owner.email) if owner else '',
        'role': 'owner',
        'is_active': True,
        'is_pending': False,
        'joined_at': None,
        'created_at': None,
    }


def _workspace_base_qs():
    return Workspace.objects.select_related('owner').annotate(
        member_count=Count('memberships', distinct=True),
    )


def _memberships_for_user(user: User):
    return (
        WorkspaceMembership.objects.filter(
            Q(user=user) | Q(invited_email__iexact=user.email)
        )
        .select_related('workspace', 'workspace__owner', 'user')
        .order_by('-is_active', 'role', '-created_at')
    )


def _workspaces_for_user(user: User) -> list[dict]:
    seen = set()
    items = []
    for membership in _memberships_for_user(user):
        workspace_id = str(membership.workspace_id)
        if workspace_id in seen:
            continue
        seen.add(workspace_id)
        items.append(serialize_workspace_list_item(membership.workspace, membership))
    for workspace in _workspace_base_qs().filter(owner=user):
        workspace_id = str(workspace.id)
        if workspace_id in seen:
            continue
        seen.add(workspace_id)
        item = serialize_workspace_list_item(workspace)
        item['matched_membership'] = _owner_as_membership(workspace)
        items.append(item)
    return items


def _pending_invite_workspaces(email: str) -> list[dict]:
    items = []
    seen = set()
    memberships = (
        WorkspaceMembership.objects.filter(invited_email__iexact=email, user__isnull=True)
        .select_related('workspace', 'workspace__owner', 'user')
        .order_by('-created_at')
    )
    for membership in memberships:
        workspace_id = str(membership.workspace_id)
        if workspace_id in seen:
            continue
        seen.add(workspace_id)
        items.append(serialize_workspace_list_item(membership.workspace, membership))
    return items


def _matching_users(query: str, *, limit: int = 10):
    if '@' in query:
        exact = User.objects.filter(email__iexact=query).first()
        if exact:
            return [exact]
        return list(User.objects.filter(email__icontains=query).order_by('email')[:limit])
    return list(
        User.objects.filter(Q(email__icontains=query) | Q(name__icontains=query)).order_by(
            'email'
        )[:limit]
    )


def search_workspaces(q: str = '', *, limit: int = 20) -> dict:
    limit = max(1, min(50, int(limit)))
    query = (q or '').strip()
    qs = _workspace_base_qs()

    if not query:
        results = [serialize_workspace_list_item(row) for row in qs.order_by('-created_at')[:limit]]
        return {'results': results, 'count': len(results), 'users': []}

    try:
        workspace_id = uuid.UUID(query)
    except ValueError:
        workspace_id = None
    if workspace_id:
        matched = list(qs.filter(id=workspace_id)[:limit])
        results = [serialize_workspace_list_item(row) for row in matched]
        return {'results': results, 'count': len(results), 'users': []}

    users_payload = []
    listed_ids = set()
    results = []

    for user in _matching_users(query):
        workspaces = _workspaces_for_user(user)
        users_payload.append(
            {
                'id': str(user.id),
                'email': user.email,
                'name': user.name or user.email,
                'workspace_count': len(workspaces),
                'workspaces': workspaces,
            }
        )
        for item in workspaces:
            if item['id'] in listed_ids:
                continue
            listed_ids.add(item['id'])
            results.append(item)

    if '@' in query and not users_payload:
        pending = _pending_invite_workspaces(query)
        if pending:
            users_payload.append(
                {
                    'id': None,
                    'email': query,
                    'name': query.split('@')[0],
                    'workspace_count': len(pending),
                    'workspaces': pending,
                }
            )
            for item in pending:
                if item['id'] in listed_ids:
                    continue
                listed_ids.add(item['id'])
                results.append(item)

    remaining = max(0, limit - len(results))
    if remaining:
        extra = (
            qs.filter(
                Q(name__icontains=query)
                | Q(slug__icontains=query)
                | Q(domain__icontains=query)
            )
            .exclude(id__in=listed_ids)
            .distinct()
            .order_by('-created_at')[:remaining]
        )
        for row in extra:
            results.append(serialize_workspace_list_item(row))

    return {
        'results': results[:limit],
        'count': len(results[:limit]),
        'users': users_payload,
    }


def serialize_membership(membership: WorkspaceMembership) -> dict:
    user = membership.user
    return {
        'id': str(membership.id),
        'user_id': str(user.id) if user else None,
        'email': membership.display_email or '',
        'name': membership.display_name or '',
        'role': membership.role,
        'is_active': bool(membership.is_active),
        'is_pending': bool(membership.is_pending),
        'joined_at': _iso(membership.joined_at),
        'created_at': _iso(membership.created_at),
    }


def serialize_plan(workspace: Workspace) -> dict:
    status_val = (workspace.subscription_status or '').strip()
    return {
        'subscription_status': status_val,
        'billing_price_id': workspace.billing_price_id or '',
        'billing_currency': workspace.billing_currency or '',
        'stripe_customer_id': workspace.stripe_customer_id or '',
        'stripe_subscription_id': workspace.stripe_subscription_id or '',
        'subscription_trial_end': _iso(workspace.subscription_trial_end),
        'subscription_current_period_end': _iso(
            workspace.subscription_current_period_end
        ),
        'has_active_subscription': status_val in _ACTIVE_SUBSCRIPTION_STATUSES,
    }


def get_workspace_inspect(workspace_id) -> dict:
    workspace = get_object_or_404(
        Workspace.objects.select_related('owner'),
        id=workspace_id,
    )
    members = (
        WorkspaceMembership.objects.filter(workspace=workspace)
        .select_related('user')
        .order_by('-is_active', 'role', 'created_at')
    )
    return {
        'workspace': {
            'id': str(workspace.id),
            'name': workspace.name,
            'slug': workspace.slug or '',
            'domain': workspace.domain or '',
            'currency': workspace.currency or '',
            'created_at': _iso(workspace.created_at),
            'updated_at': _iso(workspace.updated_at),
            **_owner_fields(workspace),
        },
        'plan': serialize_plan(workspace),
        'members': [serialize_membership(row) for row in members],
        'credits': get_workspace_credit_balance(workspace.id),
    }
