import uuid
from django.db import models

from .workspace import Workspace


class WorkspaceICPProfile(models.Model):
    """
    Account-level ideal customer profile. A workspace can keep several (one per
    audience) and marks one as the default; events can pick a specific profile.
    Event-planning inputs (budgets, booth tiers) stay on WorkspaceICPConfig.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="icp_profiles",
    )
    is_default = models.BooleanField(default=False)

    # Overview
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")

    # Company fit
    industries = models.JSONField(default=list, blank=True)
    company_types = models.JSONField(default=list, blank=True)
    employees_min = models.PositiveIntegerField(null=True, blank=True)
    employees_max = models.PositiveIntegerField(null=True, blank=True)
    revenue_min_musd = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True,
        help_text="Annual revenue lower bound, USD millions",
    )
    revenue_max_musd = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True,
        help_text="Annual revenue upper bound, USD millions",
    )
    headquarters = models.JSONField(default=list, blank=True)
    operating_markets = models.JSONField(default=list, blank=True)
    technologies = models.JSONField(default=list, blank=True)
    keywords = models.JSONField(default=list, blank=True)
    named_accounts = models.JSONField(default=list, blank=True)

    # People
    functions = models.JSONField(default=list, blank=True)
    job_titles = models.JSONField(default=list, blank=True)
    seniority = models.JSONField(default=list, blank=True)
    age_min = models.PositiveSmallIntegerField(null=True, blank=True)
    age_max = models.PositiveSmallIntegerField(null=True, blank=True)
    genders = models.JSONField(default=list, blank=True)
    include_unknown_demographics = models.BooleanField(default=True)

    # Priorities & signals
    priority_notes = models.TextField(blank=True, default="")
    preferred_signals = models.JSONField(default=list, blank=True)

    # Exclusions
    excluded_industries = models.JSONField(default=list, blank=True)
    excluded_company_types = models.JSONField(default=list, blank=True)
    excluded_domains = models.JSONField(default=list, blank=True)
    exclude_customers = models.BooleanField(default=True)
    exclude_competitors = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "workspace_icp_profiles"
        ordering = ["-is_default", "created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace"],
                condition=models.Q(is_default=True),
                name="uniq_default_icp_profile_per_workspace",
            )
        ]

    def __str__(self):
        return f"{self.name} ({self.workspace.name})"
