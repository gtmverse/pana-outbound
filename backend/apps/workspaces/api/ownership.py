import uuid

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.serializers.workspace_serializers import WorkspaceSerializer


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def transfer_workspace_ownership_view(request, workspace_id):
    """
    Transfer workspace ownership to another active admin member.
    Only the current owner may call this endpoint.
    """
    workspace = get_object_or_404(Workspace, id=workspace_id)

    if workspace.owner_id != request.user.id:
        return Response(
            {'error': 'Only the workspace owner can transfer ownership.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    raw_new_owner_id = request.data.get('new_owner_user_id')
    if not raw_new_owner_id:
        return Response(
            {'error': 'new_owner_user_id is required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        new_owner_uuid = uuid.UUID(str(raw_new_owner_id))
    except (ValueError, TypeError):
        return Response(
            {'error': 'Invalid new_owner_user_id.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if new_owner_uuid == request.user.id:
        return Response(
            {'error': 'You cannot transfer ownership to yourself.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    new_membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user_id=new_owner_uuid,
        is_active=True,
        invite_token__isnull=True,
        role='admin',
    ).select_related('user').first()

    if not new_membership or not new_membership.user:
        return Response(
            {'error': 'The new owner must be an active workspace administrator.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    new_owner = new_membership.user
    previous_owner = request.user

    with transaction.atomic():
        workspace.owner = new_owner
        workspace.save(update_fields=['owner', 'updated_at'])

    from apps.workspaces.services.ownership_transfer_email import (
        send_ownership_transferred_emails,
    )

    send_ownership_transferred_emails(
        workspace=workspace,
        previous_owner=previous_owner,
        new_owner=new_owner,
    )

    return Response(
        {
            'message': 'Ownership transferred successfully.',
            'workspace': WorkspaceSerializer(workspace).data,
            'new_owner': {
                'id': str(new_owner.id),
                'email': new_owner.email,
                'name': new_owner.name,
            },
        },
        status=status.HTTP_200_OK,
    )
