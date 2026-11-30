import uuid

from django.conf import settings
from django.db import models


class AccountClosureFeedback(models.Model):
    """Why a user deleted their account (Olai close-account flow)."""

    class Reason(models.TextChoices):
        NOT_USING = 'not_using', "I'm not using it enough"
        MISSING_FEATURE = 'missing_feature', "It's missing something I need"
        TOO_HARD = 'too_hard', "It's too hard to use"
        SWITCHING = 'switching', "I'm switching to another app"
        OTHER = 'other', 'Something else'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Kept after the user row is scrubbed so churn reasons stay reportable.
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='account_closure_feedback',
    )
    email = models.EmailField(blank=True, default='')
    plan_tier = models.CharField(max_length=64, blank=True, default='')
    workspace_ids = models.JSONField(default=list, blank=True)
    reason = models.CharField(max_length=32, choices=Reason.choices, blank=True, default='')
    detail = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'users_account_closure_feedback'
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.email or self.user_id}: {self.reason or "no reason"}'
