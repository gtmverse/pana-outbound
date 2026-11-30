import uuid
from django.db import models
from apps.users.models import User


class CalendarConnection(models.Model):
    """Calendar integrations connected during onboarding."""
    
    CALENDAR_CHOICES = [
        ('google', 'Google Calendar'),
        ('outlook', 'Outlook Calendar'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # User relationship
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='calendar_connection')
    
    # Calendar provider
    provider = models.CharField(max_length=50, choices=CALENDAR_CHOICES)
    
    # OAuth tokens
    access_token = models.TextField()
    refresh_token = models.TextField(blank=True, null=True)
    token_expiry = models.DateTimeField(blank=True, null=True)
    
    # Calendar info
    calendar_id = models.CharField(max_length=255, blank=True, null=True)
    calendar_email = models.EmailField(blank=True, null=True)
    
    # Status
    is_connected = models.BooleanField(default=True)
    
    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'onboarding_calendar_connections'
        ordering = ['-created_at']
    
    def __str__(self):
        return f"{self.user.email} - {self.provider}"
