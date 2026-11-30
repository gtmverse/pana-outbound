import uuid

from django.db import models

from apps.workspaces.models import Workspace


class UnsubscribeSource(models.TextChoices):
    LINK = 'link', 'Unsubscribe Link'
    MANUAL = 'manual', 'Manual'
    BOUNCE = 'bounce', 'Bounce'


class EmailUnsubscribe(models.Model):
    """Workspace-scoped email unsubscribe list."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='email_unsubscribes',
    )
    email = models.EmailField()
    source = models.CharField(
        max_length=32,
        choices=UnsubscribeSource.choices,
        default=UnsubscribeSource.LINK,
    )
    unsubscribed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'email_unsubscribes'
        unique_together = [('workspace', 'email')]
        indexes = [
            models.Index(fields=['workspace', 'email'], name='email_unsub_ws_email_idx'),
        ]

    def __str__(self):
        return f'{self.email} unsubscribed from {self.workspace_id}'

    @classmethod
    def normalize_email(cls, email: str) -> str:
        return (email or '').strip().lower()
