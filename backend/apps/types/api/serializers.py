# event-management/backend/apps/types/api/serializers.py
from rest_framework import serializers
from apps.types.models import EventType, EventSubType
from django.db.models import Q

class EventSubTypeSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    event_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = EventSubType
        fields = [
            'subtype_id', 'name', 'description',
            'metadata', 'is_system_default', 'is_active', 'created_by', 'created_by_name',
            'event_count',
            'created_at', 'updated_at'
        ]

        read_only_fields = [
            'subtype_id',
            'created_at',
            'updated_at',
            'event_count',
        ]

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None

class EventTypeSerializer(serializers.ModelSerializer):
    workspace_name = serializers.CharField(source='workspace.name', read_only=True)
    workspace = serializers.UUIDField(read_only=True)
    created_by_name = serializers.SerializerMethodField()

    subtypes = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=EventSubType.objects.filter(is_active=True),
        required=False
    )

    subtypes_data = EventSubTypeSerializer(
        source='subtypes',
        many=True,
        read_only=True
    )
    event_count = serializers.IntegerField(read_only=True, default=0)
    
    class Meta:
        model = EventType
        fields = [
            'type_id', 'name', 'description',
            'workspace', 'workspace_name', 'metadata', 'is_system_default', 'is_active',
            'created_by', 'created_by_name', 'subtypes', 'subtypes_data',
            'event_count',
            'created_at', 'updated_at'
        ]
        read_only_fields = ['type_id', 'workspace', 'created_by', 'created_at', 'updated_at', 'event_count']
    
    def validate(self, attrs):
        name = attrs.get("name", getattr(self.instance, "name", None))
        workspace_id = self.context['view'].kwargs.get('workspace_id')
        
        if name and workspace_id:
            queryset = EventType.objects.filter(name=name).filter(
                Q(workspace_id=workspace_id) | Q(is_system_default=True)
            )
            if self.instance:
                queryset = queryset.exclude(pk=self.instance.pk)
            if queryset.exists():
                from rest_framework.exceptions import APIException
                from rest_framework import status
                
                class Conflict(APIException):
                    status_code = status.HTTP_409_CONFLICT
                    default_detail = 'An event type with this name already exists in this workspace.'
                    default_code = 'conflict'
                
                raise Conflict()
        
        return attrs

    def validate_subtypes(self, value):

        workspace_id = self.context['view'].kwargs.get(
            'workspace_id'
        )

        invalid_subtypes = [
            subtype for subtype in value
            if subtype.workspace_id and str(subtype.workspace_id) != str(workspace_id)
        ]

        if invalid_subtypes:
            raise serializers.ValidationError(
                "Invalid subtypes selected."
            )

        return value

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None


