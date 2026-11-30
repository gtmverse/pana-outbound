import logging

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.billing.services.credits.grants import ensure_period_credit_grant
from apps.billing.services.credits.queries import (
    get_workspace_credit_balance,
    list_workspace_credit_ledger,
)
from apps.workspaces.models import Workspace
from common.mixins import WorkspaceMemberMixin

logger = logging.getLogger(__name__)


def _int_param(request, name: str, default: int) -> int:
    raw = request.query_params.get(name)
    if raw in (None, ''):
        return default
    try:
        return int(raw)
    except (TypeError, ValueError):
        return default


class CreditBalanceView(WorkspaceMemberMixin, APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, workspace_id):
        workspace = Workspace.objects.filter(pk=workspace_id).first()
        if workspace is not None:
            try:
                ensure_period_credit_grant(workspace)
            except Exception:
                logger.exception(
                    'ensure_period_credit_grant failed on balance read workspace=%s',
                    workspace_id,
                )
        return Response(get_workspace_credit_balance(workspace_id))


class CreditLedgerView(WorkspaceMemberMixin, APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, workspace_id):
        return Response(
            list_workspace_credit_ledger(
                workspace_id,
                source=(request.query_params.get('source') or '').strip(),
                feature=(request.query_params.get('feature') or '').strip(),
                limit=_int_param(request, 'limit', 50),
                offset=_int_param(request, 'offset', 0),
            )
        )
