from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.leads.models import Lead
from apps.users.models import IndividualFollowUp
from apps.workspaces.models import WorkspaceMembership

STATUSES = {choice[0] for choice in IndividualFollowUp.STATUS_CHOICES}
CLOSED = {IndividualFollowUp.STATUS_COMPLETED, IndividualFollowUp.STATUS_CANCELLED}
BUCKETS = {"all", "due_now", "this_week", "upcoming", "completed"}


def _member_workspace(request, workspace_id):
    membership = (
        WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        )
        .select_related("workspace")
        .first()
    )
    return membership.workspace if membership else None


def _owned(request, workspace):
    return IndividualFollowUp.objects.filter(workspace=workspace, owner=request.user).select_related(
        "contact", "owner"
    )


def _zone(name):
    try:
        return ZoneInfo(str(name or "UTC"))
    except Exception:
        return ZoneInfo("UTC")


def _text(value, limit):
    return str(value or "").strip()[:limit]


def _parse_when(value):
    if not value:
        return None
    parsed = parse_datetime(str(value).replace("Z", "+00:00"))
    if parsed is None:
        raw = str(value).strip()
        if len(raw) == 10:
            try:
                parsed = datetime.fromisoformat(raw)
            except ValueError:
                return None
        else:
            return None
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, timezone.utc)
    return parsed


def _local_date(moment, zone):
    if timezone.is_naive(moment):
        moment = timezone.make_aware(moment, timezone.utc)
    return moment.astimezone(zone).date()


def _week_bounds(today):
    start = today - timedelta(days=today.weekday())
    return start, start + timedelta(days=6)


def _tag_labels(raw):
    if not isinstance(raw, list):
        return []
    labels = []
    for item in raw:
        if isinstance(item, str) and item.strip():
            labels.append(item.strip())
        elif isinstance(item, dict):
            label = str(item.get("title") or item.get("name") or item.get("label") or "").strip()
            if label:
                labels.append(label)
    return labels


def _contact_name(lead):
    name = (lead.display_name or "").strip()
    if name:
        return name
    combined = " ".join(part for part in [lead.first_name, lead.last_name] if part).strip()
    return combined or lead.email or "Untitled contact"


def _serialize(row):
    lead = row.contact
    return {
        "id": str(row.id),
        "contact_id": str(lead.id),
        "contact_name": _contact_name(lead),
        "job_title": lead.job_title or "",
        "company": lead.company or "",
        "event_name": lead.event_name or "",
        "email": lead.email or "",
        "tags": _tag_labels(lead.tags),
        "next_follow_up_at": row.next_follow_up_at.isoformat(),
        "status": row.status,
        "notes": row.notes,
        "next_action": lead.next_action or "",
        "detailed_next_action": lead.detailed_next_action or "",
        "follow_up_reminder": lead.follow_up_reminder or "",
        "preferred_contact_method": lead.preferred_contact_method or "",
        "completed_at": row.completed_at.isoformat() if row.completed_at else None,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(),
    }


def _bucket_of(row, today, week_start, week_end, zone):
    if row.status == IndividualFollowUp.STATUS_COMPLETED:
        return "completed"
    if row.status in CLOSED:
        return "closed"
    day = _local_date(row.next_follow_up_at, zone)
    if day <= today:
        return "due_now"
    if week_start <= day <= week_end:
        return "this_week"
    if day > week_end:
        return "upcoming"
    return "all"


def _matches_bucket(row, bucket, today, week_start, week_end, zone):
    if bucket == "all":
        return True
    if bucket == "completed":
        return row.status == IndividualFollowUp.STATUS_COMPLETED
    if row.status in CLOSED:
        return False
    day = _local_date(row.next_follow_up_at, zone)
    if bucket == "due_now":
        return day <= today
    if bucket == "this_week":
        return week_start <= day <= week_end
    if bucket == "upcoming":
        return day > week_end
    return False


def _apply_filters(rows, params, zone):
    search = _text(params.get("q") or params.get("search"), 120).lower()
    status = _text(params.get("status"), 20)
    event = _text(params.get("event"), 150)
    tag = _text(params.get("tag"), 80).lower()
    bucket = _text(params.get("bucket"), 20) or "all"
    if bucket not in BUCKETS:
        bucket = "all"
    today = timezone.now().astimezone(zone).date()
    week_start, week_end = _week_bounds(today)
    matched = []
    for row in rows:
        lead = row.contact
        if status and status != "all" and row.status != status:
            continue
        if event and event != "all" and (lead.event_name or "") != event:
            continue
        if tag and tag != "all":
            labels = [label.lower() for label in _tag_labels(lead.tags)]
            if tag not in labels:
                continue
        if search:
            haystack = " ".join(
                [
                    _contact_name(lead),
                    lead.company or "",
                    lead.event_name or "",
                    lead.email or "",
                    lead.job_title or "",
                ]
            ).lower()
            if search not in haystack:
                continue
        if not _matches_bucket(row, bucket, today, week_start, week_end, zone):
            continue
        matched.append(row)
    return matched


def _summary_payload(rows, zone, month_value):
    now = timezone.now().astimezone(zone)
    today = now.date()
    week_start, week_end = _week_bounds(today)
    window_start = today - timedelta(days=30)
    counts = {
        "all": 0,
        "due_now": 0,
        "this_week": 0,
        "upcoming": 0,
        "completed": 0,
        "meetings_booked": 0,
    }
    events = set()
    tags = set()
    calendar = {}
    window_total = 0
    window_completed = 0
    window_meetings = 0
    window_opportunities = 0

    month_start = None
    month_end = None
    raw_month = _text(month_value, 7)
    if len(raw_month) == 7 and raw_month[4] == "-":
        try:
            year = int(raw_month[:4])
            month = int(raw_month[5:7])
            month_start = datetime(year, month, 1).date()
            if month == 12:
                month_end = datetime(year + 1, 1, 1).date() - timedelta(days=1)
            else:
                month_end = datetime(year, month + 1, 1).date() - timedelta(days=1)
        except ValueError:
            month_start = None
    if month_start is None:
        month_start = today.replace(day=1)
        if today.month == 12:
            month_end = datetime(today.year + 1, 1, 1).date() - timedelta(days=1)
        else:
            month_end = datetime(today.year, today.month + 1, 1).date() - timedelta(days=1)

    for row in rows:
        lead = row.contact
        counts["all"] += 1
        if lead.event_name:
            events.add(lead.event_name)
        for label in _tag_labels(lead.tags):
            tags.add(label)
        if _matches_bucket(row, "due_now", today, week_start, week_end, zone):
            counts["due_now"] += 1
        if _matches_bucket(row, "this_week", today, week_start, week_end, zone):
            counts["this_week"] += 1
        if _matches_bucket(row, "upcoming", today, week_start, week_end, zone):
            counts["upcoming"] += 1
        if row.status == IndividualFollowUp.STATUS_COMPLETED:
            counts["completed"] += 1

        day = _local_date(row.next_follow_up_at, zone)
        if month_start <= day <= month_end:
            slot = calendar.setdefault(
                day.isoformat(),
                {"date": day.isoformat(), "due_now": 0, "this_week": 0, "upcoming": 0, "completed": 0},
            )
            kind = _bucket_of(row, today, week_start, week_end, zone)
            if kind in slot:
                slot[kind] += 1
        if window_start <= day <= today:
            window_total += 1
            if row.status == IndividualFollowUp.STATUS_COMPLETED:
                window_completed += 1
            if row.status == IndividualFollowUp.STATUS_IN_PROGRESS:
                window_opportunities += 1

    rate = 0 if window_total == 0 else round((window_completed / window_total) * 100)
    return {
        "due_now": counts["due_now"],
        "this_week": counts["this_week"],
        "upcoming": counts["upcoming"],
        "completed": counts["completed"],
        "meetings_booked": counts["meetings_booked"],
        "all": counts["all"],
        "events": sorted(events),
        "tags": sorted(tags),
        "calendar": [calendar[key] for key in sorted(calendar)],
        "month": month_start.strftime("%Y-%m"),
        "insights": {
            "follow_up_rate": rate,
            "meetings_booked": window_meetings,
            "opportunities": window_opportunities,
        },
    }


def _workspace_contact(workspace, contact_id):
    return Lead.objects.filter(workspace=workspace, pk=contact_id).first()


def _apply_fields(row, data, *, partial):
    if not partial or "next_follow_up_at" in data:
        moment = _parse_when(data.get("next_follow_up_at"))
        if moment is None:
            return "Follow-up date is required"
        row.next_follow_up_at = moment
    if not partial or "status" in data:
        status = _text(data.get("status"), 20) or IndividualFollowUp.STATUS_TODO
        if status not in STATUSES:
            return "Status is not valid"
        row.status = status
    if not partial or "notes" in data:
        row.notes = _text(data.get("notes"), 4000)
    if row.status == IndividualFollowUp.STATUS_COMPLETED:
        if row.completed_at is None:
            row.completed_at = timezone.now()
    else:
        row.completed_at = None
    return None


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def individual_follow_ups(request, workspace_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)

    if request.method == "GET":
        zone = _zone(request.query_params.get("timezone"))
        rows = list(_owned(request, workspace))
        matched = _apply_filters(rows, request.query_params, zone)
        try:
            page = max(1, int(request.query_params.get("page") or 1))
        except (TypeError, ValueError):
            page = 1
        try:
            page_size = int(request.query_params.get("page_size") or 10)
        except (TypeError, ValueError):
            page_size = 10
        page_size = min(50, max(1, page_size))
        start = (page - 1) * page_size
        page_rows = matched[start : start + page_size]
        return Response(
            {
                "results": [_serialize(row) for row in page_rows],
                "count": len(matched),
                "page": page,
                "page_size": page_size,
            }
        )

    contact = _workspace_contact(workspace, request.data.get("contact_id"))
    if contact is None:
        return Response({"error": "Contact not found"}, status=400)
    existing = _owned(request, workspace).filter(contact=contact).first()
    row = existing or IndividualFollowUp(workspace=workspace, owner=request.user, contact=contact)
    error = _apply_fields(row, request.data, partial=existing is not None)
    if error:
        return Response({"error": error}, status=400)
    row.save()
    row = _owned(request, workspace).get(pk=row.pk)
    status = 200 if existing else 201
    return Response(_serialize(row), status=status)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def individual_follow_ups_summary(request, workspace_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)
    zone = _zone(request.query_params.get("timezone"))
    rows = list(_owned(request, workspace))
    return Response(_summary_payload(rows, zone, request.query_params.get("month")))


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def individual_follow_up_detail(request, workspace_id, follow_up_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)
    row = _owned(request, workspace).filter(pk=follow_up_id).first()
    if row is None:
        return Response({"error": "Follow-up not found"}, status=404)

    if request.method == "GET":
        return Response(_serialize(row))

    if request.method == "DELETE":
        row.delete()
        return Response(status=204)

    error = _apply_fields(row, request.data, partial=True)
    if error:
        return Response({"error": error}, status=400)
    row.save()
    row = _owned(request, workspace).get(pk=row.pk)
    return Response(_serialize(row))
