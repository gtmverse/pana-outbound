"""Generic connect and OAuth callback endpoints."""

import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.integrations.api.platform import legacy_router, permissions
from apps.integrations.providers.loader import has_native_connector
from apps.integrations.services import connection_service, connector_runtime
from apps.workspaces.models import Workspace

logger = logging.getLogger(__name__)


def _provider_not_supported():
    return Response(
        {'error': 'Provider connect not available via platform API yet'},
        status=status.HTTP_501_NOT_IMPLEMENTED,
    )


def _mirror_legacy_connection(provider_key, workspace_id, user, request_data, response):
    if response.status_code >= 400:
        return
    if has_native_connector(provider_key):
        return
    try:
        extra = {}
        if provider_key == 'knowlarity':
            extra['knowlarity_number'] = (request_data.get('knowlarity_number') or '').strip()
        connection_service.sync_connection_from_legacy(
            provider_key,
            workspace_id,
            user,
            **extra,
        )
    except Exception:
        logger.exception('Failed to mirror %s connection to Connection table', provider_key)


def _native_connect(request, workspace_id, provider_key, definition):
    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return Response({'error': 'Workspace not found'}, status=404)

    body = dict(request.data)
    try:
        if definition.auth_type == 'api_key':
            payload = connector_runtime.connect_api_key(
                provider_key, workspace, request.user, body, request
            )
        elif definition.auth_type == 'oauth2':
            payload = connector_runtime.connect_oauth_start(
                provider_key, workspace, request.user, body, request
            )
        else:
            return _provider_not_supported()
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('%s native connect failed', provider_key)
        return Response({'error': 'Connect failed'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


def _native_callback(request, workspace_id, provider_key):
    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return Response({'error': 'Workspace not found'}, status=404)

    try:
        payload = connector_runtime.connect_oauth_complete(
            provider_key,
            workspace,
            request.user,
            dict(request.data),
        )
        return Response(payload, status=status.HTTP_200_OK)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('%s native callback failed', provider_key)
        return Response({'error': 'Callback failed'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def integration_connect(request, workspace_id, provider_key):
    """
    POST /api/v1/{workspace_id}/integrations/{provider_key}/connect/
    OAuth providers: returns { auth_url }. API-key providers: accepts config body.
    """
    try:
        definition = legacy_router.get_provider_definition(provider_key)
    except KeyError:
        return Response({'error': f'Unknown provider: {provider_key}'}, status=404)

    if not definition.enabled:
        return Response({'error': 'Integration is not enabled'}, status=404)

    denied = permissions.require_workspace_admin(request, workspace_id)
    if denied:
        return denied

    # Pana Olai plans: calendar on Starter+, CRM / Calendly on Team+.
    from apps.billing.entitlements.olai import olai_provider_gate_error

    plan_error = olai_provider_gate_error(workspace_id, provider_key)
    if plan_error is not None:
        return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)

    if has_native_connector(provider_key):
        return _native_connect(request, workspace_id, provider_key, definition)

    response = legacy_router.delegate_connect(request, workspace_id, provider_key)
    if response is None:
        return _provider_not_supported()

    if definition.auth_type != 'oauth2' and response.status_code < 400:
        _mirror_legacy_connection(provider_key, workspace_id, request.user, request.data, response)

    return response


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def integration_callback(request, workspace_id, provider_key):
    """
    POST /api/v1/{workspace_id}/integrations/{provider_key}/callback/
    Frontend-posted OAuth code exchange.
    """
    try:
        legacy_router.get_provider_definition(provider_key)
    except KeyError:
        return Response({'error': f'Unknown provider: {provider_key}'}, status=404)

    denied = permissions.require_workspace_member(request, workspace_id)
    if denied:
        return denied

    if provider_key == 'calendly':
        return Response(
            {
                'error': 'Calendly completes OAuth via GET /api/v1/integrations/oauth/callback/',
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    if has_native_connector(provider_key):
        return _native_callback(request, workspace_id, provider_key)

    response = legacy_router.delegate_callback(request, workspace_id, provider_key)
    if response is None:
        return _provider_not_supported()

    if response.status_code < 400:
        _mirror_legacy_connection(provider_key, workspace_id, request.user, request.data, response)

    return response
