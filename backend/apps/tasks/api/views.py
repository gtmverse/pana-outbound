from rest_framework import viewsets, status, filters, permissions
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
import django_filters
from common.mixins import WorkspaceModulePermissionMixin
from apps.tasks.models import Task, TaskGroup
from apps.tasks.serializers import TaskSerializer, TaskGroupSerializer
from django_filters.rest_framework import DjangoFilterBackend


def _scope_queryset(queryset, kwargs, request):
    """Limit to one lead (nested route) or to ?module_type=&module_id= when given."""
    lead_id = kwargs.get('lead_id')
    if lead_id:
        return queryset.filter(module_type='lead', module_id=lead_id)
    module_type = request.query_params.get('module_type')
    module_id = request.query_params.get('module_id')
    if module_type:
        queryset = queryset.filter(module_type=module_type)
    if module_id:
        queryset = queryset.filter(module_id=module_id)
    return queryset


def _module_from_request(kwargs, request):
    """module_type/module_id from the payload, else from the nested lead route."""
    module_type = request.data.get('module_type') if hasattr(request.data, 'get') else None
    module_id = request.data.get('module_id') if hasattr(request.data, 'get') else None
    lead_id = kwargs.get('lead_id')
    if (not module_type or not module_id) and lead_id:
        module_type, module_id = 'lead', lead_id
    return module_type, module_id

class TaskGroupViewSet(WorkspaceModulePermissionMixin, viewsets.ModelViewSet):
    permission_scope_module = 'tasks'
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = TaskGroupSerializer
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['workspace', 'module_type', 'module_id']
    search_fields = ['title', 'description']
    ordering_fields = ['order', 'created_at']

    def get_queryset(self):
        return _scope_queryset(
            TaskGroup.objects.filter(workspace_id=self.kwargs.get('workspace_id')),
            self.kwargs,
            self.request,
        )

    def perform_create(self, serializer):
        module_type, module_id = _module_from_request(self.kwargs, self.request)
        serializer.save(
            workspace_id=self.kwargs.get('workspace_id'),
            module_type=module_type,
            module_id=module_id,
        )

class TaskFilter(django_filters.FilterSet):
    status_not = django_filters.CharFilter(field_name='status', exclude=True)
    priority_not = django_filters.CharFilter(field_name='priority', exclude=True)
    assignee_not = django_filters.UUIDFilter(field_name='assignee', exclude=True)

    class Meta:
        model = Task
        fields = {
            'status': ['exact'],
            'priority': ['exact'],
            'assignee': ['exact'],
            'due_date': ['exact', 'lte', 'gte'],
        }

class TaskViewSet(WorkspaceModulePermissionMixin, viewsets.ModelViewSet):
    permission_scope_module = 'tasks'
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = TaskSerializer
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_class = TaskFilter
    search_fields = ['title', 'description']
    ordering_fields = ['due_date', 'priority', 'created_at', 'title', 'status', 'assignee']

    def get_queryset(self):
        return _scope_queryset(
            Task.objects.filter(workspace_id=self.kwargs.get('workspace_id')),
            self.kwargs,
            self.request,
        )

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        module_type, module_id = _module_from_request(self.kwargs, self.request)

        task = serializer.save(
            workspace_id=workspace_id,
            module_type=module_type,
            module_id=module_id,
            created_by=self.request.user
        )

        if task.assignee_id:
            from apps.notifications.emitters import emit_notification_event
            emit_notification_event(
                workspace_id=workspace_id,
                event_type='task.assigned',
                payload={
                    'task_id': str(task.id),
                    'assignee_id': str(task.assignee_id),
                    'actor_id': str(self.request.user.id),
                    'target_url': f'/w/{workspace_id}/tasks?taskId={task.id}',
                },
            )

    def perform_update(self, serializer):
        old_instance = self.get_object()
        old_assignee = old_instance.assignee_id
        old_status = old_instance.status
        task = serializer.save()

        from apps.notifications.emitters import emit_notification_event
        workspace_id = self.kwargs.get('workspace_id')

        if task.assignee_id and str(task.assignee_id) != str(old_assignee or ''):
            emit_notification_event(
                workspace_id=workspace_id,
                event_type='task.assigned',
                payload={
                    'task_id': str(task.id),
                    'assignee_id': str(task.assignee_id),
                    'actor_id': str(self.request.user.id),
                    'target_url': f'/w/{workspace_id}/tasks?taskId={task.id}',
                },
            )

        if task.status != old_status:
            emit_notification_event(
                workspace_id=workspace_id,
                event_type='task.status_changed',
                payload={
                    'task_id': str(task.id),
                    'new_status': task.status,
                    'old_status': old_status,
                    'actor_id': str(self.request.user.id),
                    'target_url': f'/w/{workspace_id}/tasks?taskId={task.id}',
                },
            )

    def create(self, request, *args, **kwargs):
        # Support for bulk creation if data is a list
        if isinstance(request.data, list):
            serializer = self.get_serializer(data=request.data, many=True)
            serializer.is_valid(raise_exception=True)
            self.perform_bulk_create(serializer)
            headers = self.get_success_headers(serializer.data)
            return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)
        return super().create(request, *args, **kwargs)

    def perform_bulk_create(self, serializer):
        serializer.save(
            workspace_id=self.kwargs.get('workspace_id'),
            created_by=self.request.user
        )
    @action(detail=False, methods=['post'])
    def bulk_delete(self, request, *args, **kwargs):
        task_ids = request.data.get('task_ids', [])
        if not task_ids:
            return Response({"error": "No task IDs provided."}, status=status.HTTP_400_BAD_REQUEST)
        
        tasks_to_delete = self.get_queryset().filter(id__in=task_ids)
        count = tasks_to_delete.count()
        tasks_to_delete.delete()
        
        return Response({"message": f"Successfully deleted {count} tasks."}, status=status.HTTP_200_OK)

    @action(detail=False, methods=['patch'])
    def bulk_update(self, request, *args, **kwargs):
        task_ids = request.data.get('task_ids', [])
        updates = request.data.get('updates', {})
        
        if not task_ids:
            return Response({"error": "No task IDs provided."}, status=status.HTTP_400_BAD_REQUEST)
        if not updates:
            return Response({"error": "No updates provided."}, status=status.HTTP_400_BAD_REQUEST)

        # Basic validation for updates (optional but good)
        allowed_fields = ['status', 'priority', 'group', 'assignee', 'due_date']
        final_updates = {k: v for k, v in updates.items() if k in allowed_fields}
        
        if not final_updates:
            return Response({"error": "No valid fields to update."}, status=status.HTTP_400_BAD_REQUEST)

        updated_count = self.get_queryset().filter(id__in=task_ids).update(**final_updates)
        
        return Response({"message": f"Successfully updated {updated_count} tasks."}, status=status.HTTP_200_OK)
