import uuid

from django.conf import settings
from django.db import models


class IndividualFollowUp(models.Model):
    """One follow-up per contact for a workspace member. Does not write lead follow-up fields."""

    STATUS_TODO = "todo"
    STATUS_IN_PROGRESS = "in_progress"
    STATUS_COMPLETED = "completed"
    STATUS_BLOCKED = "blocked"
    STATUS_CANCELLED = "cancelled"
    STATUS_CHOICES = [
        (STATUS_TODO, "To-do"),
        (STATUS_IN_PROGRESS, "In-progress"),
        (STATUS_COMPLETED, "Completed"),
        (STATUS_BLOCKED, "Blocked"),
        (STATUS_CANCELLED, "Cancelled"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="individual_follow_ups",
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="individual_follow_ups",
    )
    contact = models.ForeignKey(
        "leads.Lead",
        on_delete=models.CASCADE,
        related_name="individual_follow_ups",
    )
    next_follow_up_at = models.DateTimeField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_TODO)
    notes = models.TextField(blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "individual_follow_ups"
        ordering = ["next_follow_up_at", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "contact"],
                name="individual_fu_owner_contact_uniq",
            ),
        ]
        indexes = [
            models.Index(
                fields=["workspace", "owner", "next_follow_up_at"],
                name="individual_fu_owner_when_idx",
            ),
        ]

    def __str__(self):
        return f"{self.contact_id} {self.status}"
