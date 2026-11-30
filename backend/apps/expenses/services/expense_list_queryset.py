"""Shared queryset filtering for workspace expense list and CSV export."""

from __future__ import annotations

from django.db.models import Q

from ..models import Expense
from ..api.filters import ExpenseFilter


def workspace_expenses_queryset(workspace_id):
    return Expense.objects.filter(workspace_id=workspace_id).select_related(
        'category',
        'event',
        'created_by',
        'approved_by',
    )


def resolve_expenses_export_queryset(base_queryset, request):
    """Apply list filters, search, ordering, or explicit ID selection."""
    expense_ids = None
    if request.method == 'POST':
        raw = request.data.get('expense_ids')
        if isinstance(raw, list) and raw:
            expense_ids = raw
    else:
        ids_param = request.query_params.get('ids')
        if ids_param:
            expense_ids = [x.strip() for x in ids_param.split(',') if x.strip()]

    if expense_ids:
        return base_queryset.filter(id__in=expense_ids).order_by('-created_at')

    queryset = base_queryset
    filterset = ExpenseFilter(request.query_params, queryset=queryset)
    queryset = filterset.qs

    search = (request.query_params.get('search') or '').strip()
    if search:
        queryset = queryset.filter(
            Q(name__icontains=search) | Q(description__icontains=search)
        )

    from apps.common.condition_filters import apply_expense_condition_filters

    queryset = apply_expense_condition_filters(queryset, request)

    ordering = request.query_params.get('ordering')
    if ordering:
        queryset = queryset.order_by(*[o.strip() for o in ordering.split(',') if o.strip()])
    else:
        queryset = queryset.order_by('-created_at')

    return queryset
