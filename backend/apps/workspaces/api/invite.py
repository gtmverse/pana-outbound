# event-management/backend/apps/workspaces/api/invite.py
import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.pagination import PageNumberPagination
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.serializers.workspace_serializers import InviteSerializer, WorkspaceMembershipSerializer
from django.conf import settings

from apps.workspaces.services.email_service import InvitationEmailService
from apps.workspaces.services.workspace_invite import (
    invite_email_to_workspace,
    invitation_email_succeeded,
    resolve_invitation_target_email,
    _workspace_branding,
)
from apps.platform.services.workspace_provision import mark_provisioned_owner_email

logger = logging.getLogger(__name__)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_invitations_view(request):
    """List all pending invitations (memberships with invite_token)."""
    # Get user's workspaces
    user_memberships = WorkspaceMembership.objects.filter(
        user=request.user,
        is_active=True
    ).select_related('workspace')
    workspace_ids = [m.workspace.id for m in user_memberships]

    workspace_id = request.query_params.get('workspace_id')
    if workspace_id:
        try:
            workspace_ids = [Workspace.objects.get(id=workspace_id).id]
        except (Workspace.DoesNotExist, ValueError):
            return Response(
                {'error': 'Workspace not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        if workspace_ids[0] not in {m.workspace.id for m in user_memberships}:
            return Response(
                {'error': 'You do not have access to this workspace.'},
                status=status.HTTP_403_FORBIDDEN,
            )
    
    # Get pending invitations (has invite_token - either for registered or non-registered users)
    invitations = WorkspaceMembership.objects.filter(
        workspace_id__in=workspace_ids,
        invite_token__isnull=False,
        is_active=False,
    ).select_related('workspace', 'user', 'invited_by').order_by('-created_at')
    
    paginator = PageNumberPagination()
    paginator.page_size = 20
    paginator.page_size_query_param = 'page_size'
    paginator.max_page_size = 200
    paginated_invitations = paginator.paginate_queryset(invitations, request)
    
    serializer = WorkspaceMembershipSerializer(paginated_invitations, many=True)
    return paginator.get_paginated_response(serializer.data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def invite_member_view(request):
    """
    Invite a member to a workspace.
    
    Handles both:
    - Registered users: Creates membership with user FK and sends invite email
    - Non-registered users: Creates membership with invited_email and sends invite email
    """
    serializer = InviteSerializer(data=request.data, context={'request': request})
    if serializer.is_valid():
        workspace = serializer.context['workspace']
        email = serializer.validated_data['email'].lower().strip()
        role = serializer.validated_data['role']
        
        # Check permissions (basic check)
        if not WorkspaceMembership.objects.filter(
            workspace=workspace, 
            user=request.user, 
            role='admin',
            is_active=True
        ).exists():
            return Response(
                {'error': 'Only admins can invite members.'}, 
                status=status.HTTP_403_FORBIDDEN
            )

        if not getattr(settings, 'RESEND_API_KEY', None):
            return Response(
                {
                    'error': 'Email is not configured (RESEND_API_KEY). '
                    'Set the key to send invitations.',
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        
        existing_invitation = WorkspaceMembership.objects.filter(
            workspace=workspace,
            invite_token__isnull=False,
            is_active=False,
        ).filter(
            invited_email__iexact=email
        ).first()

        if existing_invitation:
            return Response(
                {
                    'error': 'User already has a pending invitation.'
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        mark_provisioned_owner_email(workspace, email)

        outcome = invite_email_to_workspace(workspace, request.user, email, role)
        if not outcome['ok']:
            payload = {'error': outcome['error']}
            if outcome.get('code'):
                payload['code'] = outcome['code']
            if outcome.get('limit') is not None:
                payload['limit'] = outcome['limit']
            if outcome.get('used') is not None:
                payload['used'] = outcome['used']
            http_status = (
                status.HTTP_403_FORBIDDEN
                if outcome.get('code') == 'quota_exceeded'
                else status.HTTP_400_BAD_REQUEST
            )
            return Response(payload, status=http_status)

        if not invitation_email_succeeded(outcome['send_result']):
            err = (outcome['send_result'] or {}).get('error') or 'Failed to send invitation email'
            return Response(
                {
                    'error': err,
                    'detail': 'The invite may be listed as pending; try Resend from the team page.',
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )

        return Response({
            'message': f'Invitation sent to {email}',
            'email': email,
            'role': role
        }, status=status.HTTP_200_OK)
        
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def resend_invitation_view(request, invitation_id):
    """Resend an invitation email."""
    try:
        invitation = WorkspaceMembership.objects.select_related(
            'workspace', 'workspace__logo', 'user', 'invited_by'
        ).get(id=invitation_id, invite_token__isnull=False, is_active=False)
        
        # Check if user has permission (admin of the workspace)
        if not WorkspaceMembership.objects.filter(
            workspace=invitation.workspace,
            user=request.user,
            role='admin',
            is_active=True
        ).exists():
            return Response(
                {
                    'error': 'Only admins can resend invitations.',
                    'workspace_id': str(invitation.workspace_id),
                },
                status=status.HTTP_403_FORBIDDEN
            )
        
        email = resolve_invitation_target_email(invitation)
        invited_by_name = request.user.name or request.user.email
        
        if not email:
            logger.warning(
                "Resend invitation %s has no target email (user=%s invited_email=%r)",
                invitation_id,
                invitation.user_id,
                invitation.invited_email,
            )
            return Response(
                {
                    'error': 'No email found for this invitation.',
                    'invitation_id': str(invitation_id),
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        if not getattr(settings, 'RESEND_API_KEY', None):
            return Response(
                {
                    'error': 'Email is not configured (RESEND_API_KEY). '
                    'Set the key to resend invitations.',
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        from apps.workspaces.services.workspace_invite import invite_app_origin

        logo_url, accent_color = _workspace_branding(invitation.workspace)
        send_result = InvitationEmailService.resend_invitation(
            to_email=email,
            workspace_name=invitation.workspace.name,
            invite_token=str(invitation.invite_token),
            invited_by_name=invited_by_name,
            role=invitation.role,
            logo_url=logo_url,
            accent_color=accent_color,
            app_origin=invite_app_origin(invitation.workspace),
        )

        if not invitation_email_succeeded(send_result):
            err = (send_result or {}).get('error') or 'Failed to send invitation email'
            logger.warning(
                "Resend invitation %s to %s failed: %s",
                invitation_id,
                email,
                err,
            )
            return Response(
                {
                    'error': err,
                    'email': email,
                    'invitation_id': str(invitation_id),
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )

        return Response({
            'message': f'Invitation resent to {email}',
            'email': email,
        }, status=status.HTTP_200_OK)
        
    except WorkspaceMembership.DoesNotExist:
        return Response(
            {
                'error': 'Invitation not found or no longer pending.',
                'invitation_id': str(invitation_id),
            },
            status=status.HTTP_404_NOT_FOUND
        )


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_invitation_view(request, invitation_id):
    """Delete/cancel an invitation."""
    try:
        invitation = WorkspaceMembership.objects.get(
            id=invitation_id,
            invite_token__isnull=False
        )
        # Check if user has permission (admin of the workspace)
        if not WorkspaceMembership.objects.filter(
            workspace=invitation.workspace,
            user=request.user,
            role='admin',
            is_active=True
        ).exists():
            return Response(
                {'error': 'Only admins can delete invitations.'}, 
                status=status.HTTP_403_FORBIDDEN
            )
        
        invitation.delete()
        return Response(
            {'message': 'Invitation deleted successfully'}, 
            status=status.HTTP_200_OK
        )
    except WorkspaceMembership.DoesNotExist:
        return Response(
            {'error': 'Invitation not found'}, 
            status=status.HTTP_404_NOT_FOUND
        )
