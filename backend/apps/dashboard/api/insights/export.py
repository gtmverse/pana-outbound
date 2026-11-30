"""
POST /api/v1/<workspace_id>/dashboard/insights/export/

Enqueue a Celery task that builds a CSV of current Insights data and emails
it to the requesting user via Resend.
"""

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.dashboard.tasks import export_insights_csv_task

from ._shared import InsightsFilters, require_membership


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def insights_export_view(request, workspace_id):
    denied = require_membership(request, workspace_id)
    if denied is not None:
        return denied

    filters = InsightsFilters.from_request(request, workspace_id)

    try:
        export_insights_csv_task.delay(
            str(workspace_id),
            str(request.user.id),
            {
                "start": str(filters.start),
                "end": str(filters.end),
                "event_id": filters.event_id,
                "team_id": filters.team_id,
                "member_id": filters.member_id,
            },
        )
    except Exception:  # pragma: no cover — Celery broker unreachable
        return Response(
            {"error": "Could not queue the export. Try again in a moment."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    return Response(
        {
            "status": "queued",
            "email": request.user.email or None,
            "message": "Your Insights CSV is being prepared and will be emailed shortly.",
        },
        status=status.HTTP_202_ACCEPTED,
    )
