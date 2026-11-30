"""Legacy Microsoft Dynamics 365 CRM routes — thin aliases over MicrosoftDynamics365Connector."""

import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services import connector_runtime, microsoft_dynamics_365_service
from apps.integrations.services.credential_resolver import resolve_microsoft_dynamics_365_auth
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)

# Patch MicrosoftDynamics365Connector to avoid abstract class instantiation errors
from apps.integrations.providers.microsoft_dynamics_365.provider import MicrosoftDynamics365Connector
from apps.integrations.providers.registry import get_registry

if not hasattr(MicrosoftDynamics365Connector, '_default_definition') or getattr(MicrosoftDynamics365Connector._default_definition, '__isabstractmethod__', False):
    @classmethod
    def _dynamics_default_definition(cls):
        return get_registry().require('microsoft-dynamics-365')
    MicrosoftDynamics365Connector._default_definition = _dynamics_default_definition
    MicrosoftDynamics365Connector.__abstractmethods__ = frozenset(
        method for method in getattr(MicrosoftDynamics365Connector, '__abstractmethods__', set()) if method != '_default_definition'
    )


def _get_workspace(request, workspace_id):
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
def dynamics_connect(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/microsoft-dynamics-365/connect/"""
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_start(
            'microsoft-dynamics-365',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Microsoft Dynamics 365 connect failed')
        return Response({'error': 'Failed to connect Microsoft Dynamics 365'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([AllowAny])
def dynamics_callback(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/microsoft-dynamics-365/callback/"""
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
            'microsoft-dynamics-365',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': f'Microsoft Dynamics 365 token exchange failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Microsoft Dynamics 365 callback failed')
        return Response({'error': 'Failed to connect Microsoft Dynamics 365'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def dynamics_status(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_microsoft_dynamics_365_auth(workspace.id)
    if auth is None:
        return Response({'connected': False}, status=status.HTTP_200_OK)

    payload = {
        'connected': True,
        'organization': auth.organization_name,
        'organization_id': auth.organization_id,
        'connected_user': auth.connected_user,
        'resource_url': auth.resource_url,
        'expires_at': auth.expires_at.isoformat() if auth.expires_at else None,
        'auto_sync_configured': auth.auto_sync_configured,
    }
    if auth.default_sync_event_id:
        event = auth.default_sync_event
        payload['default_sync_event'] = {
            'id': str(auth.default_sync_event_id),
            'name': event.name if event else 'Event',
        }
    return Response(payload, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def dynamics_disconnect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    connector_runtime.disconnect_workspace_legacy('microsoft-dynamics-365', workspace)
    return Response({'connected': False, 'message': 'Microsoft Dynamics 365 disconnected'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def dynamics_sync(request):
    workspace_id = request.data.get('workspace_id')
    event_id = request.data.get('event_id')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not event_id:
        return Response({'error': 'event_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    result = microsoft_dynamics_365_service.sync_contacts_to_leads(
        workspace_id=str(workspace.id),
        event_id=str(event_id),
        user=request.user,
    )
    return Response(result, status=status.HTTP_200_OK)


@api_view(["POST"])
@permission_classes([AllowAny])
def dynamics_webhook(request, workspace_id):
    """Legacy alias for scoped Microsoft Dynamics 365 webhook."""
    from apps.integrations.api.platform import webhooks

    return webhooks.scoped_webhook(
        request._request,
        "microsoft-dynamics-365",
        workspace_id,
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def dynamics_register_webhook(request):
    workspace_id = request.data.get('workspace_id')
    webhook_base_url = (request.data.get('webhook_base_url') or '').rstrip('/')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not webhook_base_url:
        return Response({'error': 'webhook_base_url is required'}, status=status.HTTP_400_BAD_REQUEST)

    auth = resolve_microsoft_dynamics_365_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Microsoft Dynamics 365 not connected'}, status=status.HTTP_400_BAD_REQUEST)

    from django.conf import settings

    webhook_url = f'{settings.API_BASE_URL}/api/v1/integrations/webhooks/microsoft-dynamics-365/{workspace_id}/'
    if webhook_base_url:
        webhook_url = f'{webhook_base_url}/api/v1/integrations/webhooks/microsoft-dynamics-365/{workspace_id}/'

    success, error = microsoft_dynamics_365_service.register_webhook(auth, webhook_url)
    if not success:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    return Response({'registered': True, 'webhook_url': webhook_url}, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def dynamics_stats(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_microsoft_dynamics_365_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Microsoft Dynamics 365 not connected'}, status=status.HTTP_400_BAD_REQUEST)

    stats, err = microsoft_dynamics_365_service.get_contact_stats(auth)
    if err:
        return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

    return Response(stats, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def dynamics_provision_fields(request):
    """Re-run event field provisioning for a connected Microsoft Dynamics 365 workspace.

    Connect does this automatically, and a push heals a missing field at most
    once an hour; this endpoint re-runs it now (and reports what Microsoft Dynamics 365 said)
    after fields were deleted or permissions were granted. Existing fields are
    reused, never duplicated.
    """
    from apps.integrations.api.crm_field_provisioning import provision_fields_response
    from apps.integrations.services import dynamics_fields

    workspace, err = _get_workspace(request, request.data.get('workspace_id'))
    if err:
        return err

    return provision_fields_response(
        resolve_microsoft_dynamics_365_auth(workspace.id),
        label='Microsoft Dynamics 365',
        get_token=microsoft_dynamics_365_service.get_valid_access_token,
        provision=dynamics_fields.provision,
        hint=(
            'Dynamics 365 did not let Pana read or create contact columns. The connected user needs the System Customizer or System Administrator security role.'
        ),
    )
