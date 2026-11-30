"""Generic CRM push endpoints — one view pair for all providers."""

from __future__ import annotations

from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.leads.models.lead import Lead
from apps.leads.services.crm_push import (
    get_crm_push_handler,
    parse_lead_ids,
    response_for_crm_push_result,
    supported_crm_push_providers,
)
from common.mixins import WorkspaceModulePermissionMixin


class LeadPushCrmView(WorkspaceModulePermissionMixin, APIView):
    """
    Push a single lead to a connected CRM.
    POST /v1/{workspace_id}/leads/{lead_id}/push-crm/{provider}/
    Legacy: POST …/push-hubspot/, …/push-pipedrive/ (provider via URL kwargs)
    """

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, lead_id, provider):
        handler = get_crm_push_handler(provider)
        if handler is None:
            return Response(
                {
                    "error": f"Unsupported CRM provider: {provider}",
                    "supported_providers": supported_crm_push_providers(),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not Lead.objects.filter(workspace_id=workspace_id, id=lead_id).exists():
            return Response({"error": "Lead not found."}, status=status.HTTP_404_NOT_FOUND)

        result = handler(workspace_id, [str(lead_id)], user=request.user)
        return response_for_crm_push_result(result, single_lead=True)


class BulkLeadPushCrmView(WorkspaceModulePermissionMixin, APIView):
    """
    Push multiple leads to a connected CRM.
    POST /v1/{workspace_id}/leads/bulk-push-crm/{provider}/
    Body: { "lead_ids": ["uuid", ...] }
    Legacy: POST …/bulk-push-hubspot/, …/bulk-push-pipedrive/
    """

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, provider):
        handler = get_crm_push_handler(provider)
        if handler is None:
            return Response(
                {
                    "error": f"Unsupported CRM provider: {provider}",
                    "supported_providers": supported_crm_push_providers(),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        lead_ids = parse_lead_ids(request.data.get("lead_ids"))
        if lead_ids is None:
            return Response(
                {"error": "lead_ids must be a non-empty list."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        result = handler(workspace_id, lead_ids, user=request.user)
        return response_for_crm_push_result(result, single_lead=False)
