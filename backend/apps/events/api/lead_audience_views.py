"""
GET /v1/<workspace_id>/events/<event_id>/lead-audience-stats/

Distinct attendee counts: new vs returning (prior event in workspace).
"""

from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.event import Event
from apps.leads.services.lead_audience_stats import compute_lead_audience_stats
from common.mixins import WorkspaceModulePermissionMixin


class EventLeadAudienceStatsView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = "leads"
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        get_object_or_404(Event, id=event_id, workspace_id=workspace_id)
        return Response(compute_lead_audience_stats(workspace_id, event_id))
