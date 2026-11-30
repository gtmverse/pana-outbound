"""
GET /api/v1/<workspace_id>/dashboard/reports/<module>/export/pdf/

Download a module report as PDF using the same filters as the JSON report endpoint.
"""

from __future__ import annotations

from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.dashboard.api.insights._shared import require_membership
from apps.dashboard.api.reports.budgets import get_budgets_report_data
from apps.dashboard.api.reports.demo_bookings import get_demo_bookings_report_data
from apps.dashboard.api.reports.events import get_events_report_data
from apps.dashboard.api.reports.expenses import get_expenses_report_data
from apps.dashboard.api.reports.leads import get_leads_report_data
from apps.dashboard.services.module_report_pdf import generate_module_report_pdf
from apps.workspaces.models import Workspace

_REPORT_MODULES = {
    "demo-bookings": (get_demo_bookings_report_data, "Demo Bookings Report"),
    "leads": (get_leads_report_data, "Leads Report"),
    "expenses": (get_expenses_report_data, "Expenses Report"),
    "budgets": (get_budgets_report_data, "Budgets Report"),
    "events": (get_events_report_data, "Events Report"),
}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def module_report_pdf_export_view(request, workspace_id, module):
    err = require_membership(request, workspace_id)
    if err:
        return err

    entry = _REPORT_MODULES.get(module)
    if not entry:
        return Response(
            {"error": "Unknown report module."},
            status=status.HTTP_404_NOT_FOUND,
        )

    build_fn, title = entry
    payload = build_fn(workspace_id, request.query_params)

    workspace = Workspace.objects.filter(id=workspace_id).only("name").first()
    workspace_name = workspace.name if workspace else None

    pdf_bytes = generate_module_report_pdf(
        title,
        payload,
        workspace_name=workspace_name,
    )

    filename = f"{module}-report-{timezone.now().strftime('%Y-%m-%d')}.pdf"
    response = HttpResponse(pdf_bytes, content_type="application/pdf")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response
