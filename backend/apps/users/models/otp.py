import uuid
from django.db import models
from django.utils import timezone
from .user import User

class OTP(models.Model):
    """One-time password for email OTP login and account deletion."""

    PURPOSE_AUTH = 'auth'
    PURPOSE_ACCOUNT_DELETION = 'account_deletion'
    PURPOSE_CHOICES = [
        (PURPOSE_AUTH, 'Auth'),
        (PURPOSE_ACCOUNT_DELETION, 'Account deletion'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, null=True, blank=True, related_name='otps')
    email = models.EmailField(db_index=True)
    purpose = models.CharField(max_length=32, choices=PURPOSE_CHOICES, default=PURPOSE_AUTH)
    code = models.CharField(max_length=128)
    expires_at = models.DateTimeField()
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'otps'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['email', 'used']),
        ]

    def __str__(self):
        return f"OTP for {self.email} - {self.code}"

    def is_valid(self):
        """Check if OTP is valid (not used and not expired)."""
        return not self.used and timezone.now() < self.expires_at

    def check_code(self, raw_code):
        """Compare plain code with hashed code."""
        from django.contrib.auth.hashers import check_password
        return check_password(raw_code, self.code)
