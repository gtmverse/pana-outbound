"""Legacy Salesforce routes — thin aliases over SalesforceConnector."""

import logging

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services.credential_resolver import resolve_salesforce_auth
from apps.integrations.services import connector_runtime, salesforce_service
from apps.events.models import Event
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)


def _get_workspace(request, workspace_id):
    """Return (workspace, error_response) tuple."""
    if not workspace_id:
        return None, Response({'error': 'workspace_id is required'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return None, Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)
    except (ValueError, TypeError):
        return None, Response({'error': 'Invalid workspace_id'}, status=status.HTTP_400_BAD_REQUEST)
    if not WorkspaceMembership.objects.filter(workspace=workspace, user=request.user).exists():
        return None, Response({'error': 'Not a member of this workspace'}, status=status.HTTP_403_FORBIDDEN)
    return workspace, None


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def salesforce_connect(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/salesforce/connect/"""
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_start(
            'salesforce',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Salesforce connect failed')
        return Response({'error': 'Failed to connect Salesforce'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def salesforce_callback(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/salesforce/callback/"""
    code = (request.data.get('code') or '').strip()
    state = (request.data.get('state') or '').strip()
    workspace_id = request.data.get('workspace_id')

    if not code or not state:
        return Response({'error': 'code and state are required'}, status=status.HTTP_400_BAD_REQUEST)

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_complete(
            'salesforce',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Salesforce callback failed')
        return Response({'error': 'Failed to connect Salesforce'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def salesforce_status(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_salesforce_auth(workspace.id)
    if auth is None:
        return Response({'connected': False}, status=status.HTTP_200_OK)

    connection = auth.connection
    return Response(
        {
            'connected': True,
            'instance_url': auth.instance_url,
            'org_id': auth.salesforce_org_id,
            'connected_at': connection.created_at,
            'auto_sync_configured': auth.outbound_messages_configured,
        },
        status=status.HTTP_200_OK,
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def salesforce_disconnect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    connector_runtime.disconnect_workspace_legacy('salesforce', workspace)
    return Response({'disconnected': True}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def salesforce_sync(request):
    workspace_id = request.data.get('workspace_id')
    event_id = request.data.get('event_id')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not event_id:
        return Response({'error': 'event_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    event = get_object_or_404(Event, id=event_id, workspace=workspace)

    try:
        result = salesforce_service.sync_contacts(workspace, event, request.user)
    except Exception:
        logger.exception('Salesforce sync failed')
        return Response({'error': 'Sync failed'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    if 'error' in result:
        return Response(result, status=status.HTTP_400_BAD_REQUEST)

    return Response(result, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def salesforce_setup_webhook(request):
    workspace_id = request.data.get('workspace_id')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_salesforce_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Salesforce not connected'}, status=status.HTTP_400_BAD_REQUEST)

    from apps.integrations.services.webhook_url import build_salesforce_webhook_url

    try:
        webhook_url = build_salesforce_webhook_url(workspace.id, request)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    ok, errs = salesforce_service.auto_setup_outbound_messages(auth, webhook_url)

    if ok:
        auth.outbound_messages_configured = True
        auth.save(update_fields=['outbound_messages_configured', 'updated_at'])
        return Response({'setup': True, 'webhook_url': webhook_url}, status=status.HTTP_200_OK)
    return Response({'setup': False, 'errors': errs, 'webhook_url': webhook_url}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def salesforce_webhook(request, workspace_id):
    """Legacy alias — prefer POST /api/v1/integrations/webhooks/salesforce/{workspace_id}/"""
    response = connector_runtime.handle_webhook_via_connector('salesforce', request, workspace_id)
    if response is not None:
        return response
    return Response({'error': 'Salesforce webhook handler not available'}, status=status.HTTP_501_NOT_IMPLEMENTED)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def salesforce_provision_fields(request):
    """Re-run event field provisioning for a connected Salesforce workspace.

    Connect does this automatically, and a push heals a missing field at most
    once an hour; this endpoint re-runs it now (and reports what Salesforce said)
    after fields were deleted or permissions were granted. Existing fields are
    reused, never duplicated.
    """
    from apps.integrations.api.crm_field_provisioning import provision_fields_response
    from apps.integrations.services import salesforce_fields

    workspace, err = _get_workspace(request, request.data.get('workspace_id'))
    if err:
        return err

    return provision_fields_response(
        resolve_salesforce_auth(workspace.id),
        label='Salesforce',
        get_token=salesforce_service.get_valid_access_token,
        provision=salesforce_fields.provision,
        hint=(
            'Salesforce did not let Pana read or create Lead / Contact fields. The connected user needs the Customize Application, Manage Profiles and Permission Sets, and Assign Permission Sets permissions (a System Administrator has them all).'
        ),
    )
