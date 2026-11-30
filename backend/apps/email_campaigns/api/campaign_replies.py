"""API for unified Campaign Replies inbox (email + LinkedIn)."""

from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.email_campaigns.services.campaign_replies import (
    CampaignReplyError,
    get_campaign_reply_thread,
    list_campaign_reply_threads,
    mark_campaign_reply_handled,
    reply_to_campaign_thread,
    sync_linkedin_replies,
)
from common.mixins import WorkspaceAdminWriteMixin, WorkspaceMemberMixin


def _parse_needs_attention(raw):
    if raw is None or raw == '':
        return None
    value = str(raw).strip().lower()
    if value in ('1', 'true', 'yes'):
        return True
    if value in ('0', 'false', 'no'):
        return False
    return None


class CampaignRepliesViewSet(WorkspaceAdminWriteMixin, WorkspaceMemberMixin, viewsets.ViewSet):
    """
    Workspace-wide campaign reply threads across email and LinkedIn sequences.

    Thread ids: ``email:<enrollment_uuid>`` or ``linkedin:<enrollment_uuid>``.
    """

    permission_classes = [IsAuthenticated]
    permission_module = 'email_campaign'
    lookup_value_regex = r'[^/]+'

    def list(self, request, workspace_id=None):
        try:
            data = list_campaign_reply_threads(
                workspace_id,
                channel=request.query_params.get('channel') or 'all',
                needs_attention=_parse_needs_attention(
                    request.query_params.get('needs_attention')
                ),
                search=request.query_params.get('search') or '',
                limit=request.query_params.get('limit') or 50,
                offset=request.query_params.get('offset') or 0,
            )
        except CampaignReplyError as exc:
            return Response({'error': exc.message}, status=exc.status)
        return Response(data)

    @action(detail=False, methods=['get'], url_path='sync')
    def sync(self, request, workspace_id=None):
        """Fetch new LinkedIn replies now (GET so any member can refresh)."""
        return Response(sync_linkedin_replies(workspace_id))

    def retrieve(self, request, pk=None, workspace_id=None):
        try:
            data = get_campaign_reply_thread(workspace_id, pk)
        except CampaignReplyError as exc:
            return Response({'error': exc.message}, status=exc.status)
        return Response(data)

    @action(detail=True, methods=['post'], url_path='reply')
    def reply(self, request, pk=None, workspace_id=None):
        body = request.data.get('body')
        if body is None:
            body = request.data.get('message_text') or request.data.get('message') or ''
        try:
            data = reply_to_campaign_thread(workspace_id, pk, body)
        except CampaignReplyError as exc:
            return Response({'error': exc.message}, status=exc.status)
        return Response(data)

    @action(detail=True, methods=['post'], url_path='mark-handled')
    def mark_handled(self, request, pk=None, workspace_id=None):
        try:
            data = mark_campaign_reply_handled(workspace_id, pk)
        except CampaignReplyError as exc:
            return Response({'error': exc.message}, status=exc.status)
        return Response(data)
