"""Unified inbound webhook gateway."""

import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.integrations.api.platform import legacy_router
from apps.integrations.providers.registry import get_registry
from apps.integrations.services import connector_runtime

logger = logging.getLogger(__name__)


def _dispatch_webhook(request, provider_key, workspace_id=None):
    try:
        definition = get_registry().require(provider_key)
    except KeyError:
        return Response({'error': f'Unknown provider: {provider_key}'}, status=404)

    if not definition.enabled:
        return Response({'error': 'Integration is not enabled'}, status=404)

    if 'receive_webhooks' not in definition.capabilities:
        return Response({'error': 'Provider does not accept webhooks'}, status=400)

    if workspace_id is not None:
        native = connector_runtime.handle_webhook_via_connector(
            provider_key, request, workspace_id
        )
        if native is not None:
            return native

    response = legacy_router.delegate_webhook(request, provider_key, workspace_id)
    if response is None:
        return Response({'error': 'Webhook handler not configured'}, status=501)
    return response


@api_view(['POST'])
@permission_classes([])
def scoped_webhook(request, provider_key, workspace_id):
    """
    POST /api/v1/integrations/webhooks/{provider_key}/{workspace_id}/
    Workspace-scoped inbound webhooks (HubSpot, Pipedrive, etc.).
    """
    return _dispatch_webhook(request, provider_key, workspace_id)


@api_view(['POST'])
@permission_classes([])
def global_webhook(request, provider_key):
    """
    POST /api/v1/integrations/webhooks/{provider_key}/
    Global inbound webhooks (Calendly).
    """
    return _dispatch_webhook(request, provider_key, workspace_id=None)
