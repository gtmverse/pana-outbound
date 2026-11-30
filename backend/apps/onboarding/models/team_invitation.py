import uuid
from django.db import models
from apps.users.models import User
from .company import Company


class TeamInvitation(models.Model):
    """Team member invitations sent during onboarding."""
    
    INVITATION_STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('accepted', 'Accepted'),
        ('rejected', 'Rejected'),
        ('expired', 'Expired'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # Company relationship
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='team_invitations')
    
    # Invited by
    invited_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='invitations_sent')
    
    # Invitee info
    invitee_email = models.EmailField()
    invitee_name = models.CharField(max_length=255, blank=True, null=True)
    invitee_role = models.CharField(max_length=50, blank=True, null=True)
    
    # User who accepted (if applicable)
    accepted_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='invitations_received')
    
    # Invitation token for email link
    token = models.CharField(max_length=255, unique=True)
    
    # Status
    status = models.CharField(max_length=20, choices=INVITATION_STATUS_CHOICES, default='pending')
    
    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    expires_at = models.DateTimeField()
    
    class Meta:
        db_table = 'onboarding_team_invitations'
        ordering = ['-created_at']
        unique_together = [('company', 'invitee_email')]
    
    def __str__(self):
        return f"{self.invitee_email} - {self.company.name} ({self.status})"
