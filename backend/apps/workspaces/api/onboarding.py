from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.utils import timezone
from apps.workspaces.serializers.workspace_serializers import WorkspaceSerializer
from apps.workspaces.models import WorkspaceMembership

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_company_view(request):
    """Create a new workspace/company."""
    serializer = WorkspaceSerializer(data=request.data)
    if serializer.is_valid():
        workspace = serializer.save(owner=request.user)
        # Add creator as admin
        WorkspaceMembership.objects.create(
            user=request.user,
            workspace=workspace,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
