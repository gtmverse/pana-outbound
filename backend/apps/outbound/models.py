"""Outbound autopilot data model.

Flow: CompanyProfile (from the customer's website) -> ICP (Apollo filters) ->
AutopilotCampaign -> CampaignLead (one prospect moving through the pipeline,
linked to a leads.Lead once unlocked) -> email sequence enrollment.
"""

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class CompanyProfile(models.Model):
    """What the customer sells, extracted from their website by AI."""

    class Status(models.TextChoices):
        EMPTY = "empty", "Empty"
        ANALYZING = "analyzing", "Analyzing"
        READY = "ready", "Ready"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.OneToOneField(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="outbound_profile",
    )
    website_url = models.URLField(max_length=500, blank=True, default="")
    company_name = models.CharField(max_length=255, blank=True, default="")
    summary = models.TextField(blank=True, default="")
    offering = models.TextField(blank=True, default="")
    value_props = models.JSONField(default=list, blank=True)
    proof_points = models.JSONField(default=list, blank=True)
    target_customers = models.JSONField(default=list, blank=True)
    competitors = models.JSONField(default=list, blank=True)
    tone = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.EMPTY)
    error = models.TextField(blank=True, default="")
    # Cleaned website text the analysis used, kept so copy can be regenerated
    # without crawling again.
    source_text = models.TextField(blank=True, default="")
    analyzed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "outbound_company_profiles"

    def __str__(self):
        return self.company_name or self.website_url or str(self.workspace_id)


class ICP(models.Model):
    """Who to target. `filters` uses Apollo People Search parameter names."""

    class Source(models.TextChoices):
        WEBSITE_AI = "website_ai", "Suggested from website"
        USER = "user", "Defined by user"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="outbound_icps",
    )
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")
    source = models.CharField(max_length=16, choices=Source.choices, default=Source.USER)
    # person_titles, person_seniorities, person_locations,
    # organization_num_employees_ranges ("51,200"), organization_locations,
    # q_organization_keyword_tags, organization_industries, technologies
    filters = models.JSONField(default=dict, blank=True)
    persona = models.JSONField(default=dict, blank=True)  # {pains: [], angle: ""}
    exclusions = models.JSONField(default=dict, blank=True)  # {domains: [], company_names: []}
    estimated_total = models.PositiveIntegerField(null=True, blank=True)
    # Apollo search paging cursor: the next page autopilot will fetch.
    apollo_next_page = models.PositiveIntegerField(default=1)
    is_exhausted = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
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
        db_table = "outbound_icps"
        ordering = ["-created_at"]

    def __str__(self):
        return self.name


class Account(models.Model):
    """A company prospects work at."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="accounts",
    )
    name = models.CharField(max_length=255)
    domain = models.CharField(max_length=255, blank=True, default="", db_index=True)
    apollo_organization_id = models.CharField(max_length=64, blank=True, default="", db_index=True)
    industry = models.CharField(max_length=255, blank=True, default="")
    employee_count = models.PositiveIntegerField(null=True, blank=True)
    city = models.CharField(max_length=150, blank=True, default="")
    state = models.CharField(max_length=150, blank=True, default="")
    country = models.CharField(max_length=150, blank=True, default="")
    linkedin_url = models.URLField(max_length=500, blank=True, default="")
    website_url = models.URLField(max_length=500, blank=True, default="")
    technologies = models.JSONField(default=list, blank=True)
    raw = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "outbound_accounts"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "domain"],
                condition=~Q(domain=""),
                name="outbound_account_unique_domain",
            ),
        ]

    def __str__(self):
        return self.name


class ApolloPersonCache(models.Model):
    """Platform-wide cache of unlocked Apollo people.

    We use one Apollo key for every workspace, so a person unlocked once is
    reused (within OUTBOUND_APOLLO_CACHE_DAYS) instead of being paid for again.
    """

    apollo_id = models.CharField(max_length=64, primary_key=True)
    data = models.JSONField(default=dict)
    fetched_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "outbound_apollo_person_cache"


class AutopilotCampaign(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        ACTIVE = "active", "Active"
        PAUSED = "paused", "Paused"
        COMPLETED = "completed", "Completed"
        STOPPED = "stopped", "Stopped"

    class Mode(models.TextChoices):
        REVIEW_FIRST = "review_first", "Review first batch"
        AUTOPILOT = "autopilot", "Full autopilot"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="autopilot_campaigns",
    )
    name = models.CharField(max_length=255)
    icp = models.ForeignKey(ICP, on_delete=models.PROTECT, related_name="campaigns")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT)
    pause_reason = models.CharField(max_length=255, blank=True, default="")
    mode = models.CharField(max_length=16, choices=Mode.choices, default=Mode.REVIEW_FIRST)
    mailboxes = models.ManyToManyField(
        "email_campaigns.MailboxConnection",
        blank=True,
        related_name="autopilot_campaigns",
    )
    email_sequence = models.OneToOneField(
        "email_campaigns.EmailSequence",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="autopilot_campaign",
    )
    # Budget. Every field is optional; with none set the campaign runs until
    # the workspace runs out of credits.
    max_total_credits = models.DecimalField(max_digits=12, decimal_places=4, null=True, blank=True)
    max_daily_credits = models.DecimalField(max_digits=12, decimal_places=4, null=True, blank=True)
    max_leads_per_day = models.PositiveIntegerField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    credits_spent = models.DecimalField(max_digits=12, decimal_places=4, default=0)
    # review_first: how many drafted leads wait for approval before autopilot.
    review_batch_size = models.PositiveSmallIntegerField(default=10)
    review_approved = models.BooleanField(default=False)
    last_run_at = models.DateTimeField(null=True, blank=True)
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
        db_table = "outbound_autopilot_campaigns"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status"])]

    def __str__(self):
        return self.name


class CampaignLead(models.Model):
    """One prospect inside a campaign."""

    class Stage(models.TextChoices):
        SOURCED = "sourced", "Sourced"
        ENRICHED = "enriched", "Enriched"
        VERIFIED = "verified", "Verified"
        DRAFTED = "drafted", "Drafted"
        ENROLLED = "enrolled", "Enrolled"
        REPLIED = "replied", "Replied"
        BOUNCED = "bounced", "Bounced"
        FINISHED = "finished", "Finished"
        SKIPPED = "skipped", "Skipped"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.ForeignKey(
        AutopilotCampaign,
        on_delete=models.CASCADE,
        related_name="campaign_leads",
    )
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="campaign_memberships",
    )
    apollo_person_id = models.CharField(max_length=64)
    preview = models.JSONField(default=dict, blank=True)  # masked search row
    stage = models.CharField(max_length=16, choices=Stage.choices, default=Stage.SOURCED)
    personalization = models.JSONField(default=dict, blank=True)  # {opener: ""}
    credits_spent = models.DecimalField(max_digits=10, decimal_places=4, default=0)
    error = models.TextField(blank=True, default="")
    enrolled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "outbound_campaign_leads"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["campaign", "apollo_person_id"],
                name="outbound_campaign_lead_unique_person",
            ),
        ]
        indexes = [models.Index(fields=["campaign", "stage"])]


class CreditReservation(models.Model):
    """Credits held before a paid call, so parallel workers cannot overspend.

    reserve -> confirm (debited through the billing ledger) or release.
    """

    class Status(models.TextChoices):
        RESERVED = "reserved", "Reserved"
        CONFIRMED = "confirmed", "Confirmed"
        RELEASED = "released", "Released"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="credit_reservations",
    )
    campaign = models.ForeignKey(
        AutopilotCampaign,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="credit_reservations",
    )
    action = models.CharField(max_length=64)
    amount = models.DecimalField(max_digits=12, decimal_places=4)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.RESERVED)
    reference = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    settled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "outbound_credit_reservations"
        indexes = [models.Index(fields=["workspace", "status"])]
