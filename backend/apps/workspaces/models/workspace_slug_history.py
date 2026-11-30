import uuid

from django.db import models


class WorkspaceSlugHistory(models.Model):
    """Previous workspace subdomains — used for 301 redirects after renames."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="slug_history",
    )
    old_slug = models.SlugField(max_length=48, unique=True, db_index=True)
    changed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "workspace_slug_history"
        ordering = ["-changed_at"]

    def __str__(self):
        return f"{self.old_slug} → {self.workspace_id}"
