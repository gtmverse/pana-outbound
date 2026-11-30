from rest_framework import viewsets, permissions
from common.mixins import WorkspaceAdminWriteMixin
from .models import CustomField
from .serializers import CustomFieldSerializer

class CustomFieldViewSet(WorkspaceAdminWriteMixin, viewsets.ModelViewSet):
    serializer_class = CustomFieldSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        category = self.request.query_params.get('category')
        
        queryset = CustomField.objects.filter(workspace_id=workspace_id)
        if category:
            queryset = queryset.filter(category=category)
        
        return queryset

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        serializer.save(workspace_id=workspace_id)
