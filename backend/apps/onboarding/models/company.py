import uuid
from django.db import models
from apps.users.models import User


class Company(models.Model):
    """Company model for workspace creation during onboarding."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # Basic company info
    name = models.CharField(max_length=255)
    industry = models.CharField(max_length=100, blank=True, null=True)
    website = models.URLField(blank=True, null=True)
    logo = models.URLField(blank=True, null=True)
    description = models.TextField(blank=True, null=True)
    
    # First user who created the company
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='companies_created',
    )
    
    # Status
    is_active = models.BooleanField(default=True)
    
    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'onboarding_companies'
        ordering = ['-created_at']
        verbose_name_plural = 'Companies'
    
    def __str__(self):
        return self.name
