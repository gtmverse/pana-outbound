# event-management/backend/apps/tags/api/serializers.py
from rest_framework import serializers
from apps.tags.models import Tag
from django.db.models import Q

class TagSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    team_name = serializers.CharField(
        source='team.name', read_only=True, allow_null=True
    )

    class Meta:
        model = Tag
        fields = [
            'tag_id', 'title', 'description', 'color', 'workspace', 'team',
            'team_name', 'created_by', 'created_by_name', 'is_system_default', 'created_at',
        ]
        read_only_fields = ['tag_id', 'created_by', 'created_at', 'is_system_default']

    def validate(self, attrs):
        title = attrs.get('title')
        workspace_id = self.context['view'].kwargs.get('workspace_id')
        team = attrs.get('team')
        if team is None and self.instance:
            team = self.instance.team
        if team and workspace_id and str(team.workspace_id) != str(workspace_id):
            raise serializers.ValidationError(
                {'team': 'Sub-team must belong to this workspace.'}
            )
        
        if title and workspace_id:
            queryset = Tag.objects.filter(title=title).filter(
                Q(workspace_id=workspace_id) | Q(is_system_default=True, workspace__isnull=True)
            )
            if self.instance:
                queryset = queryset.exclude(pk=self.instance.pk)
            if queryset.exists():
                from rest_framework.exceptions import APIException
                from rest_framework import status
                
                class Conflict(APIException):
                    status_code = status.HTTP_409_CONFLICT
                    default_detail = 'A tag with this title already exists in this workspace.'
                    default_code = 'conflict'
                
                raise Conflict()
        
        return attrs

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None
