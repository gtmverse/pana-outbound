from datetime import timezone as dt_timezone
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import requests
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services.calendar_service import CalendarService
from apps.workspaces.models import WorkspaceMembership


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


def _disconnected():
    return {"connected": False, "results": []}


def _access_token(workspace, user):
    oauth = CalendarService.get_workspace_google_token(workspace, user)
    if not oauth:
        return None, None
    try:
        return CalendarService.ensure_valid_token(oauth), None
    except Exception as exc:
        return None, str(exc)


def _parse_bound(value):
    if not value:
        return None
    parsed = parse_datetime(str(value).replace("Z", "+00:00"))
    if parsed is None:
        return None
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, dt_timezone.utc)
    return parsed


def _zone(name):
    try:
        return ZoneInfo(str(name or "UTC"))
    except Exception:
        return ZoneInfo("UTC")


def _google_error(exc):
    message = str(exc).strip() or "Google Calendar request failed"
    return Response({"error": message[:500]}, status=502)


def _event_start(item):
    start = item.get("start") or {}
    raw = start.get("dateTime") or start.get("date") or ""
    if not raw:
        return None
    if len(raw) == 10:
        parsed = datetime.fromisoformat(raw).replace(tzinfo=dt_timezone.utc)
        return parsed
    parsed = parse_datetime(raw.replace("Z", "+00:00"))
    if parsed is None:
        return None
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, dt_timezone.utc)
    return parsed


def _row_from_google(item):
    start = item.get("start") or {}
    end = item.get("end") or {}
    attendees = []
    for person in item.get("attendees") or []:
        email = str(person.get("email") or "").strip()
        if email:
            attendees.append(email)
    return {
        "id": item.get("id") or "",
        "title": item.get("summary") or "Meeting",
        "start": start.get("dateTime") or start.get("date") or "",
        "end": end.get("dateTime") or end.get("date") or "",
        "description": item.get("description") or "",
        "location": item.get("location") or "",
        "attendees": attendees,
        "html_link": item.get("htmlLink") or "",
        "meet_link": item.get("meeting_link") or CalendarService._extract_meet_link(item) or "",
        "status": item.get("status") or "confirmed",
    }


def _list_google_events(access_token, time_min, time_max):
    url = f"{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events"
    params = {
        "timeMin": time_min.isoformat().replace("+00:00", "Z"),
        "timeMax": time_max.isoformat().replace("+00:00", "Z"),
        "singleEvents": "true",
        "orderBy": "startTime",
        "maxResults": 250,
    }
    items = []
    for _ in range(5):
        response = requests.get(
            url,
            headers={"Authorization": f"Bearer {access_token}"},
            params=params,
            timeout=30,
        )
        response.raise_for_status()
        payload = response.json()
        items.extend(payload.get("items") or [])
        page_token = payload.get("nextPageToken")
        if not page_token:
            break
        params["pageToken"] = page_token
    return items


def _window(request):
    now = timezone.now()
    time_min = _parse_bound(request.query_params.get("time_min")) or now.replace(
        day=1, hour=0, minute=0, second=0, microsecond=0
    )
    time_max = _parse_bound(request.query_params.get("time_max")) or (now + timedelta(days=30))
    if time_max <= time_min:
        time_max = time_min + timedelta(days=1)
    return time_min, time_max


def _emails(raw):
    if isinstance(raw, str):
        raw = [part.strip() for part in raw.replace(";", ",").split(",")]
    if not isinstance(raw, list):
        return []
    cleaned = []
    for item in raw[:30]:
        email = str(item or "").strip()
        if "@" not in email:
            continue
        if email not in cleaned:
            cleaned.append(email[:254])
    return cleaned


def _meeting_fields(data, *, partial):
    required = ("title", "start", "end")
    if not partial:
        missing = [name for name in required if not str(data.get(name) or "").strip()]
        if missing:
            return None, "Title, start, and end are required"

    fields = {}
    if not partial or "title" in data:
        title = str(data.get("title") or "").strip()[:200]
        if not title:
            return None, "Title is required"
        fields["title"] = title
    if not partial or "start" in data or "end" in data:
        start = _parse_bound(data.get("start"))
        end = _parse_bound(data.get("end"))
        if start is None or end is None:
            return None, "Start and end must be datetimes"
        if end <= start:
            return None, "End must be after start"
        fields["start"] = start
        fields["end"] = end
    if not partial or "description" in data:
        fields["description"] = str(data.get("description") or "").strip()[:8000]
    if not partial or "location" in data:
        fields["location"] = str(data.get("location") or "").strip()[:500]
    if not partial or "attendees" in data:
        fields["attendees"] = _emails(data.get("attendees"))
    if not partial or "add_meet_link" in data:
        fields["add_meet_link"] = bool(data.get("add_meet_link"))
    timezone_name = str(data.get("timezone") or "UTC").strip()[:64] or "UTC"
    try:
        ZoneInfo(timezone_name)
    except Exception:
        timezone_name = "UTC"
    fields["timezone"] = timezone_name
    return fields, None


def _event_data(fields, current=None):
    current = current or {}
    start = fields.get("start") or _parse_bound(current.get("start"))
    end = fields.get("end") or _parse_bound(current.get("end"))
    if start is None or end is None:
        return None
    return {
        "name": fields.get("title") or current.get("title") or "Meeting",
        "description": fields.get("description", current.get("description", "")),
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "venue_name": fields.get("location", current.get("location", "")),
        "address": "",
        "city": "",
        "country": "",
        "timezone": fields.get("timezone") or "UTC",
        "invited_users": fields.get("attendees", current.get("attendees") or []),
    }


def _patch_attendees(access_token, event_id, emails):
    url = f"{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events/{event_id}"
    response = requests.patch(
        url,
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        },
        json={"attendees": [{"email": email} for email in emails]},
        params={"sendUpdates": "none"},
        timeout=30,
    )
    response.raise_for_status()
    return response.json()


def _summary_from_items(items, zone):
    now = timezone.now().astimezone(zone)
    today = now.date()
    upcoming_end = now + timedelta(days=7)
    month_start = today.replace(day=1)
    if today.month == 12:
        next_month = today.replace(year=today.year + 1, month=1, day=1)
    else:
        next_month = today.replace(month=today.month + 1, day=1)
    today_count = 0
    upcoming = 0
    this_month = 0
    for item in items:
        if item.get("status") == "cancelled":
            continue
        start = _event_start(item)
        if start is None:
            continue
        local = start.astimezone(zone)
        if local.date() == today:
            today_count += 1
        if now <= local <= upcoming_end:
            upcoming += 1
        if month_start <= local.date() < next_month:
            this_month += 1
    return {"today": today_count, "upcoming": upcoming, "this_month": this_month}


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def individual_meetings(request, workspace_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)

    token, token_error = _access_token(workspace, request.user)
    if token_error:
        return Response({"error": token_error, "connected": True}, status=400)
    if not token:
        if request.method == "POST":
            return Response(
                {"error": "Connect Google Calendar to add a meeting", "connected": False},
                status=400,
            )
        return Response(_disconnected())

    if request.method == "GET":
        time_min, time_max = _window(request)
        try:
            items = _list_google_events(token, time_min, time_max)
        except requests.RequestException as exc:
            return _google_error(exc)
        rows = [
            _row_from_google(item)
            for item in items
            if item.get("status") != "cancelled" and item.get("id")
        ]
        return Response({"connected": True, "results": rows})

    fields, error = _meeting_fields(request.data, partial=False)
    if error:
        return Response({"error": error}, status=400)
    event_data = _event_data(fields)
    if event_data is None:
        return Response({"error": "Start and end must be datetimes"}, status=400)
    try:
        created = CalendarService.create_calendar_event(
            token,
            event_data,
            include_google_meet=fields["add_meet_link"],
        )
    except Exception as exc:
        return _google_error(exc)
    return Response(_row_from_google(created), status=201)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def individual_meetings_summary(request, workspace_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)
    token, token_error = _access_token(workspace, request.user)
    if token_error:
        return Response({"error": token_error, "connected": True}, status=400)
    empty = {"connected": False, "today": 0, "upcoming": 0, "this_month": 0}
    if not token:
        return Response(empty)

    zone = _zone(request.query_params.get("timezone"))
    now = timezone.now().astimezone(zone)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    window_end = max(now + timedelta(days=7), month_start + timedelta(days=32))
    try:
        items = _list_google_events(token, month_start, window_end)
    except requests.RequestException as exc:
        return _google_error(exc)
    counts = _summary_from_items(items, zone)
    return Response({"connected": True, **counts})


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def individual_meeting_detail(request, workspace_id, event_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)
    event_id = str(event_id or "").strip()
    if not event_id or "/" in event_id or len(event_id) > 1024:
        return Response({"error": "Meeting not found"}, status=404)

    token, token_error = _access_token(workspace, request.user)
    if token_error:
        return Response({"error": token_error, "connected": True}, status=400)
    if not token:
        return Response({"error": "Connect Google Calendar to manage meetings", "connected": False}, status=400)

    url = f"{CalendarService.GOOGLE_CALENDAR_API}/calendars/primary/events/{event_id}"
    headers = {"Authorization": f"Bearer {token}"}

    if request.method == "DELETE":
        try:
            CalendarService.delete_calendar_event(token, event_id)
        except Exception as exc:
            return _google_error(exc)
        return Response(status=204)

    if request.method == "GET":
        try:
            response = requests.get(url, headers=headers, timeout=30)
            if response.status_code == 404:
                return Response({"error": "Meeting not found"}, status=404)
            response.raise_for_status()
        except requests.RequestException as exc:
            return _google_error(exc)
        return Response(_row_from_google(response.json()))

    fields, error = _meeting_fields(request.data, partial=True)
    if error:
        return Response({"error": error}, status=400)
    try:
        current_response = requests.get(url, headers=headers, timeout=30)
        if current_response.status_code == 404:
            return Response({"error": "Meeting not found"}, status=404)
        current_response.raise_for_status()
        current = _row_from_google(current_response.json())
        event_data = _event_data(fields, current)
        if event_data is None:
            return Response({"error": "Start and end must be datetimes"}, status=400)
        updated = CalendarService.update_calendar_event(
            token,
            event_id,
            event_data,
            include_google_meet=fields.get("add_meet_link", False),
        )
        if "attendees" in fields:
            updated = _patch_attendees(token, event_id, fields["attendees"])
    except requests.RequestException as exc:
        return _google_error(exc)
    except Exception as exc:
        return _google_error(exc)
    return Response(_row_from_google(updated))
