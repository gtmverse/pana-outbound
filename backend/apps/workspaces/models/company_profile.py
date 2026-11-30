import uuid
from django.db import models

from .workspace import Workspace


class WorkspaceCompanyProfile(models.Model):
    """Describes the workspace's own business (what it sells, how it is positioned)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.OneToOneField(
        Workspace,
        on_delete=models.CASCADE,
        related_name="company_profile",
    )
    name = models.CharField(max_length=255, blank=True, default="")
    legal_name = models.CharField(max_length=255, blank=True, default="")
    website = models.CharField(max_length=500, blank=True, default="")
    linkedin_url = models.CharField(max_length=500, blank=True, default="")
    industry = models.CharField(max_length=255, blank=True, default="")
    employee_count = models.CharField(max_length=32, blank=True, default="")
    hq_country = models.CharField(max_length=128, blank=True, default="")
    hq_city = models.CharField(max_length=128, blank=True, default="")
    description = models.TextField(blank=True, default="")
    products = models.TextField(blank=True, default="")
    value_proposition = models.TextField(blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "workspace_company_profiles"

    def __str__(self):
        return f"Company profile for {self.workspace.name}"


class WorkspaceCompetitor(models.Model):
    """Workspace-wide competitor list, matched by domain and reused by every ICP."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="competitors",
    )
    name = models.CharField(max_length=255)
    domain = models.CharField(max_length=255)
    additional_domains = models.JSONField(default=list, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "workspace_competitors"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "domain"],
                name="uniq_competitor_domain_per_workspace",
            )
        ]

    def __str__(self):
        return f"{self.name} ({self.domain})"

    @property
    def all_domains(self) -> list[str]:
        return [self.domain, *(self.additional_domains or [])]
