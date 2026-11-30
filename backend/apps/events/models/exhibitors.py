"""Exhibitors and sponsors at owned events, with their own sign-in.

Exhibitor team members are outside companies, so they get a separate
ExhibitorAccount (email + password) instead of a Pana user. One account can
belong to several booths, across events and organisers.
"""

import hashlib
import secrets
import uuid

from django.contrib.auth.hashers import check_password, make_password
from django.db import models


def generate_booth_code() -> str:
    return secrets.token_urlsafe(9).replace("-", "").replace("_", "")[:12].lower()


def generate_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(raw: str) -> str:
    return hashlib.sha256((raw or "").encode("utf-8")).hexdigest()


class EventExhibitor(models.Model):
    class Tier(models.TextChoices):
        PLATINUM = "platinum", "Platinum"
        GOLD = "gold", "Gold"
        SILVER = "silver", "Silver"
        BRONZE = "bronze", "Bronze"
        PARTNER = "partner", "Partner"
        EXHIBITOR = "exhibitor", "Exhibitor"

    TIER_ORDER = ["platinum", "gold", "silver", "bronze", "partner", "exhibitor"]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="exhibitors",
    )
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="event_exhibitors",
    )
    company_name = models.CharField(max_length=200)
    tier = models.CharField(max_length=20, choices=Tier.choices, default=Tier.EXHIBITOR)
    booth_number = models.CharField(max_length=50, blank=True, default="")
    description = models.TextField(blank=True, default="")
    logo_url = models.URLField(max_length=1000, blank=True, default="")
    website = models.URLField(max_length=1000, blank=True, default="")
    contact_email = models.EmailField(blank=True, default="")
    booth_code = models.CharField(
        max_length=24,
        unique=True,
        default=generate_booth_code,
        help_text="Identifies the booth in the exhibitor portal link.",
    )
    lead_capture_enabled = models.BooleanField(default=True)
    internal_notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_exhibitors"
        ordering = ["company_name"]

    def __str__(self):
        return self.company_name


class EventBoothPackage(models.Model):
    """A booth or sponsorship package exhibitors can buy from the public event page."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="booth_packages",
    )
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True, default="")
    tier = models.CharField(
        max_length=20,
        choices=EventExhibitor.Tier.choices,
        default=EventExhibitor.Tier.EXHIBITOR,
    )
    price_cents = models.PositiveIntegerField(default=0)
    currency = models.CharField(max_length=3, default="USD")
    quantity = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text="Booths available. Empty means unlimited.",
    )
    includes = models.JSONField(default=list, blank=True, help_text="What the package includes, one line each.")
    team_size = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text="Booth staff included. Empty means no limit.",
    )
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_booth_packages"
        ordering = ["sort_order", "price_cents", "name"]

    def __str__(self):
        return self.name


class ExhibitorAccount(models.Model):
    """Sign-in identity for exhibitor team members (not a Pana user)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True)
    name = models.CharField(max_length=200, blank=True, default="")
    password = models.CharField(max_length=256, blank=True, default="")
    is_active = models.BooleanField(default=True)
    last_login_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_exhibitor_accounts"

    def __str__(self):
        return self.email

    @property
    def has_password(self) -> bool:
        return bool(self.password)

    def set_password(self, raw: str) -> None:
        self.password = make_password(raw)

    def check_password(self, raw: str) -> bool:
        if not self.password:
            return False
        return check_password(raw, self.password)

    # DRF's IsAuthenticated reads this from request.user.
    @property
    def is_authenticated(self) -> bool:
        return True


class ExhibitorMembership(models.Model):
    class Role(models.TextChoices):
        ADMIN = "admin", "Admin"
        STAFF = "staff", "Staff"

    class Status(models.TextChoices):
        INVITED = "invited", "Invited"
        ACTIVE = "active", "Active"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    account = models.ForeignKey(
        ExhibitorAccount,
        on_delete=models.CASCADE,
        related_name="memberships",
    )
    exhibitor = models.ForeignKey(
        EventExhibitor,
        on_delete=models.CASCADE,
        related_name="memberships",
    )
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.STAFF)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.INVITED)
    invite_token_hash = models.CharField(max_length=64, blank=True, default="", db_index=True)
    invited_at = models.DateTimeField(null=True, blank=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "event_exhibitor_memberships"
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["account", "exhibitor"],
                name="unique_exhibitor_membership",
            ),
        ]

    def __str__(self):
        return f"{self.account.email} @ {self.exhibitor.company_name}"


class ExhibitorAuthToken(models.Model):
    """Signed-in session for an exhibitor account. Only the hash is stored."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    account = models.ForeignKey(
        ExhibitorAccount,
        on_delete=models.CASCADE,
        related_name="auth_tokens",
    )
    key_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    last_used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "event_exhibitor_auth_tokens"


class ExhibitorPasswordReset(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    account = models.ForeignKey(
        ExhibitorAccount,
        on_delete=models.CASCADE,
        related_name="password_resets",
    )
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "event_exhibitor_password_resets"


class ExhibitorLead(models.Model):
    class Source(models.TextChoices):
        SCAN = "scan", "Badge scan"
        MANUAL = "manual", "Added by hand"

    class Rating(models.TextChoices):
        HOT = "hot", "Hot"
        WARM = "warm", "Warm"
        COLD = "cold", "Cold"

    class Status(models.TextChoices):
        NEW = "new", "New"
        CONTACTED = "contacted", "Contacted"
        QUALIFIED = "qualified", "Qualified"
        WON = "won", "Won"
        LOST = "lost", "Lost"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    exhibitor = models.ForeignKey(
        EventExhibitor,
        on_delete=models.CASCADE,
        related_name="leads",
    )
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="exhibitor_leads",
    )
    participant = models.ForeignKey(
        "events.EventParticipant",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="exhibitor_leads",
    )
    captured_by = models.ForeignKey(
        ExhibitorAccount,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="captured_leads",
    )
    first_name = models.CharField(max_length=150, blank=True, default="")
    last_name = models.CharField(max_length=150, blank=True, default="")
    email = models.EmailField(blank=True, default="")
    phone = models.CharField(max_length=50, blank=True, default="")
    company = models.CharField(max_length=150, blank=True, default="")
    job_title = models.CharField(max_length=150, blank=True, default="")
    source = models.CharField(max_length=10, choices=Source.choices, default=Source.SCAN)
    rating = models.CharField(max_length=10, choices=Rating.choices, blank=True, default="")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.NEW)
    notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_exhibitor_leads"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["exhibitor", "participant"],
                condition=models.Q(participant__isnull=False),
                name="unique_exhibitor_lead_participant",
            ),
        ]

    def __str__(self):
        return f"{self.display_name} for {self.exhibitor_id}"

    @property
    def display_name(self) -> str:
        name = f"{self.first_name} {self.last_name}".strip()
        return name or self.email or "Lead"
