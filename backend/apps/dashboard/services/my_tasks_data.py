"""
"My tasks" dashboard data — the open lead tasks the requesting user is
responsible for in a workspace.

Kept deliberately separate from ``dashboard_data.py`` (which powers the
workspace-wide KPI/chart endpoints) so the personal feed can evolve without
touching the shared dashboard payloads.

Scoping rules
-------------
A lead task (``Task.module_type == 'lead'``) on a lead in this workspace is
shown to every user who is any of:

* the lead's assignee   (``Lead.assigned_to``)
* the task's assignee   (``Task.assignee``)
* the lead's capturer   (``Lead.captured_by``) — except on CRM-imported leads
  that have since been assigned (see below)

So a task on a lead captured by user1, assigned to user2, with the task
assigned to user3 appears for all three; an unassigned task on an unassigned
lead appears only for whoever captured the lead.

CRM imports record whoever ran the import (or owns the connection) as
``captured_by``, so that user is not really the lead's owner. On
CRM-imported leads the capturer therefore only sees the tasks while the lead
is unassigned; once the lead is assigned, the lead assignee and task
assignees take over.

"CRM-imported" is judged by ``Lead.source`` alone (``capture_leads_q``), not
the ``raw_payload`` sync flags: a lead captured at an event and pushed to the
CRM gets those flags when a later sync matches it by ``matched_crm_id``, but
its ``source`` stays the capture source, so its capturer keeps the tasks.

The lead restriction is enforced in SQL as a subquery, and tasks are also
re-filtered on ``workspace_id`` as a defence-in-depth check. Completed tasks
(``status == 'DONE'``) are always excluded.

Buckets (evaluated against "today" in the active timezone)
----------------------------------------------------------
current   due_date falls on today
upcoming  due_date falls after today
pending   no due_date set, or due_date already passed (``is_overdue`` marks
          the latter so the UI can highlight it)
overdue   the subset of ``pending`` whose due_date already passed
all       every open task, regardless of due date

Filters
-------
``priority``, ``status``, ``event_id`` (the lead's event) and ``q`` (task title
or lead name/company/email) narrow both the rows and the bucket counts, so the
summary always describes the filtered set.

Pagination
----------
One bucket per request, paginated in the database with LIMIT/OFFSET. Only the
requested page of rows is loaded; bucket counts come from a single aggregate
query so the tab badges stay accurate without fetching every row.
"""

from __future__ import annotations

import uuid
from datetime import datetime, time, timedelta

from django.db.models import Case, Count, F, IntegerField, Q, When
from django.db.models.functions import Lower
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.leads.services.lead_list_queryset import capture_leads_q
from apps.tasks.models import Task

BUCKET_CURRENT = "current"
BUCKET_UPCOMING = "upcoming"
BUCKET_PENDING = "pending"
BUCKET_OVERDUE = "overdue"
BUCKET_ALL = "all"

BUCKETS = (BUCKET_CURRENT, BUCKET_UPCOMING, BUCKET_PENDING)
SELECTABLE_BUCKETS = BUCKETS + (BUCKET_OVERDUE, BUCKET_ALL)
DEFAULT_BUCKET = BUCKET_CURRENT

COMPLETED_TASK_STATUSES = ("DONE",)
FILTERABLE_PRIORITIES = ("LOW", "MEDIUM", "HIGH", "CRITICAL")
FILTERABLE_STATUSES = ("OPEN", "IN_PROGRESS")
MAX_SEARCH_LENGTH = 100

DEFAULT_PAGE_SIZE = 5
MAX_PAGE_SIZE = 100


def parse_page(raw, default: int = 1) -> int:
    """Clamp a client-supplied ``page`` to >= 1."""
    try:
        return max(1, int(raw))
    except (TypeError, ValueError):
        return default


def parse_page_size(raw, default: int = DEFAULT_PAGE_SIZE) -> int:
    """Clamp a client-supplied ``page_size`` into [1, MAX_PAGE_SIZE]."""
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return default
    return max(1, min(value, MAX_PAGE_SIZE))


def parse_bucket(raw, default: str = DEFAULT_BUCKET) -> str:
    """Return a valid bucket name, falling back to the default."""
    if not raw:
        return default
    value = str(raw).strip().lower()
    return value if value in SELECTABLE_BUCKETS else default


def _parse_choices(raw, allowed) -> list[str]:
    """Comma-separated choice list, upper-cased; unknown values are dropped."""
    if not raw:
        return []
    values = {part.strip().upper() for part in str(raw).split(",")}
    return [value for value in allowed if value in values]


def parse_task_filters(*, priority=None, status=None, event_id=None, q=None) -> dict:
    """Normalise the optional filter params; invalid values mean "no filter"."""
    parsed_event_id = None
    if event_id and str(event_id).strip().lower() != "all":
        try:
            parsed_event_id = str(uuid.UUID(str(event_id).strip()))
        except ValueError:
            parsed_event_id = None
    return {
        "priority": _parse_choices(priority, FILTERABLE_PRIORITIES),
        "status": _parse_choices(status, FILTERABLE_STATUSES),
        "event_id": parsed_event_id,
        "q": (q or "").strip()[:MAX_SEARCH_LENGTH],
    }


def _today_window():
    """Tz-aware [start of today, start of tomorrow) in the active timezone."""
    tz = timezone.get_current_timezone()
    today = timezone.localdate()
    start = datetime.combine(today, time.min).replace(tzinfo=tz)
    return start, start + timedelta(days=1)


def bucket_filters(today_start, today_end) -> dict[str, Q]:
    """SQL predicates for each bucket, plus the overdue subset of ``pending``."""
    return {
        BUCKET_CURRENT: Q(due_date__gte=today_start, due_date__lt=today_end),
        BUCKET_UPCOMING: Q(due_date__gte=today_end),
        BUCKET_PENDING: Q(due_date__isnull=True) | Q(due_date__lt=today_start),
        BUCKET_OVERDUE: Q(due_date__lt=today_start),
        BUCKET_ALL: Q(),
    }


def bucket_for_due_date(due_date, today_start, today_end) -> str:
    """The display bucket of a single task (overdue rows report ``pending``)."""
    if due_date is None or due_date < today_start:
        return BUCKET_PENDING
    if due_date < today_end:
        return BUCKET_CURRENT
    return BUCKET_UPCOMING


def workspace_leads_queryset(workspace_id):
    """Every lead in this workspace."""
    return Lead.objects.filter(workspace_id=workspace_id)


def owned_leads_queryset(workspace_id, user):
    """
    Leads in this workspace this user is assigned to, or captured — where a
    CRM-imported lead only counts as captured while it is still unassigned.
    """
    return workspace_leads_queryset(workspace_id).filter(
        Q(assigned_to=user)
        | Q(captured_by=user, assigned_to__isnull=True)
        | (Q(captured_by=user) & capture_leads_q())
    )


def open_lead_tasks_queryset(workspace_id, user):
    """
    Non-completed lead tasks visible to this user: tasks on leads they
    captured or are assigned to, plus tasks assigned to them directly.

    ``module_id__in`` takes a queryset so the restriction becomes a SQL
    subquery — a task can never escape the scope in Python, and a task
    assigned to the user still has to sit on a lead in this workspace.
    """
    workspace_lead_ids = workspace_leads_queryset(workspace_id).values_list(
        "id", flat=True
    )
    owned_lead_ids = owned_leads_queryset(workspace_id, user).values_list(
        "id", flat=True
    )
    return (
        Task.objects.filter(
            workspace_id=workspace_id,
            module_type="lead",
            module_id__in=workspace_lead_ids,
        )
        .filter(Q(module_id__in=owned_lead_ids) | Q(assignee=user))
        .exclude(status__in=COMPLETED_TASK_STATUSES)
    )


def apply_task_filters(queryset, workspace_id, filters: dict):
    """
    Narrow the open-task queryset by the parsed ``filters``.

    The lead lookups here span the whole workspace on purpose: ``queryset`` is
    already scoped to this user, so they can only narrow it, never widen it.
    """
    if filters.get("priority"):
        queryset = queryset.filter(priority__in=filters["priority"])
    if filters.get("status"):
        queryset = queryset.filter(status__in=filters["status"])

    if filters.get("event_id"):
        event_lead_ids = workspace_leads_queryset(workspace_id).filter(
            event_id=filters["event_id"]
        ).values_list("id", flat=True)
        queryset = queryset.filter(module_id__in=event_lead_ids)

    term = filters.get("q")
    if term:
        matching_lead_ids = workspace_leads_queryset(workspace_id).filter(
            Q(display_name__icontains=term)
            | Q(first_name__icontains=term)
            | Q(last_name__icontains=term)
            | Q(company__icontains=term)
            | Q(email__icontains=term)
        ).values_list("id", flat=True)
        queryset = queryset.filter(
            Q(title__icontains=term) | Q(module_id__in=matching_lead_ids)
        )
    return queryset


def _ordered(queryset):
    """
    Total ordering so LIMIT/OFFSET paging is stable across requests.

    Due date ascending with undated rows last (in ``pending`` this puts overdue
    work above unscheduled work), then urgency, then title, then id as the
    final tiebreaker.
    """
    priority_rank = Case(
        When(priority="CRITICAL", then=0),
        When(priority="HIGH", then=1),
        When(priority="MEDIUM", then=2),
        When(priority="LOW", then=3),
        default=99,
        output_field=IntegerField(),
    )
    return queryset.annotate(_priority_rank=priority_rank).order_by(
        F("due_date").asc(nulls_last=True),
        "_priority_rank",
        Lower("title"),
        "id",
    )


def _lead_display_name(lead: Lead) -> str:
    name = (lead.display_name or "").strip()
    if name:
        return name
    name = " ".join(part for part in (lead.first_name, lead.last_name) if part).strip()
    if name:
        return name
    return (lead.email or "").strip() or "Unnamed lead"


def build_my_tasks_payload(
    workspace_id,
    user,
    *,
    bucket=DEFAULT_BUCKET,
    page=1,
    page_size=DEFAULT_PAGE_SIZE,
    filters=None,
):
    """
    Build one page of the personal task feed.

    Returns the requested bucket's ``results`` plus pagination metadata and a
    ``summary`` carrying counts for every bucket (after ``filters``), so the UI
    can render tab badges without extra requests.
    """
    from apps.dashboard.api.my_tasks.serializers import AssignedLeadTaskSerializer

    bucket = parse_bucket(bucket)
    page = parse_page(page)
    page_size = parse_page_size(page_size)

    today_start, today_end = _today_window()
    bucket_q = bucket_filters(today_start, today_end)

    task_filters = parse_task_filters(**(filters or {}))
    base_qs = apply_task_filters(
        open_lead_tasks_queryset(workspace_id, user),
        workspace_id,
        task_filters,
    )

    # One aggregate for every tab badge — no rows loaded.
    counts = base_qs.aggregate(
        current=Count("id", filter=bucket_q[BUCKET_CURRENT]),
        upcoming=Count("id", filter=bucket_q[BUCKET_UPCOMING]),
        pending=Count("id", filter=bucket_q[BUCKET_PENDING]),
        overdue=Count("id", filter=bucket_q[BUCKET_OVERDUE]),
    )
    counts[BUCKET_ALL] = (
        (counts[BUCKET_CURRENT] or 0)
        + (counts[BUCKET_UPCOMING] or 0)
        + (counts[BUCKET_PENDING] or 0)
    )

    count = counts[bucket] or 0
    total_pages = max(1, -(-count // page_size))  # ceil
    page = min(page, total_pages)
    offset = (page - 1) * page_size

    tasks = list(
        _ordered(base_qs.filter(bucket_q[bucket]))
        .select_related("assignee")[offset : offset + page_size]
    )

    # Only the leads referenced by this page.
    leads_by_id = {
        str(lead.id): lead
        for lead in Lead.objects.filter(
            id__in=[task.module_id for task in tasks]
        ).select_related("event")
    }

    task_meta = {}
    for task in tasks:
        lead = leads_by_id.get(str(task.module_id))
        task_meta[str(task.id)] = {
            "bucket": bucket_for_due_date(task.due_date, today_start, today_end),
            "is_overdue": bool(task.due_date and task.due_date < today_start),
            "lead": lead,
            "lead_name": _lead_display_name(lead) if lead else "",
        }

    results = AssignedLeadTaskSerializer(
        tasks, many=True, context={"task_meta": task_meta}
    ).data

    return {
        "bucket": bucket,
        "count": count,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "has_next": page < total_pages,
        "has_previous": page > 1,
        "results": results,
        "summary": {
            "leads_count": owned_leads_queryset(workspace_id, user).count(),
            "leads_with_open_tasks": base_qs.values("module_id").distinct().count(),
            "tasks_count": counts[BUCKET_ALL],
            "current_count": counts["current"] or 0,
            "upcoming_count": counts["upcoming"] or 0,
            "pending_count": counts["pending"] or 0,
            "overdue_count": counts["overdue"] or 0,
        },
        "filters": task_filters,
        "scope": {
            "workspace_id": str(workspace_id),
            "user_id": str(user.id),
            "today": str(timezone.localdate()),
        },
    }
