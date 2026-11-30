import uuid
from django.db import models
from django.conf import settings
from apps.workspaces.models import Workspace


class Role(models.Model):
    """Role model for defining permissions within a workspace."""
    role_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, null=True)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='roles'
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_roles'
    )
    permissions = models.JSONField(default=dict, blank=True)  # Permission structure
    is_system_role = models.BooleanField(default=False)  # Can't delete system roles
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'roles'
        ordering = ['-created_at']
        unique_together = [['name', 'workspace']]  # Unique name per workspace

    def __str__(self):
        return f"{self.name} ({self.workspace.name})"

