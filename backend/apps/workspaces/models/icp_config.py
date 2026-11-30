import uuid
from django.db import models

from .workspace import Workspace


class WorkspaceICPConfig(models.Model):
    """
    Ideal customer profile and event-planning inputs used for AI event discovery.
    One row per workspace (optional until populated).
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.OneToOneField(
        Workspace,
        on_delete=models.CASCADE,
        related_name="icp_config",
    )

    primary_industry = models.CharField(max_length=255, blank=True, default="")
    target_job_titles = models.JSONField(default=list, blank=True)
    company_size_range = models.JSONField(
        default=dict,
        blank=True,
        help_text='e.g. {"min": 50, "max": 500} or {"label": "SMB"}',
    )
    target_industry_verticals = models.JSONField(default=list, blank=True)

    annual_event_budget = models.DecimalField(
        max_digits=15, decimal_places=2, null=True, blank=True
    )
    per_event_budget_ceiling = models.DecimalField(
        max_digits=15, decimal_places=2, null=True, blank=True
    )
    acceptable_booth_tiers = models.JSONField(default=list, blank=True)

    lead_volume_target_year = models.PositiveIntegerField(null=True, blank=True)
    demo_booking_target_year = models.PositiveIntegerField(null=True, blank=True)
    expected_revenue_per_lead = models.DecimalField(
        max_digits=15, decimal_places=2, null=True, blank=True
    )

    preferred_regions = models.JSONField(default=list, blank=True)
    attend_global_flagships = models.BooleanField(default=False)
    preferred_event_categories = models.JSONField(default=list, blank=True)

    past_performance = models.JSONField(
        default=dict,
        blank=True,
        help_text="Optional: avg lead quality, best event categories from internal ROI data",
    )
    signal_weight_overrides = models.JSONField(
        default=dict,
        blank=True,
        help_text="Per-workspace signal type weight overrides",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "workspace_icp_configs"

    def __str__(self):
        return f"ICP for {self.workspace.name}"
