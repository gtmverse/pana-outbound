from rest_framework import viewsets, status, filters, permissions
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
import django_filters
from django.db import models
from common.mixins import WorkspaceModulePermissionMixin
from apps.tasks.models import Task, TaskGroup
from apps.tasks.serializers import TaskSerializer, TaskGroupSerializer
from django_filters.rest_framework import DjangoFilterBackend

class TaskGroupViewSet(WorkspaceModulePermissionMixin, viewsets.ModelViewSet):
    permission_scope_module = 'tasks'
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = TaskGroupSerializer
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['event', 'workspace']
    search_fields = ['title', 'description']
    ordering_fields = ['order', 'created_at']

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        event_id = self.kwargs.get('event_id')
        lead_id = self.kwargs.get('lead_id')
        
        queryset = TaskGroup.objects.filter(workspace_id=workspace_id)
        
        # Filter by module type and module id
        if event_id:
            # For events, filter by module_type='event' and module_id=event_id
            queryset = queryset.filter(
                models.Q(module_type='event', module_id=event_id) |
                models.Q(event_id=event_id, module_type__isnull=True)  # Legacy support
            )
        elif lead_id:
            # For leads, filter by module_type='lead' and module_id=lead_id
            queryset = queryset.filter(module_type='lead', module_id=lead_id)
        
        return queryset

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        event_id = self.kwargs.get('event_id')
        lead_id = self.kwargs.get('lead_id')
        
        # Determine module_type and module_id
        module_type = self.request.data.get('module_type')
        module_id = self.request.data.get('module_id')
        
        # If module info not provided, infer from URL parameters
        if not module_type or not module_id:
            if lead_id:
                module_type = 'lead'
                module_id = lead_id
                # Get event from lead for the event field (for backward compatibility)
                if not event_id:
                    from apps.leads.models.lead import Lead
                    try:
                        lead = Lead.objects.get(id=lead_id)
                        event_id = lead.event_id
                    except Lead.DoesNotExist:
                        pass
            elif event_id:
                module_type = 'event'
                module_id = event_id
        
        serializer.save(
            workspace_id=workspace_id,
            event_id=event_id,
            module_type=module_type,
            module_id=module_id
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
        workspace_id = self.kwargs.get('workspace_id')
        event_id = self.kwargs.get('event_id')
        lead_id = self.kwargs.get('lead_id')
        
        queryset = Task.objects.filter(workspace_id=workspace_id)
        
        # If event_id is provided, filter by event (legacy support) or module
        if event_id:
            queryset = queryset.filter(
                models.Q(event_id=event_id) | 
                models.Q(module_type='event', module_id=event_id)
            )
        # If lead_id is provided, filter by lead module
        elif lead_id:
            queryset = queryset.filter(module_type='lead', module_id=lead_id)
        
        return queryset

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        event_id = self.kwargs.get('event_id')
        lead_id = self.kwargs.get('lead_id')
        
        module_type = self.request.data.get('module_type')
        module_id = self.request.data.get('module_id')
        
        if not module_type or not module_id:
            if lead_id:
                module_type = 'lead'
                module_id = lead_id
                if not event_id:
                    from apps.leads.models.lead import Lead
                    try:
                        lead = Lead.objects.get(id=lead_id)
                        event_id = lead.event_id
                    except Lead.DoesNotExist:
                        pass
            elif event_id:
                module_type = 'event'
                module_id = event_id
        
        task = serializer.save(
            workspace_id=workspace_id,
            event_id=event_id,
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
                    'target_url': f'/events/{workspace_id}/tasks?taskId={task.id}',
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
                    'target_url': f'/events/{workspace_id}/tasks?taskId={task.id}',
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
                    'target_url': f'/events/{workspace_id}/tasks?taskId={task.id}',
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
        workspace_id = self.kwargs.get('workspace_id')
        event_id = self.kwargs.get('event_id')
        serializer.save(
            workspace_id=workspace_id,
            event_id=event_id,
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
