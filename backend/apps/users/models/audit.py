import uuid
from django.db import models
from .user import User

class AuthAudit(models.Model):
    """Audit log for authentication events."""
    EVENT_TYPES = [
        ('login', 'Login'),
        ('logout', 'Logout'),
        ('login_failed', 'Login Failed'),
        ('otp_sent', 'OTP Sent'),
        ('otp_verified', 'OTP Verified'),
        ('otp_failed', 'OTP Failed'),
        ('password_reset_requested', 'Password Reset Requested'),
        ('password_reset_completed', 'Password Reset Completed'),
        ('invite_sent', 'Invite Sent'),
        ('invite_accepted', 'Invite Accepted'),
        ('token_refreshed', 'Token Refreshed'),
        ('oauth_connected', 'OAuth Connected'),
        ('oauth_disconnected', 'OAuth Disconnected'),
        ('account_deletion_initiated', 'Account Deletion Initiated'),
        ('account_deletion_cancelled', 'Account Deletion Cancelled'),
        ('account_deleted', 'Account Deleted'),
        ('workspace_deleted', 'Workspace Deleted'),
        ('workspace_deletion_scheduled', 'Workspace Deletion Scheduled'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='auth_audits')
    event_type = models.CharField(max_length=50, choices=EVENT_TYPES)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True, null=True)
    meta = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'auth_audits'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', 'event_type']),
            models.Index(fields=['created_at']),
        ]

    def __str__(self):
        return f"{self.event_type} - {self.user.email if self.user else 'Anonymous'} - {self.created_at}"
