# event-management/backend/apps/users/api/profile.py
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.users.serializers.user_serializers import MeSerializer, UserUpdateSerializer
from apps.workspaces.models import WorkspaceMembership


def _resolve_active_workspace(memberships, workspace_id=None):
    """Pick active workspace: explicit id if member, else most recently joined."""
    membership_list = [
        m for m in memberships
        if m.workspace.deletion_scheduled_at is None
    ]
    if not membership_list:
        return None
    if workspace_id:
        ws_id = str(workspace_id)
        for membership in membership_list:
            if str(membership.workspace_id) == ws_id:
                return membership.workspace
    return membership_list[0].workspace


def _memberships_for_user(user):
    return WorkspaceMembership.objects.filter(
        user=user, is_active=True
    ).select_related('workspace')


def serialize_me(user, workspace_id=None):
    """Full /users/ payload: user, active_workspace, memberships, roles, permissions."""
    memberships = _memberships_for_user(user)
    active_workspace = _resolve_active_workspace(memberships, workspace_id)
    data = {
        'user': user,
        'active_workspace': active_workspace,
        'memberships': memberships,
    }
    return MeSerializer(data).data


def auth_user_payload(user, workspace_id=None):
    """
    User + workspace context for auth responses (signup, login, Google).

    Omits roles/permissions — those stay on GET /users/ for multi-workspace flows.
    """
    me = serialize_me(user, workspace_id)
    return {
        'user': me['user'],
        'active_workspace': me['active_workspace'],
        'memberships': me['memberships'],
    }


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def me_view(request):
    """Get or update current user profile with workspace info."""
    user = request.user
    
    if request.method in ['PUT', 'PATCH']:
        # Update user profile
        serializer = UserUpdateSerializer(user, data=request.data, partial=(request.method == 'PATCH'))
        if serializer.is_valid():
            serializer.save()
            
            workspace_id = request.query_params.get('workspace_id')
            return Response(
                serialize_me(user, workspace_id),
                status=status.HTTP_200_OK,
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    workspace_id = request.query_params.get('workspace_id')
    return Response(serialize_me(user, workspace_id), status=status.HTTP_200_OK)
