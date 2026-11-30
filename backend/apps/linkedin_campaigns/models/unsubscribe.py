import uuid

from django.db import models

from apps.workspaces.models import Workspace


class LinkedInUnsubscribe(models.Model):
    """Opt-out registry for LinkedIn outreach."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_unsubscribes',
    )
    linkedin_url = models.URLField(max_length=500, db_index=True)
    unsubscribed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'linkedin_unsubscribes'
        constraints = [
            models.UniqueConstraint(
                fields=['workspace', 'linkedin_url'],
                name='unique_workspace_linkedin_unsubscribe',
            ),
        ]

    def __str__(self):
        return f'{self.linkedin_url} unsubscribed in workspace {self.workspace_id}'
