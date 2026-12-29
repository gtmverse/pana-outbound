import uuid

from django.conf import settings
from django.db import models

from apps.workspaces.models import Workspace


class UnsubscribeSource(models.TextChoices):
    LINK = 'link', 'Unsubscribe Link'
    MANUAL = 'manual', 'Manual'
    BOUNCE = 'bounce', 'Bounce'
    REPLY = 'reply', 'Asked in a reply'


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
    # The email they unsubscribed from (segment, step, lead), when known.
    send_log = models.ForeignKey(
        'email_campaigns.EmailSendLog',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='unsubscribes',
    )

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


class ExclusionKind(models.TextChoices):
    EMAIL = 'email', 'Email'
    DOMAIN = 'domain', 'Domain'


class ExclusionSource(models.TextChoices):
    UPLOAD = 'upload', 'Uploaded list'
    MANUAL = 'manual', 'Added by hand'


class EmailExclusion(models.Model):
    """Workspace "do not contact" list: people (email) or whole companies
    (domain) the team must never reach, e.g. customers or competitors.

    Unlike an unsubscribe, the person did not ask: the workspace decided.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='email_exclusions',
    )
    kind = models.CharField(max_length=8, choices=ExclusionKind.choices)
    value = models.CharField(max_length=254)  # lowercased email or bare domain
    source = models.CharField(
        max_length=16,
        choices=ExclusionSource.choices,
        default=ExclusionSource.UPLOAD,
    )
    list_name = models.CharField(max_length=255, blank=True, default='')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'email_exclusions'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['workspace', 'kind', 'value'],
                name='email_exclusion_unique_value',
            ),
        ]

    def __str__(self):
        return f'{self.value} excluded in {self.workspace_id}'
