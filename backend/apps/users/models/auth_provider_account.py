import uuid

from django.db import models

from apps.users.models.user import User


class AuthProviderAccount(models.Model):
    """Links a user to an external identity provider (Google sub, etc.)."""

    PROVIDER_GOOGLE = 'google'

    PROVIDER_CHOICES = [
        (PROVIDER_GOOGLE, 'Google'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='auth_provider_accounts',
    )
    provider = models.CharField(max_length=32, choices=PROVIDER_CHOICES)
    provider_account_id = models.CharField(
        max_length=255,
        help_text='Provider-specific stable user id (e.g. Google "sub").',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'auth_provider_accounts'
        constraints = [
            models.UniqueConstraint(
                fields=['provider', 'provider_account_id'],
                name='uniq_auth_provider_account',
            ),
        ]
        indexes = [
            models.Index(fields=['user', 'provider'], name='auth_prov_user_prov_idx'),
        ]

    def __str__(self):
        return f'{self.provider}:{self.provider_account_id} → {self.user.email}'
