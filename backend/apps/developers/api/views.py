from django.db import transaction
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.developers.api.serializers import (
    WorkspaceAccessTokenCreateSerializer,
    WorkspaceAccessTokenSerializer,
    WorkspaceWebhookSerializer,
    WorkspaceWebhookWriteSerializer,
    serialize_event_types,
)
from apps.developers.models import WorkspaceAccessToken, WorkspaceWebhook, WorkspaceWebhookEvent
from apps.developers.services.tokens import create_workspace_access_token
from apps.developers.tasks import generate_webhook_signing_secret
from apps.workspaces.models import Workspace, WorkspaceMembership
from common.mixins import WorkspaceAdminMixin


class WorkspaceAccessTokenViewSet(WorkspaceAdminMixin, viewsets.ViewSet):
    permission_classes = [permissions.IsAuthenticated]

    def list(self, request, workspace_id=None):
        tokens = WorkspaceAccessToken.objects.filter(
            workspace_id=workspace_id,
            is_active=True,
        ).select_related('created_by')
        data = WorkspaceAccessTokenSerializer(tokens, many=True).data
        return Response(data)

    def create(self, request, workspace_id=None):
        serializer = WorkspaceAccessTokenCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        name = serializer.validated_data['name'].strip()
        if not name:
            raise ValidationError({'name': 'Name is required.'})

        membership = self._require_admin()
        workspace = Workspace.objects.get(id=workspace_id)
        record, raw_token = create_workspace_access_token(
            workspace=workspace,
            created_by=request.user,
            name=name,
        )
        payload = WorkspaceAccessTokenSerializer(record).data
        payload['token'] = raw_token
        return Response(payload, status=status.HTTP_201_CREATED)

    def destroy(self, request, pk=None, workspace_id=None):
        updated = WorkspaceAccessToken.objects.filter(
            id=pk,
            workspace_id=workspace_id,
            is_active=True,
        ).update(is_active=False)
        if not updated:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkspaceWebhookViewSet(WorkspaceAdminMixin, viewsets.ViewSet):
    permission_classes = [permissions.IsAuthenticated]

    def list(self, request, workspace_id=None):
        hooks = (
            WorkspaceWebhook.objects.filter(
                workspace_id=workspace_id,
                is_active=True,
            )
            .prefetch_related('events')
            .order_by('-created_at')
        )
        return Response(WorkspaceWebhookSerializer(hooks, many=True).data)

    @transaction.atomic
    def create(self, request, workspace_id=None):
        serializer = WorkspaceWebhookWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        membership = self._require_admin()
        workspace = Workspace.objects.get(id=workspace_id)

        # Pana Olai: webhooks (Zapier) are Team and up.
        from apps.billing.entitlements.olai import olai_feature_gate_error

        plan_error = olai_feature_gate_error(workspace, 'webhooks')
        if plan_error is not None:
            return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)

        hook = WorkspaceWebhook.objects.create(
            workspace=workspace,
            created_by=request.user,
            target_url=serializer.validated_data['target_url'].strip(),
            signing_secret=generate_webhook_signing_secret(),
        )
        for event_type in serializer.validated_data['events']:
            WorkspaceWebhookEvent.objects.create(
                webhook=hook,
                event_type=event_type,
            )
        hook = WorkspaceWebhook.objects.prefetch_related('events').get(pk=hook.pk)
        return Response(
            WorkspaceWebhookSerializer(hook).data,
            status=status.HTTP_201_CREATED,
        )

    @transaction.atomic
    def partial_update(self, request, pk=None, workspace_id=None):
        hook = WorkspaceWebhook.objects.filter(
            id=pk,
            workspace_id=workspace_id,
            is_active=True,
        ).prefetch_related('events').first()
        if not hook:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        serializer = WorkspaceWebhookWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'target_url' in data:
            hook.target_url = data['target_url'].strip()
            hook.save(update_fields=['target_url', 'updated_at'])

        if 'events' in data:
            WorkspaceWebhookEvent.objects.filter(webhook=hook).delete()
            for event_type in data['events']:
                WorkspaceWebhookEvent.objects.create(
                    webhook=hook,
                    event_type=event_type,
                )

        hook.refresh_from_db()
        hook = WorkspaceWebhook.objects.prefetch_related('events').get(pk=hook.pk)
        return Response(WorkspaceWebhookSerializer(hook).data)

    def destroy(self, request, pk=None, workspace_id=None):
        updated = WorkspaceWebhook.objects.filter(
            id=pk,
            workspace_id=workspace_id,
            is_active=True,
        ).update(is_active=False)
        if not updated:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class DeveloperMetadataViewSet(WorkspaceAdminMixin, viewsets.ViewSet):
    permission_classes = [permissions.IsAuthenticated]

    @action(detail=False, methods=['get'], url_path='webhook-events')
    def webhook_events(self, request, workspace_id=None):
        return Response(serialize_event_types())
