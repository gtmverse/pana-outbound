from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError, PermissionDenied
from django.shortcuts import get_object_or_404
from apps.teams.models import Team, TeamMembership
from apps.users.models import User
from apps.workspaces.models import WorkspaceMembership
from common.mixins import WorkspaceMemberMixin, WorkspaceModulePermissionMixin
from .serializers import TeamSerializer, TeamMembershipSerializer, TeamMemberAddSerializer


class TeamViewSet(WorkspaceModulePermissionMixin, viewsets.ModelViewSet):
    permission_module = 'event'
    serializer_class = TeamSerializer
    permission_classes = [permissions.IsAuthenticated]

    @staticmethod
    def _is_workspace_admin(user, workspace):
        return WorkspaceMembership.objects.filter(
            user=user,
            workspace=workspace,
            role='admin',
            is_active=True,
        ).exists()

    @classmethod
    def _require_workspace_admin(cls, user, workspace):
        if not cls._is_workspace_admin(user, workspace):
            raise PermissionDenied('Workspace admin required.')

    @staticmethod
    def _get_team_membership(user, team):
        return TeamMembership.objects.filter(
            team=team, user=user, is_active=True,
        ).first()

    def _can_manage_team(self, user, team):
        """Workspace admin or active team lead for this team."""
        if self._is_workspace_admin(user, team.workspace):
            return True
        m = self._get_team_membership(user, team)
        return m is not None and m.role == 'lead'

    def get_queryset(self):
        """Filter teams by workspace_id from URL."""
        workspace_id = self.kwargs.get('workspace_id')
        if not workspace_id:
            return Team.objects.none()
        if not WorkspaceMembership.objects.filter(
            user=self.request.user,
            workspace_id=workspace_id,
            is_active=True,
        ).exists():
            return Team.objects.none()
        return Team.objects.filter(
            workspace_id=workspace_id,
            is_active=True
        ).prefetch_related('memberships__user').select_related('workspace')

    def perform_create(self, serializer):
        """Set workspace from URL parameter."""
        workspace_id = self.kwargs.get('workspace_id')
        from apps.workspaces.models import Workspace
        workspace = get_object_or_404(Workspace, id=workspace_id)

        if not WorkspaceMembership.objects.filter(
            user=self.request.user,
            workspace=workspace,
            is_active=True,
        ).exists():
            raise ValidationError("You are not a member of this workspace")

        self._require_workspace_admin(self.request.user, workspace)

        serializer.save(workspace=workspace, created_by=self.request.user)

    def perform_update(self, serializer):
        team = serializer.instance
        if not self._can_manage_team(self.request.user, team):
            raise PermissionDenied(
                'Workspace admin or team lead required to update this team.',
            )
        serializer.save()

    def perform_destroy(self, instance):
        self._require_workspace_admin(self.request.user, instance.workspace)
        instance.delete()

    @action(detail=True, methods=['post'], url_path='members')
    def add_member(self, request, pk=None, **kwargs):
        """Add a member to the team."""
        team = self.get_object()
        if not self._can_manage_team(request.user, team):
            raise PermissionDenied(
                'Workspace admin or team lead required to manage members.',
            )
        serializer = TeamMemberAddSerializer(data=request.data)
        
        if serializer.is_valid():
            user_id = serializer.validated_data['user_id']
            role = serializer.validated_data['role']
            if role == 'lead' and not self._is_workspace_admin(
                request.user, team.workspace,
            ):
                return Response(
                    {
                        'role': [
                            'Only workspace admins can assign the team lead role.',
                        ],
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            
            # Check if user exists and is in same workspace
            try:
                user = User.objects.get(id=user_id)
                workspace_membership = WorkspaceMembership.objects.filter(
                    user=user,
                    workspace=team.workspace,
                    is_active=True
                ).first()
                
                if not workspace_membership:
                    return Response(
                        {'error': 'User is not a member of this workspace'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                
                # Create or update team membership
                membership, created = TeamMembership.objects.update_or_create(
                    team=team,
                    user=user,
                    defaults={'role': role, 'is_active': True}
                )
                
                return Response(
                    TeamMembershipSerializer(membership).data,
                    status=status.HTTP_201_CREATED if created else status.HTTP_200_OK
                )
            except User.DoesNotExist:
                return Response(
                    {'error': 'User not found'},
                    status=status.HTTP_404_NOT_FOUND
                )
        
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['delete'], url_path='members/(?P<user_id>[^/.]+)')
    def remove_member(self, request, pk=None, user_id=None, **kwargs):
        """Remove a member from the team."""
        team = self.get_object()
        if not self._can_manage_team(request.user, team):
            raise PermissionDenied(
                'Workspace admin or team lead required to manage members.',
            )
        try:
            membership = TeamMembership.objects.get(team=team, user_id=user_id, is_active=True)
            if (
                membership.role == 'lead'
                and not self._is_workspace_admin(request.user, team.workspace)
                and str(membership.user_id) != str(request.user.id)
            ):
                raise PermissionDenied(
                    'Only a workspace admin can remove another team lead.',
                )
            membership.is_active = False
            membership.save()
            return Response({'message': 'Member removed successfully'}, status=status.HTTP_200_OK)
        except TeamMembership.DoesNotExist:
            return Response(
                {'error': 'Member not found in team'},
                status=status.HTTP_404_NOT_FOUND
            )

