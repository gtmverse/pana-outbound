"""Generate CSV export for workspace expenses."""

from __future__ import annotations

import csv

from common.csv_safety import SafeCsvWriter
import io
from datetime import date, datetime

from django.http import HttpResponse
from django.utils import timezone

EXPORT_MAX_ROWS = 10_000

EXPORT_COLUMNS = [
    ('name', 'Name'),
    ('description', 'Description'),
    ('category_name', 'Category'),
    ('event_title', 'Event'),
    ('status', 'Status'),
    ('amount', 'Amount'),
    ('currency', 'Currency'),
    ('spent_from', 'Period From'),
    ('spent_to', 'Period To'),
    ('created_by_name', 'Created By'),
    ('approved_by_name', 'Approved By'),
    ('created_at', 'Created At'),
]


def _format_cell(value) -> str:
    if value is None:
        return ''
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            value = timezone.localtime(value)
        return value.strftime('%Y-%m-%d %H:%M')
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def build_expenses_csv_response(queryset) -> HttpResponse:
    rows = list(queryset[: EXPORT_MAX_ROWS + 1])
    if len(rows) > EXPORT_MAX_ROWS:
        raise ValueError(f'Export limited to {EXPORT_MAX_ROWS} rows. Narrow your filters.')

    buffer = io.StringIO()
    # Wrapped so a value beginning with = + - @ is written as text.
    # Those come from public form submissions and would otherwise run
    # as a formula when somebody opens the file (CSV injection).
    writer = SafeCsvWriter(csv.writer(buffer))
    writer.writerow([label for _, label in EXPORT_COLUMNS])

    for expense in rows:
        row = []
        for field, _label in EXPORT_COLUMNS:
            if field == 'category_name':
                row.append(_format_cell(getattr(expense.category, 'name', None) if expense.category_id else ''))
            elif field == 'event_title':
                row.append(_format_cell(getattr(expense.event, 'name', None) if expense.event_id else ''))
            elif field == 'created_by_name':
                row.append(_format_cell(getattr(expense.created_by, 'name', None) if expense.created_by_id else ''))
            elif field == 'approved_by_name':
                row.append(_format_cell(getattr(expense.approved_by, 'name', None) if expense.approved_by_id else ''))
            else:
                row.append(_format_cell(getattr(expense, field, None)))
        writer.writerow(row)

    response = HttpResponse(buffer.getvalue(), content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = (
        f'attachment; filename="expenses-{timezone.localdate().isoformat()}.csv"'
    )
    return response
