from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.serializers import WorkspaceSerializer
from apps.workspaces.currency_utils import sync_base_currency_flags


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def workspace_settings_view(request, workspace_id):
    """
    Get or update workspace settings.
    Only workspace admins can update settings.
    """
    try:
        # Check if user has access to this workspace
        membership = WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True
        ).first()
        
        if not membership:
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        workspace = Workspace.objects.get(id=workspace_id)
        
        if request.method == 'GET':
            serializer = WorkspaceSerializer(workspace)
            return Response(serializer.data, status=status.HTTP_200_OK)
        
        elif request.method == 'PATCH':
            # Only admins can update workspace settings
            if membership.role != 'admin':
                return Response(
                    {'error': 'Only workspace admins can update settings'},
                    status=status.HTTP_403_FORBIDDEN
                )
            
            if 'name' in request.data:
                new_name = (request.data.get('name') or '').strip()
                if not new_name:
                    return Response(
                        {'error': 'Workspace name cannot be empty'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
            
            # Update workspace
            serializer = WorkspaceSerializer(workspace, data=request.data, partial=True)
            if serializer.is_valid():
                ws = serializer.save()
                if 'currency' in serializer.validated_data:
                    sync_base_currency_flags(ws)
                    ws.refresh_from_db()
                return Response(WorkspaceSerializer(ws).data, status=status.HTTP_200_OK)
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    except Workspace.DoesNotExist:
        return Response(
            {'error': 'Workspace not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    except Exception as e:
        return Response(
            {'error': str(e)},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )
