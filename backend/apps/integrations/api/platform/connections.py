"""List integration connections for a workspace — never returns credentials."""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.db.models import Q

from apps.integrations.models import Connection
from apps.integrations.services.credential_resolver import per_user_provider_keys
from apps.workspaces.models import WorkspaceMembership

DEFAULT_PAGE_SIZE = 50
MAX_PAGE_SIZE = 100


def _require_workspace_member(request, workspace_id):
    if not WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).exists():
        return Response({'error': 'Not a member of this workspace'}, status=403)
    return None


def _serialize_connection(connection: Connection) -> dict:
    from apps.integrations.services.crm_auto_push import AUTO_PUSH_PROVIDERS, is_auto_push_enabled

    payload = {
        'id': str(connection.id),
        'provider_key': connection.provider_key,
        'auth_type': connection.auth_type,
        'status': connection.status,
        'external_account_id': connection.external_account_id,
        'scopes': connection.scopes,
        'config': connection.config,
        'expires_at': connection.expires_at.isoformat() if connection.expires_at else None,
        'last_sync_at': connection.last_sync_at.isoformat() if connection.last_sync_at else None,
        'last_error': connection.last_error or None,
        'created_at': connection.created_at.isoformat(),
        'updated_at': connection.updated_at.isoformat(),
        'created_by_id': str(connection.created_by_id) if connection.created_by_id else None,
    }
    # Effective "push captured leads" choice for CRMs (null for other providers).
    payload['auto_push_leads'] = (
        is_auto_push_enabled(connection)
        if connection.provider_key in AUTO_PUSH_PROVIDERS
        else None
    )
    return payload


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def integration_connections(request, workspace_id):
    """
    GET /api/v1/{workspace_id}/integrations/connections/?page=1&page_size=50
    Slim payload — credentials are never included.
    """
    denied = _require_workspace_member(request, workspace_id)
    if denied:
        return denied

    try:
        page = max(1, int(request.query_params.get('page', 1)))
    except (TypeError, ValueError):
        return Response({'error': 'Invalid page'}, status=400)

    try:
        page_size = int(request.query_params.get('page_size', DEFAULT_PAGE_SIZE))
    except (TypeError, ValueError):
        return Response({'error': 'Invalid page_size'}, status=400)
    page_size = min(max(1, page_size), MAX_PAGE_SIZE)

    # Individual integrations (Google/Microsoft Calendar, mailboxes) belong to
    # the member who connected them — never list other members' accounts.
    qs = (
        Connection.objects.filter(workspace_id=workspace_id)
        .exclude(
            Q(provider_key__in=per_user_provider_keys()) & ~Q(created_by=request.user)
        )
        .select_related('created_by')
        .order_by('-created_at')
    )
    total = qs.count()
    offset = (page - 1) * page_size
    rows = qs[offset : offset + page_size]

    return Response(
        {
            'count': total,
            'page': page,
            'page_size': page_size,
            'results': [_serialize_connection(c) for c in rows],
        }
    )
