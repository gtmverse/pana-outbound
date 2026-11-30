from rest_framework import serializers
from apps.teams.models import Team, TeamMembership
from apps.users.serializers.user_serializers import UserSerializer


class TeamMembershipSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source='user.email', read_only=True)
    user_name = serializers.CharField(source='user.name', read_only=True)
    
    class Meta:
        model = TeamMembership
        fields = [
            'id', 'team', 'user', 'user_email', 'user_name',
            'role', 'joined_at', 'is_active'
        ]
        read_only_fields = ['id', 'joined_at']


class TeamSerializer(serializers.ModelSerializer):
    workspace_name = serializers.CharField(source='workspace.name', read_only=True)
    workspace = serializers.UUIDField(read_only=True)
    members = TeamMembershipSerializer(source='memberships', many=True, read_only=True)
    member_count = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    created_by_email = serializers.SerializerMethodField()
    
    class Meta:
        model = Team
        fields = [
            'team_id', 'name', 'description', 'workspace', 'workspace_name',
            'members', 'member_count', 'is_active',
            'created_by', 'created_by_name', 'created_by_email',
            'created_at', 'updated_at'
        ]
        read_only_fields = ['team_id', 'workspace', 'created_by', 'created_at', 'updated_at']
    
    def get_member_count(self, obj):
        return obj.memberships.filter(is_active=True).count()
    
    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None
    
    def get_created_by_email(self, obj):
        if obj.created_by:
            return obj.created_by.email
        return None


class TeamMemberAddSerializer(serializers.Serializer):
    """Serializer for adding members to a team."""
    user_id = serializers.UUIDField()
    role = serializers.ChoiceField(choices=TeamMembership.ROLE_CHOICES, default='member')

