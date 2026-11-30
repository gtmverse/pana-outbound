import uuid

from django.conf import settings
from django.db import models


class DiscoveryJobStatus(models.TextChoices):
    QUEUED = "queued", "Queued"
    RUNNING = "running", "Running"
    DONE = "done", "Done"
    FAILED = "failed", "Failed"


class DiscoveryAgentStatus(models.TextChoices):
    NONE = "", "None"
    PENDING = "pending", "Pending"
    DONE = "done", "Done"
    TIMED_OUT = "timed_out", "Timed out"
    FAILED = "failed", "Failed"


class DiscoveryJob(models.Model):
    """One AI Discover search, run off the request thread."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="discovery_jobs",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="discovery_jobs",
    )
    prompt = models.TextField()
    icp_profile = models.ForeignKey(
        "workspaces.WorkspaceICPProfile",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="discovery_jobs",
        help_text="ICP chosen in Discover; null uses the workspace default.",
    )
    parsed_intent = models.JSONField(default=dict, blank=True)
    status = models.CharField(
        max_length=16,
        choices=DiscoveryJobStatus.choices,
        default=DiscoveryJobStatus.QUEUED,
        db_index=True,
    )
    result_count = models.PositiveIntegerField(default=0)
    result_ids = models.JSONField(default=list, blank=True)
    error = models.TextField(blank=True, default="")
    curated_count = models.PositiveIntegerField(default=0)
    force = models.BooleanField(default=False)
    cache_hit = models.BooleanField(default=False)
    provider_called = models.BooleanField(default=False)
    cost_usd = models.FloatField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    agent_expected = models.BooleanField(default=False)
    agent_status = models.CharField(
        max_length=16,
        choices=DiscoveryAgentStatus.choices,
        blank=True,
        default="",
        db_index=True,
    )
    agent_requested_at = models.DateTimeField(null=True, blank=True)
    agent_finished_at = models.DateTimeField(null=True, blank=True)
    agent_result_ids = models.JSONField(default=list, blank=True)
    known_urls = models.JSONField(default=list, blank=True)
    agent_source_job = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="agent_followers",
    )
    agent_last_polled_at = models.DateTimeField(null=True, blank=True)
    agent_notified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "discovery_jobs"
        ordering = ["-created_at"]

    def __str__(self):
        return f"Discovery {self.id} ({self.status})"
