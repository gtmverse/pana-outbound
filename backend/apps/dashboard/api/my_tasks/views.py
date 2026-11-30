"""
GET /api/v1/<workspace_id>/dashboard/my-tasks/

Personal dashboard feed: the open lead tasks the logged-in user is responsible
for inside this workspace — tasks on leads they captured or are assigned to,
plus tasks assigned to them directly. Completed tasks are never returned.

This endpoint is intentionally separate from the workspace-wide dashboard
endpoints (kpis / charts / bootstrap) — it is scoped to ``request.user`` and
never exposes tasks the user has no stake in. It is also separate from the general
task CRUD API under ``/events/<event_id>/tasks/``; this one is read-only.

One bucket is returned per request, paginated server-side.

Query params
------------
bucket     current | upcoming | pending | overdue | all   (default: current)
page       1-based page number            (default: 1)
page_size  rows per page                  (default: 5, clamped to [1, 100])
priority   LOW | MEDIUM | HIGH | CRITICAL, comma-separated   (optional)
status     OPEN | IN_PROGRESS, comma-separated               (optional)
event_id   only tasks on leads captured at this event        (optional)
q          search task title and lead name/company/email     (optional)
"""

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import WorkspaceMembership

from apps.dashboard.services.my_tasks_data import build_my_tasks_payload


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard_my_tasks_view(request, workspace_id):
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()
    if not membership:
        return Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )

    payload = build_my_tasks_payload(
        workspace_id,
        request.user,
        bucket=request.GET.get("bucket"),
        page=request.GET.get("page"),
        page_size=request.GET.get("page_size"),
        filters={
            "priority": request.GET.get("priority"),
            "status": request.GET.get("status"),
            "event_id": request.GET.get("event_id"),
            "q": request.GET.get("q"),
        },
    )
    return Response(payload, status=status.HTTP_200_OK)
