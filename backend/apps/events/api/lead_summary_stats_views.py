"""
GET /v1/<workspace_id>/events/<event_id>/lead-summary-stats/

Hot leads, demo bookings, conversion, and average score over all event leads.
"""

from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.event import Event
from apps.events.services.event_lead_summary_stats import (
    compute_event_lead_summary_stats,
)
from common.mixins import WorkspaceModulePermissionMixin


class EventLeadSummaryStatsView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = "leads"
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        get_object_or_404(Event, id=event_id, workspace_id=workspace_id)
        return Response(compute_event_lead_summary_stats(workspace_id, event_id))
