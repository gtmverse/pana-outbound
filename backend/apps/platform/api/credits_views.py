from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.billing.services.credits.queries import (
    get_platform_credit_summary,
    list_workspace_credit_ledger,
)
from apps.platform.models.platform_admin import PlatformAdminRole
from apps.platform.services.workspace_inspect import (
    get_workspace_inspect,
    search_workspaces,
)
from apps.workspaces.models import Workspace
from apps.workspaces.services.workspace_deletion import (
    PLATFORM_WORKSPACE_DELETE_CONFIRM,
    delete_workspace_as_platform_admin,
    workspace_deletion_summary,
)
from common.platform_mixins import PlatformAdminMixin


def _int_param(request, name: str, default: int) -> int:
    raw = request.query_params.get(name)
    if raw in (None, ''):
        return default
    try:
        return int(raw)
    except (TypeError, ValueError):
        return default


class PlatformCreditSummaryView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        return Response(
            get_platform_credit_summary(top_limit=_int_param(request, 'top_limit', 10))
        )


class PlatformWorkspaceSearchView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        results = search_workspaces(
            request.query_params.get('q') or '',
            limit=_int_param(request, 'limit', 20),
        )
        return Response(results)


class PlatformWorkspaceInspectView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request, workspace_id):
        return Response(get_workspace_inspect(workspace_id))


class PlatformWorkspaceDeletePreviewView(PlatformAdminMixin, APIView):
    """Summary shown in the first confirmation step before a hard delete."""

    platform_minimum_role = PlatformAdminRole.ADMIN

    def get(self, request, workspace_id):
        workspace = get_object_or_404(Workspace, id=workspace_id)
        summary = workspace_deletion_summary(workspace)
        return Response({
            'workspace_id': str(workspace.id),
            'workspace_name': workspace.name,
            'confirm_phrase': PLATFORM_WORKSPACE_DELETE_CONFIRM,
            **summary,
        })


class PlatformWorkspaceDeleteView(PlatformAdminMixin, APIView):
    """Permanently delete a workspace (platform admin only, double-confirmed)."""

    platform_minimum_role = PlatformAdminRole.ADMIN

    def post(self, request, workspace_id):
        workspace = get_object_or_404(Workspace, id=workspace_id)
        data = request.data if isinstance(request.data, dict) else {}
        try:
            result = delete_workspace_as_platform_admin(
                workspace=workspace,
                requested_by=request.user,
                confirmation_name=data.get('confirmation_name') or '',
                confirm=data.get('confirm') or '',
            )
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result, status=status.HTTP_200_OK)


class PlatformWorkspaceCreditLedgerView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request, workspace_id):
        get_object_or_404(Workspace, id=workspace_id)
        return Response(
            list_workspace_credit_ledger(
                workspace_id,
                source=(request.query_params.get('source') or '').strip(),
                feature=(request.query_params.get('feature') or '').strip(),
                limit=_int_param(request, 'limit', 50),
                offset=_int_param(request, 'offset', 0),
            )
        )
