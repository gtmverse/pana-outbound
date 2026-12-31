"""Outbound autopilot data model.

Flow: CompanyProfile (from the customer's website) -> ICP (Apollo filters) ->
AutopilotCampaign -> CampaignLead (one prospect moving through the pipeline,
linked to a leads.Lead once unlocked) -> email sequence enrollment.
"""

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone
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
    # The site's own icon/logo, found while reading the homepage.
    logo_url = models.URLField(max_length=1000, blank=True, default="")
    summary = models.TextField(blank=True, default="")
    offering = models.TextField(blank=True, default="")
    value_props = models.JSONField(default=list, blank=True)
    proof_points = models.JSONField(default=list, blank=True)
    target_customers = models.JSONField(default=list, blank=True)
    competitors = models.JSONField(default=list, blank=True)
    tone = models.CharField(max_length=255, blank=True, default="")
    # Used instead of a website when the customer has none.
    description = models.TextField(blank=True, default="")
    # Link the AI offers when a prospect wants to meet (Calendly, Cal.com...).
    booking_url = models.URLField(max_length=500, blank=True, default="")
    # What the reply agent does with interested/question replies.
    reply_mode = models.CharField(
        max_length=8,
        choices=[("auto", "Reply automatically"), ("draft", "Draft for approval"), ("off", "Off")],
        default="auto",
    )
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
        EVENT = "event", "People at an event"
        # Found with a people search: a segment of its own, not under a website's project.
        SEARCH = "search", "Found by a people search"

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
    # {domains: [], company_names: [], countries: [], projects: [site hosts], lists: [ProspectList ids]}
    exclusions = models.JSONField(default=dict, blank=True)
    # People emailed before the search runs: {projects: [site hosts], lists: [ProspectList ids]}.
    includes = models.JSONField(default=dict, blank=True)
    # The company these people are emailed for (one of your websites). Set when a
    # people search is turned into a segment: its segment goes under that site and
    # Quill writes as that company. Blank = the workspace's company profile.
    seller_website = models.URLField(max_length=500, blank=True, default="")
    estimated_total = models.PositiveIntegerField(null=True, blank=True)
    # 0-100: how well this segment fits the offering, from the AI analysis.
    fit_score = models.PositiveSmallIntegerField(null=True, blank=True)
    # Set when the ICP was generated as a lookalike of an exhausted one.
    parent = models.ForeignKey("self", on_delete=models.SET_NULL, null=True, blank=True, related_name="expansions")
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
    # What Quill learned from the company's website: {what_they_do,
    # who_they_sell_to, details[], angles[], source_url}. Shared by everyone
    # emailed at this company; refreshed after company_research.RESEARCH_TTL.
    research = models.JSONField(default=dict, blank=True)
    researched_at = models.DateTimeField(null=True, blank=True)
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
        # Scout finds people; you write each person's emails and send them.
        MANUAL = "manual", "Manual"

    class Performance(models.TextChoices):
        LEARNING = "learning", "Learning"
        SCALING = "scaling", "Scaling"
        WORKING = "working", "Working"
        UNDERPERFORMING = "underperforming", "Underperforming"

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
    mode = models.CharField(max_length=16, choices=Mode.choices, default=Mode.AUTOPILOT)
    # How Quill should sound for this segment ("Friendly", "Direct, no fluff"...).
    # Blank = the company profile's tone.
    tone = models.CharField(max_length=255, blank=True, default="")
    performance = models.CharField(max_length=16, choices=Performance.choices, default=Performance.LEARNING)
    # Share of the workspace's daily sending capacity, set by the optimizer.
    capacity_weight = models.DecimalField(max_digits=5, decimal_places=2, default=1)
    # Created by the one-step autostart flow (vs. the manual setup wizard).
    auto_created = models.BooleanField(default=False)
    # The website the segment was suggested from ("" for segments made by hand).
    # Kept on the segment: the workspace's profile changes when another site is analyzed.
    source_website = models.URLField(max_length=500, blank=True, default="")
    # Event campaigns email a fixed list (people found posting about the event,
    # queued as SOURCED campaign leads) instead of paging an Apollo search.
    event_job = models.ForeignKey(
        "outbound.EventProspectJob",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="campaigns",
    )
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
    # LinkedIn steps of a multichannel sequence run on the LinkedIn engine
    # (view profile, connection request, message); email steps on email_sequence.
    linkedin_sequence = models.OneToOneField(
        "linkedin_campaigns.LinkedInSequence",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="autopilot_campaign",
    )
    # The planned sequence across channels, in order:
    # [{"channel": "email"|"linkedin", "action": "email"|"view_profile"|"invite"|"message", "wait_days": int}]
    # wait_days counts from the previous step. Empty = the classic email-only sequence.
    channel_steps = models.JSONField(default=list, blank=True)
    # Budget. Every field is optional; with none set the campaign runs until
    # the workspace runs out of credits.
    max_total_credits = models.DecimalField(max_digits=12, decimal_places=4, null=True, blank=True)
    max_daily_credits = models.DecimalField(max_digits=12, decimal_places=4, null=True, blank=True)
    max_leads_per_day = models.PositiveIntegerField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    credits_spent = models.DecimalField(max_digits=12, decimal_places=4, default=0)
    # review_first: how many drafted leads wait for approval before autopilot.
    review_batch_size = models.PositiveSmallIntegerField(default=10)
    # Before a mailbox is connected: how many people to find and draft first (1 to 20).
    sample_size = models.PositiveIntegerField(default=20)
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
        # Found in search but not unlocked yet (Apollo blocked the unlock);
        # retried on later runs.
        LOCKED = "locked", "Locked"
        ENRICHED = "enriched", "Enriched"
        VERIFIED = "verified", "Verified"
        DRAFTED = "drafted", "Drafted"
        ENROLLED = "enrolled", "Enrolled"
        REPLIED = "replied", "Replied"
        INTERESTED = "interested", "Interested"
        MEETING = "meeting", "Meeting booked"
        NOT_INTERESTED = "not_interested", "Not interested"
        BOUNCED = "bounced", "Bounced"
        UNSUBSCRIBED = "unsubscribed", "Unsubscribed"
        FINISHED = "finished", "Finished"
        SKIPPED = "skipped", "Skipped"
        # On the workspace's do-not-contact list.
        EXCLUDED = "excluded", "Excluded"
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


class AutostartJob(models.Model):
    """One run of the 'enter your website and we do the rest' flow.

    With review_segments, the run stops after proposing segments (blocker
    "review") until the user picks, edits and approves them.

    steps: [{key, label, status, detail}] with keys learn, segments, prospects,
    emails, send and status pending|running|done|failed|blocked.
    """

    class Status(models.TextChoices):
        RUNNING = "running", "Running"
        WAITING = "waiting", "Waiting on the user"
        DONE = "done", "Done"
        FAILED = "failed", "Failed"

    class Blocker(models.TextChoices):
        NONE = "", "None"
        MAILBOX = "mailbox", "Connect a mailbox"
        CREDITS = "credits", "Add credits"
        # Atlas proposed segments; you pick, edit and approve them first.
        REVIEW = "review", "Review segments"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="autostart_jobs",
    )
    # Stop after "segments" until you approve which ones run.
    review_segments = models.BooleanField(default=False)
    approved_at = models.DateTimeField(null=True, blank=True)
    # People to find per segment before a mailbox (1 to 20); set on approval.
    sample_size = models.PositiveIntegerField(default=20)
    # The segments Atlas proposed (and you edited); after approval, the ones that run.
    icps = models.ManyToManyField(ICP, blank=True, related_name="autostart_jobs")
    # Your conversation with Atlas while reviewing: [{role: user|atlas, text, at}].
    chat = models.JSONField(default=list, blank=True)
    website_url = models.URLField(max_length=500, blank=True, default="")
    description = models.TextField(blank=True, default="")
    # Include / exclude rules given when the run was asked for (e.g. from a prompt),
    # applied to every segment it creates: {exclusions: {...}, includes: {...}, countries: [...]}.
    audience = models.JSONField(default=dict, blank=True)
    # What Atlas learned about the company this run is for (the workspace
    # profile holds only the latest site): name, summary, offering... Quill
    # writes this run's segments from it.
    company = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.RUNNING)
    blocker = models.CharField(max_length=16, choices=Blocker.choices, default="", blank=True)
    steps = models.JSONField(default=list, blank=True)
    campaigns = models.ManyToManyField(AutopilotCampaign, blank=True, related_name="autostart_jobs")
    error = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "outbound_autostart_jobs"
        ordering = ["-started_at"]


class EventProspectJob(models.Model):
    """The people posting about an event on LinkedIn, and what was done with them.

    searching  hashtags -> Apify LinkedIn post search -> unique post authors,
               grouped by AI into "who to meet" groups (no per-person cost)
    ready      the user picks groups, then either
    adding       Apollo-matches them into prospects (Lead, source "event_linkedin"), or
               starts an event campaign (AutopilotCampaign.event_job) that does
               the matching and emailing person by person
    done / failed

    steps: [{key, label, status, detail}] with keys search, group, enrich, save.
    groups: [{id, name, description, who, goal, people, companies}]
    people: [{name, headline, profile_url, handle, post_url, hashtag, engagement,
              group, status, lead_id, email, title, company}]
    where status is pending|added|existing|not_found|no_credits|failed.
    """

    class Status(models.TextChoices):
        SEARCHING = "searching", "Searching"
        READY = "ready", "Ready"
        ADDING = "adding", "Adding prospects"
        DONE = "done", "Done"
        FAILED = "failed", "Failed"

    class Role(models.TextChoices):
        ATTENDING = "attending", "Attending"
        EXHIBITING = "exhibiting", "Exhibiting"
        SPONSORING = "sponsoring", "Sponsoring"
        SPEAKING = "speaking", "Speaking"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="event_prospect_jobs",
    )
    event_name = models.CharField(max_length=255)
    event_description = models.TextField(blank=True, default="")
    event_url = models.URLField(max_length=500, blank=True, default="")
    event_date = models.CharField(max_length=100, blank=True, default="")
    event_location = models.CharField(max_length=255, blank=True, default="")
    # How the user's team takes part, e.g. exhibiting at booth "B12".
    event_role = models.CharField(max_length=16, choices=Role.choices, default=Role.ATTENDING)
    booth = models.CharField(max_length=100, blank=True, default="")
    hashtags = models.JSONField(default=list, blank=True)
    # Most people kept from the LinkedIn search (most engaged first).
    max_people = models.PositiveIntegerField(default=200)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.SEARCHING)
    steps = models.JSONField(default=list, blank=True)
    groups = models.JSONField(default=list, blank=True)
    people = models.JSONField(default=list, blank=True)
    posts_found = models.PositiveIntegerField(default=0)
    people_found = models.PositiveIntegerField(default=0)
    prospects_added = models.PositiveIntegerField(default=0)
    error = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "outbound_event_prospect_jobs"
        ordering = ["-started_at"]
        indexes = [models.Index(fields=["workspace", "-started_at"])]


class ReplyTriage(models.Model):
    """What the reply agent decided about one inbound reply."""

    class Intent(models.TextChoices):
        INTERESTED = "interested", "Interested"
        MEETING = "meeting", "Wants to meet / proposed a time"
        QUESTION = "question", "Question"
        OBJECTION = "objection", "Objection"
        REFERRAL = "referral", "Referred someone else"
        NOT_INTERESTED = "not_interested", "Not interested"
        UNSUBSCRIBE = "unsubscribe", "Unsubscribe"
        OUT_OF_OFFICE = "out_of_office", "Out of office"
        AUTO_REPLY = "auto_reply", "Automatic reply"
        OTHER = "other", "Other"

    class Action(models.TextChoices):
        PENDING = "pending", "Pending"
        AUTO_REPLIED = "auto_replied", "Replied automatically"
        DRAFT_READY = "draft_ready", "Draft ready"
        SENT = "sent", "Draft sent"
        STOPPED = "stopped", "Sequence stopped"
        RESCHEDULED = "rescheduled", "Follow-ups rescheduled"
        DISMISSED = "dismissed", "Dismissed"
        NONE = "none", "No action"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="reply_triages",
    )
    reply = models.OneToOneField(
        "email_campaigns.EmailReply",
        on_delete=models.CASCADE,
        related_name="triage",
    )
    campaign_lead = models.ForeignKey(
        CampaignLead,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reply_triages",
    )
    intent = models.CharField(max_length=16, choices=Intent.choices, blank=True, default="")
    confidence = models.PositiveSmallIntegerField(null=True, blank=True)
    summary = models.CharField(max_length=500, blank=True, default="")
    action = models.CharField(max_length=16, choices=Action.choices, default=Action.PENDING)
    draft = models.TextField(blank=True, default="")
    sent_body = models.TextField(blank=True, default="")
    resume_at = models.DateTimeField(null=True, blank=True)
    # A time the prospect asked for and Echo confirmed is free; booked (with the
    # Meet link) when the reply is sent, by Echo in auto mode or by you.
    meeting_at = models.DateTimeField(null=True, blank=True)
    meeting_link = models.URLField(max_length=500, blank=True, default="")
    error = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    handled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "outbound_reply_triages"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["workspace", "intent"]), models.Index(fields=["workspace", "action"])]


class AgentEvent(models.Model):
    """One thing an agent on the outbound team did. Feeds the team activity log."""

    class Agent(models.TextChoices):
        ATLAS = "atlas", "Atlas (strategist)"
        SCOUT = "scout", "Scout (researcher)"
        QUILL = "quill", "Quill (copywriter)"
        RELAY = "relay", "Relay (outreach)"
        ECHO = "echo", "Echo (replies)"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="agent_events",
    )
    agent = models.CharField(max_length=8, choices=Agent.choices)
    kind = models.CharField(max_length=32)
    text = models.CharField(max_length=500)
    campaign = models.ForeignKey(
        AutopilotCampaign,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="agent_events",
    )
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    # Identifies the source row so backfill and repeated saves never duplicate.
    ref = models.CharField(max_length=80, blank=True, default="")
    created_at = models.DateTimeField(db_index=True)

    class Meta:
        db_table = "outbound_agent_events"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["workspace", "-created_at", "-id"], name="outbound_agentev_ws_time_idx"),
            models.Index(fields=["workspace", "kind", "ref"], name="outbound_agentev_ref_idx"),
        ]

    def __str__(self):
        return f"{self.agent}: {self.text}"


class ProspectMessage(models.Model):
    """An email a person on the team wrote to a prospect by hand.

    The send log has no body, so the text is kept here for the Emails tab.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="+")
    lead = models.ForeignKey("leads.Lead", on_delete=models.CASCADE, related_name="manual_emails")
    send_log = models.OneToOneField(
        "email_campaigns.EmailSendLog", on_delete=models.CASCADE, related_name="manual_message"
    )
    subject = models.CharField(max_length=500, blank=True, default="")
    body = models.TextField()
    is_reply = models.BooleanField(default=True)
    sent_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "outbound_prospect_messages"
        ordering = ["created_at"]


class AgentRun(models.Model):
    """One stretch of work by an agent (a sourcing pass, writing an opener,
    sending a step, reading a reply). Feeds the live "what is each agent doing
    now" view: a running row is what the agent is doing this second.
    """

    class Status(models.TextChoices):
        RUNNING = "running", "Running"
        DONE = "done", "Done"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="agent_runs")
    agent = models.CharField(max_length=8, choices=AgentEvent.Agent.choices)
    label = models.CharField(max_length=120)
    detail = models.CharField(max_length=300, blank=True, default="")
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.RUNNING)
    progress_done = models.PositiveIntegerField(default=0)
    progress_total = models.PositiveIntegerField(null=True, blank=True)
    result = models.CharField(max_length=300, blank=True, default="")
    # For agents that work in a loop: what each step did ({at, kind, text}) and
    # what the AI usage cost, in US dollars.
    steps = models.JSONField(default=list, blank=True)
    cost_usd = models.DecimalField(max_digits=8, decimal_places=4, default=0)
    campaign = models.ForeignKey(
        AutopilotCampaign, on_delete=models.SET_NULL, null=True, blank=True, related_name="agent_runs"
    )
    started_at = models.DateTimeField(default=timezone.now)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "outbound_agent_runs"
        indexes = [models.Index(fields=["workspace", "agent", "-started_at"], name="outbound_ar_ws_agent_idx")]


class AgentSchedulerTick(models.Model):
    """Heartbeat of the scheduler that wakes the agents (single row, key "outbound")."""

    key = models.CharField(max_length=32, primary_key=True)
    last_tick_at = models.DateTimeField(null=True, blank=True)
    interval_seconds = models.PositiveIntegerField(default=900)

    class Meta:
        db_table = "outbound_scheduler_ticks"


class ProspectList(models.Model):
    """A list of people you uploaded (named after the file). A segment can
    include it (email these people first) or exclude it (never email them)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="prospect_lists",
    )
    name = models.CharField(max_length=255)
    # Rows read from the file, and how many became prospects (had an email).
    row_count = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "outbound_prospect_lists"
        ordering = ["-created_at"]

    def __str__(self):
        return self.name


class ProspectListEntry(models.Model):
    """One person on an uploaded list: a prospect (when the row had an email),
    or just a LinkedIn profile that is looked up when a segment uses it."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    prospect_list = models.ForeignKey(ProspectList, on_delete=models.CASCADE, related_name="entries")
    lead = models.ForeignKey(
        "leads.Lead", on_delete=models.SET_NULL, null=True, blank=True, related_name="list_entries"
    )
    email = models.CharField(max_length=254, blank=True, default="")
    linkedin_url = models.CharField(max_length=500, blank=True, default="")
    name = models.CharField(max_length=300, blank=True, default="")
    company = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        db_table = "outbound_prospect_list_entries"
        indexes = [models.Index(fields=["prospect_list", "email"])]


class AIUsageDay(models.Model):
    """What the platform's OpenAI key cost on one day (UTC), for the daily
    spending limit. Every AI call adds its estimated cost here."""

    day = models.DateField(unique=True)
    cost_usd = models.DecimalField(max_digits=10, decimal_places=4, default=0)
    calls = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "outbound_ai_usage_days"
        ordering = ["-day"]

    def __str__(self) -> str:
        return f"{self.day}: ${self.cost_usd} over {self.calls} calls"
