"""Generic integrations platform API — catalog and connections."""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.integrations.providers.registry import get_registry
from apps.workspaces.models import WorkspaceMembership


def _require_workspace_member(request, workspace_id):
    if not WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).exists():
        return Response({'error': 'Not a member of this workspace'}, status=403)
    return None


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def integration_catalog(request, workspace_id):
    """
    GET /api/v1/{workspace_id}/integrations/catalog/
    Provider definitions from in-memory registry (no DB rows).
    """
    denied = _require_workspace_member(request, workspace_id)
    if denied:
        return denied

    registry = get_registry()
    payload = registry.catalog()

    # Merge connection status hints per provider for this workspace (Connection rows only)
    from apps.integrations.models import Connection, ConnectionStatus

    from django.db.models import Q

    from apps.integrations.services.credential_resolver import per_user_provider_keys

    # Individual integrations only count as connected for the member who connected them.
    connected_keys = set(
        Connection.objects.filter(
            workspace_id=workspace_id,
            status=ConnectionStatus.CONNECTED,
        )
        .exclude(Q(provider_key__in=per_user_provider_keys()) & ~Q(created_by=request.user))
        .values_list('provider_key', flat=True)
    )
    for provider in payload['providers']:
        provider['connected'] = provider['key'] in connected_keys

    response = Response(payload)
    # Private: `connected` now depends on the requesting member.
    response['Cache-Control'] = 'private, max-age=300'
    return response
