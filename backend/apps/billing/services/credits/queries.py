from __future__ import annotations

from decimal import Decimal

from django.db.models import Count, Q, Sum

from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance


def _dec(value) -> str:
    return format(Decimal(value or 0), 'f')


def get_workspace_credit_balance(workspace_id) -> dict:
    row = WorkspaceCreditBalance.objects.filter(workspace_id=workspace_id).first()
    if not row:
        return {
            'balance': '0.0000',
            'plan_balance': '0.0000',
            'purchased_balance': '0.0000',
            'plan_period_key': '',
            'lifetime_debited': '0.0000',
            'lifetime_credited': '0.0000',
        }
    return {
        'balance': _dec(row.balance),
        'plan_balance': _dec(getattr(row, 'plan_balance', 0)),
        'purchased_balance': _dec(getattr(row, 'purchased_balance', 0)),
        'plan_period_key': getattr(row, 'plan_period_key', '') or '',
        'lifetime_debited': _dec(row.lifetime_debited),
        'lifetime_credited': _dec(row.lifetime_credited),
    }


def serialize_ledger_entry(entry: CreditLedgerEntry) -> dict:
    user = getattr(entry, 'user', None)
    return {
        'id': str(entry.id),
        'direction': entry.direction,
        'source': entry.source,
        'feature': entry.feature,
        'raw_unit': entry.raw_unit,
        'raw_quantity': _dec(entry.raw_quantity),
        'multiplier': _dec(entry.multiplier),
        'credits': _dec(entry.credits),
        'reference_type': entry.reference_type,
        'reference_id': entry.reference_id,
        'metadata': entry.metadata or {},
        'user_id': str(entry.user_id) if entry.user_id else None,
        'user_email': getattr(user, 'email', None) if user else None,
        'created_at': entry.created_at.isoformat() if entry.created_at else None,
    }


def list_workspace_credit_ledger(
    workspace_id,
    *,
    source: str = '',
    feature: str = '',
    limit: int = 50,
    offset: int = 0,
) -> dict:
    limit = max(1, min(100, int(limit)))
    offset = max(0, int(offset))
    qs = CreditLedgerEntry.objects.filter(workspace_id=workspace_id).select_related(
        'user'
    )
    if source:
        qs = qs.filter(source=source)
    if feature:
        qs = qs.filter(feature=feature)
    qs = qs.order_by('-created_at')
    total = qs.count()
    rows = qs[offset : offset + limit]
    return {
        'total': total,
        'limit': limit,
        'offset': offset,
        'results': [serialize_ledger_entry(row) for row in rows],
    }


def get_platform_credit_summary(*, top_limit: int = 10) -> dict:
    top_limit = max(1, min(50, int(top_limit)))
    totals = WorkspaceCreditBalance.objects.aggregate(
        balance=Sum('balance'),
        lifetime_debited=Sum('lifetime_debited'),
        lifetime_credited=Sum('lifetime_credited'),
        workspaces_with_balance=Count('workspace_id'),
    )
    workspaces_with_usage = WorkspaceCreditBalance.objects.filter(
        Q(lifetime_debited__gt=0) | Q(lifetime_credited__gt=0)
    ).count()
    by_source = [
        {
            'source': row['source'],
            'credits': _dec(row['credits']),
            'entries': row['entries'],
        }
        for row in (
            CreditLedgerEntry.objects.filter(direction=CreditLedgerEntry.Direction.DEBIT)
            .values('source')
            .annotate(credits=Sum('credits'), entries=Count('id'))
            .order_by('-credits')
        )
    ]
    top_workspaces = [
        {
            'id': str(row.workspace_id),
            'name': row.workspace.name if row.workspace_id else '',
            'subscription_status': (row.workspace.subscription_status or '')
            if row.workspace_id
            else '',
            'balance': _dec(row.balance),
            'lifetime_debited': _dec(row.lifetime_debited),
            'lifetime_credited': _dec(row.lifetime_credited),
        }
        for row in (
            WorkspaceCreditBalance.objects.select_related('workspace')
            .filter(Q(lifetime_debited__gt=0) | Q(lifetime_credited__gt=0))
            .order_by('-lifetime_debited')[:top_limit]
        )
    ]
    return {
        'balance': _dec(totals['balance']),
        'lifetime_debited': _dec(totals['lifetime_debited']),
        'lifetime_credited': _dec(totals['lifetime_credited']),
        'workspaces_with_balance': totals['workspaces_with_balance'] or 0,
        'workspaces_with_usage': workspaces_with_usage,
        'by_source': by_source,
        'top_workspaces': top_workspaces,
    }
