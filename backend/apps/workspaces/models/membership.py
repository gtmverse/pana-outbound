import uuid
from django.db import models
from django.conf import settings
from .workspace import Workspace

class WorkspaceMembership(models.Model):
    """Workspace membership with roles."""
    ROLE_CHOICES = [
        ('admin', 'Admin'),
        ('event_manager', 'Event Manager'),
        ('sales_rep', 'Sales Rep'),
        ('finance', 'Finance'),
        ('viewer', 'Viewer'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE, related_name='memberships')
    # User can be null for pending invitations (non-registered users)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, 
        on_delete=models.CASCADE, 
        related_name='memberships',
        null=True,
        blank=True
    )
    
    role = models.CharField(max_length=100, default='viewer')
    
    # Invite tracking
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='sent_invites'
    )
    invite_token = models.UUIDField(null=True, blank=True, unique=True)
    # Email for pending invitations where user doesn't exist yet
    invited_email = models.EmailField(null=True, blank=True)
    
    is_active = models.BooleanField(default=True)

    # Timestamp when user actually joined the workspace (accepted invitation or created workspace)
    joined_at = models.DateTimeField(null=True, blank=True)

    # Per-user, per-workspace UI (table views, etc.) — see member ui-preferences API
    ui_preferences = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'workspace_memberships'
        ordering = ['-created_at']
        # Updated constraint: user+workspace OR invited_email+workspace should be unique
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'workspace'],
                condition=models.Q(user__isnull=False),
                name='unique_user_workspace'
            ),
            models.UniqueConstraint(
                fields=['invited_email', 'workspace'],
                condition=models.Q(invited_email__isnull=False),
                name='unique_invited_email_workspace'
            ),
        ]

    def __str__(self):
        if self.user:
            return f"{self.user} in {self.workspace} as {self.role}"
        return f"{self.invited_email} (pending) in {self.workspace} as {self.role}"
    
    @property
    def display_email(self):
        """Get the email - either from user or invited_email."""
        if self.user:
            return self.user.email
        return self.invited_email
    
    @property
    def display_name(self):
        """Get the display name - either from user or email prefix."""
        if self.user:
            return self.user.name or self.user.email
        if self.invited_email:
            return self.invited_email.split('@')[0]
        return "Unknown"
    
    @property
    def is_pending(self):
        """Check if this is a pending invitation."""
        return self.invite_token is not None and not self.is_active
