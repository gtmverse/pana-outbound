import uuid
from django.db import models
from django.utils import timezone
from apps.users.models import User


class OnboardingSession(models.Model):
    """
    Unified Onboarding model that contains all onboarding data.
    Single model approach to avoid multiple API calls and N+1 problems.
    """
    
    ONBOARDING_STEP_CHOICES = [
        ('company_created', 'Company Created'),
        ('profile_completed', 'Profile Completed'),
        ('calendar_connected', 'Calendar Connected'),
        ('team_invited', 'Team Invited'),
        ('completed', 'Completed'),
    ]
    
    ROLE_CHOICES = [
        ('founder', 'Founder'),
        ('ceo', 'CEO'),
        ('manager', 'Manager'),
        ('team_lead', 'Team Lead'),
        ('employee', 'Employee'),
        ('other', 'Other'),
    ]
    
    CALENDAR_CHOICES = [
        ('google', 'Google Calendar'),
        ('outlook', 'Outlook Calendar'),
    ]

    TARGET_REGION_CHOICES = [
        ('us', 'US'),
        ('europe', 'Europe'),
        ('global', 'Global'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # User relationship
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='onboarding_session')
    
    # ========== COMPANY INFO ==========
    company_name = models.CharField(max_length=255, blank=True, null=True)
    company_industry = models.CharField(max_length=100, blank=True, null=True)
    company_website = models.URLField(blank=True, null=True)
    company_logo = models.URLField(blank=True, null=True)
    company_description = models.TextField(blank=True, null=True)
    company_sizes = models.JSONField(default=list, blank=True)
    target_region = models.CharField(max_length=50, choices=TARGET_REGION_CHOICES, blank=True, null=True)
    company_created_at = models.DateTimeField(blank=True, null=True)

    # ========== IDEAL CUSTOMER PROFILE ==========
    target_roles = models.JSONField(default=list, blank=True)
    target_company_sizes = models.JSONField(default=list, blank=True)

    # ========== GOALS ==========
    primary_goals = models.JSONField(default=list, blank=True)
    average_deal_size = models.CharField(max_length=100, blank=True, null=True)
    event_budget = models.CharField(max_length=100, blank=True, null=True)
    
    # ========== PERSONAL PROFILE ==========
    full_name = models.CharField(max_length=255, blank=True, null=True)
    role = models.CharField(max_length=50, choices=ROLE_CHOICES, blank=True, null=True)
    job_title = models.CharField(max_length=255, blank=True, null=True)
    bio = models.TextField(blank=True, null=True)
    photo = models.URLField(blank=True, null=True)
    profile_completed_at = models.DateTimeField(blank=True, null=True)
    
    # ========== CALENDAR CONNECTION ==========
    calendar_provider = models.CharField(max_length=50, choices=CALENDAR_CHOICES, blank=True, null=True)
    calendar_access_token = models.TextField(blank=True, null=True)
    calendar_refresh_token = models.TextField(blank=True, null=True)
    calendar_token_expiry = models.DateTimeField(blank=True, null=True)
    calendar_id = models.CharField(max_length=255, blank=True, null=True)
    calendar_email = models.EmailField(blank=True, null=True)
    calendar_is_connected = models.BooleanField(default=False)
    calendar_connected_at = models.DateTimeField(blank=True, null=True)
    google_calendar_status = models.CharField(max_length=50, default='not_connected', blank=True, null=True)
    # Extra fields found in DB causing constraint errors
    google_calendar_connected_at = models.DateTimeField(blank=True, null=True)
    microsoft_calendar_status = models.CharField(max_length=50, blank=True, null=True, default='not_connected')
    microsoft_calendar_connected_at = models.DateTimeField(blank=True, null=True)
    
    # ========== TEAM INVITATIONS ==========
    # Store invitations as JSON for flexibility (or use separate related model if many)
    team_invitations = models.JSONField(
        default=list,
        blank=True,
        help_text='List of team invitations with email, name, role, token, status, expires_at'
    )
    team_invitations_sent_at = models.DateTimeField(blank=True, null=True)
    
    # ========== ONBOARDING STATUS ==========
    current_step = models.CharField(
        max_length=50,
        choices=ONBOARDING_STEP_CHOICES,
        default='company_created'
    )
    is_completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(blank=True, null=True)
    
    # ========== TIMESTAMPS ==========
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'onboarding_sessions'
        ordering = ['-created_at']
        verbose_name = 'Onboarding Session'
        verbose_name_plural = 'Onboarding Sessions'
    
    def __str__(self):
        return f"{self.user.email} - Onboarding ({'completed' if self.is_completed else 'in progress'})"
    
    @property
    def onboarding_progress(self):
        """
        Get onboarding completion status.
        Returns percentage completed.
        """
        steps = [
            bool(self.company_name),
            bool(self.full_name and self.job_title),
            self.calendar_is_connected,
            bool(self.team_invitations),
        ]
        completed = sum(steps)
        return (completed / len(steps) * 100) if steps else 0
    
    def get_summary(self):
        """
        Get complete onboarding data summary.
        """
        return {
            'id': str(self.id),
            'user_id': str(self.user.id),
            'user_email': self.user.email,
            'current_step': self.current_step,
            'is_completed': self.is_completed,
            'progress_percentage': self.onboarding_progress,
            'company': {
                'name': self.company_name,
                'industry': self.company_industry,
                'website': self.company_website,
                'logo': self.company_logo,
                'company_sizes': self.company_sizes,
                'created_at': self.company_created_at,
            },
            'icp': {
                'target_roles': self.target_roles,
                'target_company_sizes': self.target_company_sizes,
            },
            'goals': {
                'primary_goals': self.primary_goals,
                'average_deal_size': self.average_deal_size,
                'event_budget': self.event_budget,
                'target_region': self.target_region,
            },
            'profile': {
                'full_name': self.full_name,
                'role': self.role,
                'job_title': self.job_title,
                'bio': self.bio,
                'photo': self.photo,
                'completed_at': self.profile_completed_at,
            },
            'calendar': {
                'provider': self.calendar_provider,
                'calendar_id': self.calendar_id,
                'calendar_email': self.calendar_email,
                'is_connected': self.calendar_is_connected,
                'connected_at': self.calendar_connected_at,
            },
            'team_invitations': self.team_invitations,
            'timestamps': {
                'created_at': self.created_at,
                'updated_at': self.updated_at,
                'completed_at': self.completed_at,
            }
        }
