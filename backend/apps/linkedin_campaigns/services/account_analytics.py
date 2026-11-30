
from __future__ import annotations

from typing import Any

from django.core.paginator import Paginator
from django.db.models import Case, Count, F, IntegerField, OuterRef, Q, Subquery, When

from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInEnrollmentStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInStepExecution,
    LinkedInStepExecutionStatus,
)
from apps.linkedin_campaigns.services.sender_pool import (
    ACTION_TYPE_GROUPS,
    normalize_action_type,
    raw_action_types_for,
)

ACTION_BUCKETS = ('direct_message', 'connection_request', 'inmail', 'other')

ACTION_BUCKET_LABELS = {
    'direct_message': 'Direct Message',
    'connection_request': 'Connection Request',
    'inmail': 'InMail',
    'other': 'Other',
}

TASK_STATE_BY_EXECUTION_STATUS = {
    LinkedInStepExecutionStatus.SCHEDULED: 'pending',
    LinkedInStepExecutionStatus.RUNNING: 'pending',
    LinkedInStepExecutionStatus.SUCCESS: 'sent',
    LinkedInStepExecutionStatus.FAILED: 'failed',
    LinkedInStepExecutionStatus.SKIPPED: 'skipped',
    LinkedInStepExecutionStatus.CANCELLED: 'skipped',
}

TASK_STATES = ('pending', 'sent', 'failed', 'skipped')

EXECUTION_STATUSES_BY_TASK_STATE: dict[str, list[str]] = {}
for _exec_status, _state in TASK_STATE_BY_EXECUTION_STATUS.items():
    EXECUTION_STATUSES_BY_TASK_STATE.setdefault(_state, []).append(_exec_status)


def latest_attempt_executions():
    representative = (
        LinkedInStepExecution.objects.filter(
            enrollment_id=OuterRef('enrollment_id'),
            step_id=OuterRef('step_id'),
        )
        .annotate(
            _rank=Case(
                When(status=LinkedInStepExecutionStatus.SUCCESS, then=0),
                default=1,
                output_field=IntegerField(),
            ),
        )
        .order_by('_rank', '-attempt_number', '-created_at')
        .values('id')[:1]
    )
    return LinkedInStepExecution.objects.filter(id=Subquery(representative))


def _empty_bucket_stats() -> dict[str, int]:
    return {'assigned': 0, 'sent': 0, 'pending': 0, 'failed': 0, 'skipped': 0}


def _empty_account_row(connection: LinkedInConnection | None) -> dict[str, Any]:
    return {
        'connection_id': str(connection.id) if connection else None,
        'label': (
            (connection.label or connection.linkedin_username or 'LinkedIn Account')
            if connection else 'Unassigned'
        ),
        'linkedin_username': connection.linkedin_username if connection else '',
        'linkedin_profile_url': connection.linkedin_profile_url if connection else '',
        'account_status': connection.status if connection else '',
        'is_default': bool(connection.is_default) if connection else False,
        'leads_assigned': 0,
        'leads_by_status': {},
        'tasks': {bucket: _empty_bucket_stats() for bucket in ACTION_BUCKETS},
        'totals': _empty_bucket_stats(),
    }


def _campaign_connections(sequence: LinkedInSequence) -> list[LinkedInConnection]:
    ids: list[str] = []

    def _push(value):
        if not value:
            return
        key = str(value)
        if key not in ids:
            ids.append(key)

    for entry in (sequence.sender_pool or []):
        if isinstance(entry, dict):
            _push(entry.get('connection_id'))
    _push(sequence.sender_connection_id)

    for value in LinkedInSequenceEnrollment.objects.filter(
        sequence=sequence, sender_connection__isnull=False,
    ).values_list('sender_connection_id', flat=True).distinct():
        _push(value)

    for value in LinkedInStepExecution.objects.filter(
        sequence=sequence, sender_connection__isnull=False,
    ).values_list('sender_connection_id', flat=True).distinct():
        _push(value)

    if not ids:
        return []

    by_id = {
        str(conn.id): conn
        for conn in LinkedInConnection.objects.filter(id__in=ids)
    }
    return [by_id[key] for key in ids if key in by_id]


def get_campaign_account_stats(sequence: LinkedInSequence) -> dict[str, Any]:
    connections = _campaign_connections(sequence)
    known_ids = {str(conn.id) for conn in connections}
    rows: dict[str, dict[str, Any]] = {
        str(conn.id): _empty_account_row(conn) for conn in connections
    }
    unassigned = _empty_account_row(None)

    def _row_for(connection_id) -> dict[str, Any]:
        if not connection_id:
            return unassigned
        return rows.setdefault(str(connection_id), _empty_account_row(None))

    lead_rows = (
        LinkedInSequenceEnrollment.objects.filter(sequence=sequence)
        .exclude(status=LinkedInEnrollmentStatus.REMOVED)
        .order_by()
        .values('sender_connection_id', 'status')
        .annotate(n=Count('id'))
    )
    for row in lead_rows:
        target = _row_for(row['sender_connection_id'])
        target['leads_assigned'] += row['n']
        target['leads_by_status'][row['status']] = (
            target['leads_by_status'].get(row['status'], 0) + row['n']
        )

    task_rows = (
        latest_attempt_executions().filter(sequence=sequence)
        .order_by()
        .values('sender_connection_id', 'step__action_type', 'status')
        .annotate(n=Count('id'))
    )
    for row in task_rows:
        state = TASK_STATE_BY_EXECUTION_STATUS.get(row['status'])
        if state is None:
            continue
        target = _row_for(row['sender_connection_id'])
        bucket = normalize_action_type(row['step__action_type'])
        n = row['n']
        target['tasks'][bucket]['assigned'] += n
        target['tasks'][bucket][state] += n
        target['totals']['assigned'] += n
        target['totals'][state] += n

    accounts = [rows[key] for key in (str(conn.id) for conn in connections)]
    accounts += [row for key, row in rows.items() if key not in known_ids]

    totals = _empty_bucket_stats()
    totals_by_bucket = {bucket: _empty_bucket_stats() for bucket in ACTION_BUCKETS}
    total_leads = 0
    for row in accounts + [unassigned]:
        total_leads += row['leads_assigned']
        for key in totals:
            totals[key] += row['totals'][key]
        for bucket in ACTION_BUCKETS:
            for key in totals_by_bucket[bucket]:
                totals_by_bucket[bucket][key] += row['tasks'][bucket][key]

    has_unassigned = bool(unassigned['leads_assigned'] or unassigned['totals']['assigned'])

    return {
        'sequence_id': str(sequence.id),
        'sequence_name': sequence.name,
        'action_buckets': list(ACTION_BUCKETS),
        'action_bucket_labels': ACTION_BUCKET_LABELS,
        'accounts': accounts,
        'unassigned': unassigned if has_unassigned else None,
        'totals': {
            'accounts_count': len(accounts),
            'leads_assigned': total_leads,
            'tasks': totals,
            'tasks_by_action': totals_by_bucket,
        },
    }


def _task_queryset(
    sequence: LinkedInSequence,
    *,
    connection_id: str | None = None,
    task_status: str | None = None,
    action: str | None = None,
    search: str | None = None,
):
    qs = (
        latest_attempt_executions().filter(sequence=sequence)
        .select_related('step', 'sender_connection', 'enrollment', 'enrollment__lead')
    )

    if connection_id:
        if connection_id == 'unassigned':
            qs = qs.filter(sender_connection__isnull=True)
        else:
            qs = qs.filter(sender_connection_id=connection_id)

    if task_status and task_status != 'all':
        statuses = EXECUTION_STATUSES_BY_TASK_STATE.get(task_status)
        if statuses is not None:
            qs = qs.filter(status__in=statuses)

    if action and action != 'all':
        if action == 'other':
            known = [raw for aliases in ACTION_TYPE_GROUPS.values() for raw in aliases]
            qs = qs.exclude(step__action_type__in=known)
        else:
            qs = qs.filter(step__action_type__in=raw_action_types_for(action))

    if search and search.strip():
        term = search.strip()
        qs = qs.filter(
            Q(enrollment__lead__display_name__icontains=term)
            | Q(enrollment__lead__first_name__icontains=term)
            | Q(enrollment__lead__last_name__icontains=term)
            | Q(enrollment__lead__email__icontains=term)
            | Q(enrollment__lead__company__icontains=term)
            | Q(enrollment__lead__linkedin_url__icontains=term)
            | Q(sender_connection__label__icontains=term)
            | Q(sender_connection__linkedin_username__icontains=term)
        )

    return qs.order_by(F('scheduled_at').asc(nulls_last=True), 'created_at', 'id')


def serialize_task(execution: LinkedInStepExecution, *, task_number: int | None = None) -> dict[str, Any]:
    step = execution.step
    conn = execution.sender_connection
    enrollment = execution.enrollment
    lead = getattr(enrollment, 'lead', None)
    raw_action = getattr(step, 'action_type', '') or ''
    bucket = normalize_action_type(raw_action)
    if bucket == 'other':
        action_label = step.get_action_type_display() if step else 'Action'
    else:
        action_label = ACTION_BUCKET_LABELS[bucket]

    return {
        'id': str(execution.id),
        'task_number': task_number,
        'lead_id': str(lead.id) if lead else None,
        'lead_name': (getattr(lead, 'display_name', '') if lead else '') or 'Unknown Lead',
        'lead_email': (getattr(lead, 'email', '') if lead else '') or '',
        'lead_company': (getattr(lead, 'company', '') if lead else '') or '',
        'lead_linkedin_url': (getattr(lead, 'linkedin_url', '') if lead else '') or '',
        'enrollment_id': str(enrollment.id) if enrollment else None,
        'enrollment_status': getattr(enrollment, 'status', '') or '',
        'connection_id': str(conn.id) if conn else None,
        'account_label': (
            (conn.label or conn.linkedin_username or 'LinkedIn Account') if conn else 'Unassigned'
        ),
        'account_username': conn.linkedin_username if conn else '',
        'action_type': raw_action,
        'action_bucket': bucket,
        'action_label': action_label,
        'step_id': str(step.id) if step else None,
        'step_order': getattr(step, 'step_order', None),
        'step_node_id': getattr(step, 'node_id', '') or '',
        'attempt_number': execution.attempt_number,
        'scheduled_at': execution.scheduled_at,
        'started_at': execution.started_at,
        'sent_at': (
            execution.completed_at
            if execution.status == LinkedInStepExecutionStatus.SUCCESS
            else None
        ),
        'completed_at': execution.completed_at,
        'status': TASK_STATE_BY_EXECUTION_STATUS.get(execution.status, execution.status),
        'execution_status': execution.status,
        'error_message': execution.error_message or '',
    }


def get_campaign_tasks(
    sequence: LinkedInSequence,
    *,
    page: int = 1,
    page_size: int = 25,
    connection_id: str | None = None,
    task_status: str | None = None,
    action: str | None = None,
    search: str | None = None,
) -> dict[str, Any]:
    try:
        page_size = int(page_size or 25)
    except (TypeError, ValueError):
        page_size = 25
    page_size = max(1, min(page_size, 200))

    qs = _task_queryset(
        sequence,
        connection_id=connection_id,
        task_status=task_status,
        action=action,
        search=search,
    )

    paginator = Paginator(qs, page_size)
    try:
        page_number = max(1, int(page or 1))
    except (TypeError, ValueError):
        page_number = 1
    page_number = min(page_number, paginator.num_pages)
    page_obj = paginator.page(page_number)

    offset = (page_obj.number - 1) * page_size
    results = [
        serialize_task(execution, task_number=offset + idx + 1)
        for idx, execution in enumerate(page_obj.object_list)
    ]

    status_rows = (
        _task_queryset(
            sequence,
            connection_id=connection_id,
            action=action,
            search=search,
        )
        .order_by()
        .values('status')
        .annotate(n=Count('id'))
    )
    status_counts = {state: 0 for state in TASK_STATES}
    for row in status_rows:
        state = TASK_STATE_BY_EXECUTION_STATUS.get(row['status'])
        if state:
            status_counts[state] += row['n']

    return {
        'count': paginator.count,
        'page': page_obj.number,
        'page_size': page_size,
        'total_pages': paginator.num_pages,
        'has_next': page_obj.has_next(),
        'has_previous': page_obj.has_previous(),
        'status_counts': status_counts,
        'results': results,
    }
