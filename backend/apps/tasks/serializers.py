from rest_framework import serializers
from .models import Task, TaskGroup
from apps.users.serializers.user_serializers import UserSerializer

class TaskGroupSerializer(serializers.ModelSerializer):
    class Meta:
        model = TaskGroup
        fields = [
            'id', 'module_type', 'module_id', 'event', 'workspace', 
            'title', 'description', 'order', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'event', 'workspace', 'created_at', 'updated_at']

class TaskSerializer(serializers.ModelSerializer):
    assignee_data = UserSerializer(source='assignee', read_only=True)
    created_by_data = UserSerializer(source='created_by', read_only=True)
    group_data = TaskGroupSerializer(source='group', read_only=True)
    
    class Meta:
        model = Task
        fields = [
            'id', 'module_type', 'module_id', 'event', 'workspace', 'group', 'group_data', 
            'title', 'description', 'assignee', 'assignee_data', 'created_by', 'created_by_data',
            'due_date', 'priority', 'status', 'depends_on', 
            'template_item_id', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'event', 'workspace', 'created_by', 'created_at', 'updated_at']

    def validate(self, data):
        # Create: require module context in the payload. Updates: inherit from the instance.
        if self.instance is None:
            if 'module_type' not in data or 'module_id' not in data:
                raise serializers.ValidationError(
                    "module_type and module_id are required."
                )
        return data
