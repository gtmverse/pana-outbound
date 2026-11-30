import uuid

from django.conf import settings
from django.db import models

from .workspace import Workspace


class ICPOptionType(models.TextChoices):
    """Which ICP dropdown an option belongs to. Several profile fields can share a type."""

    INDUSTRY = "industry", "Industry"
    COMPANY_TYPE = "company_type", "Company type"
    LOCATION = "location", "Location"
    TECHNOLOGY = "technology", "Technology"
    KEYWORD = "keyword", "Company keyword"
    NAMED_ACCOUNT = "named_account", "Named account"
    FUNCTION = "function", "Department / function"
    JOB_TITLE = "job_title", "Job title"
    SENIORITY = "seniority", "Seniority"
    GENDER = "gender", "Gender"
    SIGNAL = "signal", "Buying / event signal"
    DOMAIN = "domain", "Company domain"
    # Range presets (metadata carries {"min": .., "max": ..}); system-managed only.
    COMPANY_SIZE = "company_size", "Company size band"
    REVENUE_BAND = "revenue_band", "Annual revenue band"


class WorkspaceICPOption(models.Model):
    """
    One value of one ICP dropdown. A single table backs every dropdown; `type`
    keeps them apart.

    Rows with no workspace are system defaults shown to every workspace. Rows
    with a workspace are values that workspace typed in; they are private to it.
    Uniqueness is case- and whitespace-insensitive via `normalized_value`.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="icp_options",
        null=True,
        blank=True,
        help_text="Empty for system defaults shared by all workspaces.",
    )
    type = models.CharField(max_length=32, choices=ICPOptionType.choices)
    value = models.CharField(max_length=255)
    normalized_value = models.CharField(max_length=255, editable=False)
    metadata = models.JSONField(default=dict, blank=True)
    sort_order = models.PositiveIntegerField(default=1000)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "workspace_icp_options"
        ordering = ["type", "sort_order", "value"]
        indexes = [
            models.Index(fields=["type", "workspace", "sort_order"], name="icp_opt_type_ws_sort_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["type", "normalized_value"],
                condition=models.Q(workspace__isnull=True),
                name="uniq_icp_option_system_value",
            ),
            models.UniqueConstraint(
                fields=["workspace", "type", "normalized_value"],
                condition=models.Q(workspace__isnull=False),
                name="uniq_icp_option_workspace_value",
            ),
        ]

    @property
    def is_system(self) -> bool:
        return self.workspace_id is None

    def save(self, *args, **kwargs):
        from apps.workspaces.services.icp_options import normalize_option_value

        self.value = " ".join(str(self.value or "").split())[:255]
        self.normalized_value = normalize_option_value(self.value)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.type}: {self.value}"
