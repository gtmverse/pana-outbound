import uuid

from django.conf import settings
from django.db import models


class PlatformAdminRole(models.TextChoices):
    VIEWER = "viewer", "Viewer"
    EDITOR = "editor", "Editor"
    ADMIN = "admin", "Admin"


ROLE_RANK = {
    PlatformAdminRole.VIEWER: 1,
    PlatformAdminRole.EDITOR: 2,
    PlatformAdminRole.ADMIN: 3,
}


class PlatformAdmin(models.Model):
    """
    Grants access to the in-app platform portal (event directory, portal admins).
    Does not grant Django admin, is_superuser, or workspace-wide bypass.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="platform_admin",
    )
    role = models.CharField(
        max_length=20,
        choices=PlatformAdminRole.choices,
        default=PlatformAdminRole.EDITOR,
    )
    is_active = models.BooleanField(default=True)
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="platform_admins_granted",
    )
    granted_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "platform_admins"
        ordering = ["-granted_at"]

    def __str__(self):
        return f"{self.user.email} ({self.role})"
