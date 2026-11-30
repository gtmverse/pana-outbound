import uuid
from django.db import models
from apps.users.models import User
from .company import Company


class PersonalProfile(models.Model):
    """Personal profile information for onboarding users."""
    
    ROLE_CHOICES = [
        ('founder', 'Founder'),
        ('ceo', 'CEO'),
        ('manager', 'Manager'),
        ('team_lead', 'Team Lead'),
        ('employee', 'Employee'),
        ('other', 'Other'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # User relationship
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='personal_profile')
    
    # Company relationship (the company they created/joined)
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='profiles')
    
    # Profile information
    full_name = models.CharField(max_length=255)
    role = models.CharField(max_length=50, choices=ROLE_CHOICES)
    bio = models.TextField(blank=True, null=True)
    photo = models.ImageField(upload_to='profile_photos/', blank=True, null=True)
    
    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'onboarding_personal_profiles'
        ordering = ['-created_at']
    
    def __str__(self):
        return f"{self.full_name} - {self.company.name}"
