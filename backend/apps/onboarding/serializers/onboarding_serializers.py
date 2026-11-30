# event-management/backend/apps/onboarding/serializers/onboarding_serializers.py
from rest_framework import serializers
from apps.onboarding.models import OnboardingSession


class OnboardingSessionSerializer(serializers.ModelSerializer):
    """Serializer for unified OnboardingSession model - returns all onboarding data."""
    
    user_email = serializers.CharField(source='user.email', read_only=True)
    progress_percentage = serializers.SerializerMethodField()
    
    class Meta:
        model = OnboardingSession
        fields = [
            'id',
            'user_email',
            'current_step',
            'is_completed',
            'progress_percentage',
            # Company
            'company_name',
            'company_industry',
            'company_website',
            'company_logo',
            # 'company_description',
            'company_sizes',
            'target_region',
            # Ideal Customer
            'target_roles',
            'target_company_sizes',
            # Goals
            'primary_goals',
            'average_deal_size',
            'event_budget',
            'company_created_at',
            # Profile
            'full_name',
            'role',
            'job_title',
            'bio',
            'photo',
            'profile_completed_at',
            # Calendar
            'calendar_provider',
            'calendar_id',
            'calendar_email',
            'calendar_is_connected',
            'calendar_connected_at',
            # Invitations
            'team_invitations',
            'team_invitations_sent_at',
            # Timestamps
            'created_at',
            'updated_at',
            'completed_at',
        ]
        read_only_fields = ['id', 'user_email', 'created_at', 'updated_at', 'completed_at']
    
    def get_progress_percentage(self, obj):
        """Calculate onboarding progress percentage."""
        return round(obj.onboarding_progress, 2)


class OnboardingSummarySerializer(serializers.Serializer):
    """Serializer for complete onboarding summary with nested structure."""
    
    id = serializers.UUIDField()
    user_id = serializers.UUIDField()
    user_email = serializers.EmailField()
    current_step = serializers.CharField()
    is_completed = serializers.BooleanField()
    progress_percentage = serializers.FloatField()
    
    company = serializers.DictField()
    icp = serializers.DictField()
    goals = serializers.DictField()
    profile = serializers.DictField()
    calendar = serializers.DictField()
    team_invitations = serializers.ListField()
    timestamps = serializers.DictField()

