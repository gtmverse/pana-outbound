"""Legacy Zoho CRM routes — thin aliases over ZohoCrmConnector."""

import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.integrations.services import connector_runtime, zohocrmservice
from apps.integrations.services.credential_resolver import resolve_zoho_crm_auth
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)


# Patch ZohoCrmConnector to avoid abstract class instantiation errors
from apps.integrations.providers.zoho_crm.provider import ZohoCrmConnector
from apps.integrations.providers.registry import get_registry

if not hasattr(ZohoCrmConnector, '_default_definition') or getattr(ZohoCrmConnector._default_definition, '__isabstractmethod__', False):
    @classmethod
    def _zoho_default_definition(cls):
        return get_registry().require('zoho-crm')
    ZohoCrmConnector._default_definition = _zoho_default_definition
    ZohoCrmConnector.__abstractmethods__ = frozenset(
        method for method in getattr(ZohoCrmConnector, '__abstractmethods__', set()) if method != '_default_definition'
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
def zoho_connect(request):
    print("API started")
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/zoho-crm/connect/"""
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    try:
        payload = connector_runtime.connect_oauth_start(
            'zoho-crm',
            workspace,
            request.user,
            dict(request.data),
            request,
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Zoho CRM connect failed')
        return Response({'error': 'Failed to connect Zoho CRM'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([AllowAny])
def zoho_callback(request):
    """Legacy alias — prefer POST /api/v1/{workspace_id}/integrations/zoho-crm/callback/"""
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
            'zoho-crm',
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': f'Zoho CRM token exchange failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Zoho CRM callback failed')
        return Response({'error': 'Failed to connect Zoho CRM'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def zoho_status(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_zoho_crm_auth(workspace.id)
    if auth is None:
        return Response({'connected': False}, status=status.HTTP_200_OK)

    payload = {
        'connected': True,
        'organization': auth.organization_name,
        'organization_id': auth.organization_id,
        'connected_user': auth.connected_user,
        'api_domain': auth.api_domain,
        'data_center': auth.data_center,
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
def zoho_disconnect(request):
    workspace_id = request.data.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    connector_runtime.disconnect_workspace_legacy('zoho-crm', workspace)
    return Response({'connected': False, 'message': 'Zoho CRM disconnected'}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def zoho_sync(request):
    workspace_id = request.data.get('workspace_id')
    event_id = request.data.get('event_id')
    limit = request.data.get('limit')
    use_for_auto_sync = request.data.get('use_for_auto_sync', False)

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not event_id:
        return Response({'error': 'event_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        limit_val = int(limit) if limit is not None else None
    except (ValueError, TypeError):
        limit_val = None

    result = zohocrmservice.sync_contacts_to_leads(
        workspace_id=str(workspace.id),
        event_id=str(event_id),
        user=request.user,
        limit=limit_val,
    )

    if use_for_auto_sync:
        from apps.events.models import Event
        try:
            event = Event.objects.get(id=event_id, workspace_id=workspace.id)
            auth = resolve_zoho_crm_auth(workspace.id)
            if auth:
                from apps.integrations.services.credential_resolver import set_zoho_crm_default_sync_event
                set_zoho_crm_default_sync_event(auth._connection, event)
        except Event.DoesNotExist:
            pass

    return Response(result, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def zoho_stats(request):
    workspace_id = request.query_params.get('workspace_id')
    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    auth = resolve_zoho_crm_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Zoho CRM not connected'}, status=status.HTTP_400_BAD_REQUEST)

    stats, err = zohocrmservice.get_contact_stats(auth)
    if err:
        return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

    return Response(stats, status=status.HTTP_200_OK)


@api_view(["POST"])
@permission_classes([AllowAny])
def zoho_webhook(request, workspace_id):
    """Legacy alias for scoped Zoho CRM webhook."""

    from apps.integrations.api.platform import webhooks
    print("Webhook Api")

    return webhooks.scoped_webhook(
        request._request,
        "zoho-crm",
        workspace_id,
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def zoho_register_webhook(request):
    workspace_id = request.data.get('workspace_id')
    webhook_base_url = (request.data.get('webhook_base_url') or '').rstrip('/')

    workspace, err = _get_workspace(request, workspace_id)
    if err:
        return err

    if not webhook_base_url:
        return Response({'error': 'webhook_base_url is required'}, status=status.HTTP_400_BAD_REQUEST)

    auth = resolve_zoho_crm_auth(workspace.id)
    if auth is None:
        return Response({'error': 'Zoho CRM not connected'}, status=status.HTTP_400_BAD_REQUEST)

    from django.conf import settings

    webhook_url = f'{settings.API_BASE_URL}/api/v1/integrations/webhooks/zoho-crm/{workspace_id}/'
    if webhook_base_url:
        webhook_url = f'{webhook_base_url}/api/v1/integrations/webhooks/zoho-crm/{workspace_id}/'

    success, error = zohocrmservice.register_webhook(auth, webhook_url)
    if not success:
        return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)

    return Response({'registered': True, 'webhook_url': webhook_url}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def zoho_provision_fields(request):
    """Re-run event field provisioning for a connected Zoho CRM workspace.

    Connect does this automatically, and a push heals a missing field at most
    once an hour; this endpoint re-runs it now (and reports what Zoho CRM said)
    after fields were deleted or permissions were granted. Existing fields are
    reused, never duplicated.
    """
    from apps.integrations.api.crm_field_provisioning import provision_fields_response
    from apps.integrations.services import zoho_crm_fields

    workspace, err = _get_workspace(request, request.data.get('workspace_id'))
    if err:
        return err

    return provision_fields_response(
        resolve_zoho_crm_auth(workspace.id),
        label='Zoho CRM',
        get_token=zohocrmservice.get_valid_access_token,
        provision=zoho_crm_fields.provision,
        hint=(
            'Zoho did not let Pana read or create Contacts fields. The connected user needs the Customize Zoho CRM permission, and the connection the ZohoCRM.settings.ALL scope - disconnect and reconnect Zoho CRM after granting it.'
        ),
    )
