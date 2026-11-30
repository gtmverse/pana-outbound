"""Hosting models for owned events: registration settings, attendees, tickets and orders.

These sit beside the existing lead-based registration flow. A registrant still
becomes a Lead (CRM, sequences, attendee pass); the EventParticipant row adds
what hosting needs on top of that: role, status, capacity, ticket and check-in.

Money is stored in minor units (cents) with the currency on the row.
"""

import secrets
import uuid

from django.conf import settings
from django.db import models


def generate_ticket_code() -> str:
    """Short, unguessable code used in the attendee portal link and QR."""
    return secrets.token_urlsafe(12).replace("-", "").replace("_", "")[:16].upper()


def generate_checkin_code() -> str:
    return secrets.token_urlsafe(18)


class EventHostingSettings(models.Model):
    """Registration and hosting rules for an owned event (one row per event)."""

    class RegistrationMode(models.TextChoices):
        OPEN = "open", "Open"
        APPROVAL = "approval", "Approval required"
        INVITE_ONLY = "invite_only", "Invite only"

    class FeeMode(models.TextChoices):
        ABSORB = "absorb", "Organiser absorbs the fee"
        PASS = "pass", "Buyer pays the fee"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.OneToOneField(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="hosting_settings",
    )
    registration_mode = models.CharField(
        max_length=20,
        choices=RegistrationMode.choices,
        default=RegistrationMode.OPEN,
    )
    registration_open = models.BooleanField(default=True)
    capacity = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text="Seats for attendees. Empty means unlimited.",
    )
    waitlist_enabled = models.BooleanField(
        default=True,
        help_text="When full, new registrations join a waitlist instead of being refused.",
    )
    access_code = models.CharField(max_length=64, blank=True, default="")
    allow_transfers = models.BooleanField(default=False)
    allow_self_cancel = models.BooleanField(
        default=True,
        help_text="Attendees can cancel a free registration from their portal.",
    )
    currency = models.CharField(max_length=3, default="USD")
    fee_mode = models.CharField(
        max_length=10,
        choices=FeeMode.choices,
        default=FeeMode.ABSORB,
    )
    checkin_code = models.CharField(
        max_length=64,
        unique=True,
        default=generate_checkin_code,
        help_text="Private code for the door-staff check-in link.",
    )
    consent = models.JSONField(
        default=dict,
        blank=True,
        help_text="terms_text, terms_url, terms_required, marketing_text",
    )
    checkout_questions = models.JSONField(default=list, blank=True)
    allow_refund_requests = models.BooleanField(
        default=True,
        help_text="Holders of paid tickets can ask for a refund from their attendee page.",
    )
    # Tax on ticket and booth sales (the organiser is the seller of record).
    tax_enabled = models.BooleanField(default=False)
    tax_name = models.CharField(max_length=30, blank=True, default="Tax")
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    tax_inclusive = models.BooleanField(
        default=False,
        help_text="Prices already include tax; otherwise tax is added at checkout.",
    )
    # Seller details printed on receipts.
    invoice_business_name = models.CharField(max_length=200, blank=True, default="")
    invoice_tax_id = models.CharField(max_length=50, blank=True, default="")
    invoice_address = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_hosting_settings"

    def __str__(self):
        return f"Hosting settings for {self.event_id}"


class EventParticipant(models.Model):
    """A person on an owned event, with a role, a status and a ticket code."""

    class Role(models.TextChoices):
        ATTENDEE = "attendee", "Attendee"
        SPEAKER = "speaker", "Speaker"
        SPONSOR = "sponsor", "Sponsor"
        EXHIBITOR = "exhibitor", "Exhibitor"
        VIP = "vip", "VIP"
        STAFF = "staff", "Staff"
        PRESS = "press", "Press"
        GUEST = "guest", "Guest"

    class Status(models.TextChoices):
        INVITED = "invited", "Invited"
        PENDING = "pending", "Pending approval"
        REGISTERED = "registered", "Registered"
        WAITLISTED = "waitlisted", "Waitlisted"
        CHECKED_IN = "checked_in", "Checked in"
        CANCELLED = "cancelled", "Cancelled"
        DECLINED = "declined", "Declined"
        NO_SHOW = "no_show", "No-show"

    class Source(models.TextChoices):
        FORM = "form", "Registration form"
        TICKET = "ticket", "Ticket purchase"
        MANUAL = "manual", "Added manually"
        INVITE = "invite", "Invitation"
        IMPORT = "import", "Import"
        WHATSAPP = "whatsapp", "WhatsApp RSVP"

    # Roles that use a seat counted against capacity.
    SEATED_ROLES = frozenset({"attendee", "vip", "guest", "press"})
    # Statuses that hold a seat.
    SEATED_STATUSES = frozenset({"registered", "checked_in"})

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="participants",
    )
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="event_participants",
    )
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_participations",
    )
    form_submission = models.ForeignKey(
        "forms.FormSubmission",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_participants",
    )
    first_name = models.CharField(max_length=150, blank=True, default="")
    last_name = models.CharField(max_length=150, blank=True, default="")
    email = models.EmailField(blank=True, default="", db_index=True)
    phone = models.CharField(max_length=50, blank=True, default="")
    company = models.CharField(max_length=150, blank=True, default="")
    job_title = models.CharField(max_length=150, blank=True, default="")

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.ATTENDEE)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.REGISTERED,
        db_index=True,
    )
    source = models.CharField(max_length=20, choices=Source.choices, default=Source.FORM)
    ticket_code = models.CharField(
        max_length=32,
        unique=True,
        default=generate_ticket_code,
    )
    ticket_type = models.ForeignKey(
        "events.EventTicketType",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="participants",
    )
    order = models.ForeignKey(
        "events.EventTicketOrder",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="participants",
    )
    answers = models.JSONField(default=dict, blank=True)
    consents = models.JSONField(default=dict, blank=True)
    notes = models.TextField(blank=True, default="")
    transfer_history = models.JSONField(
        default=list,
        blank=True,
        help_text="Previous holders when the ticket was transferred: [{name, email, at}].",
    )

    registered_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    checked_in_at = models.DateTimeField(null=True, blank=True)
    checked_in_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_checkins",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_participants"
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["event", "status"], name="evt_part_event_status_idx"),
            models.Index(fields=["event", "email"], name="evt_part_event_email_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["event", "lead"],
                condition=models.Q(lead__isnull=False),
                name="unique_event_participant_lead",
            ),
        ]

    def __str__(self):
        return f"{self.display_name} — {self.status}"

    @property
    def display_name(self) -> str:
        name = f"{self.first_name} {self.last_name}".strip()
        return name or self.email or "Guest"

    @property
    def holds_seat(self) -> bool:
        return self.role in self.SEATED_ROLES and self.status in self.SEATED_STATUSES


class EventCheckInScan(models.Model):
    """One check-in attempt at the door, kept for attendance analytics.

    Every attempt is logged, including repeat scans, refused tickets and codes
    that match nobody, so organisers can see how the door is running.
    """

    class Result(models.TextChoices):
        CHECKED_IN = "checked_in", "Checked in"
        ALREADY = "already_checked_in", "Already checked in"
        REFUSED = "refused", "Refused"
        UNKNOWN = "unknown", "Unknown code"
        UNDONE = "undone", "Check-in undone"

    class Channel(models.TextChoices):
        MOBILE_APP = "mobile_app", "Mobile app scanner"
        DOOR_STAFF = "door_staff", "Door-staff link"
        DASHBOARD = "dashboard", "Dashboard"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="checkin_scans",
    )
    participant = models.ForeignKey(
        EventParticipant,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="checkin_scans",
    )
    result = models.CharField(max_length=24, choices=Result.choices)
    channel = models.CharField(max_length=16, choices=Channel.choices)
    detail = models.CharField(max_length=200, blank=True, default="")
    code = models.CharField(
        max_length=120,
        blank=True,
        default="",
        help_text="What was scanned or typed, trimmed. Only kept for unknown codes.",
    )
    scanned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_checkin_scans",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "event_checkin_scans"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["event", "created_at"], name="evt_scan_event_created_idx"),
        ]

    def __str__(self):
        return f"{self.result} via {self.channel}"


class EventTicketType(models.Model):
    """A free or paid ticket for an owned event."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="ticket_types",
    )
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True, default="")
    price_cents = models.PositiveIntegerField(default=0)
    currency = models.CharField(max_length=3, default="USD")
    quantity = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text="Tickets available. Empty means limited only by event capacity.",
    )
    min_per_order = models.PositiveIntegerField(default=1)
    max_per_order = models.PositiveIntegerField(default=10)
    sales_start = models.DateTimeField(null=True, blank=True)
    sales_end = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    is_hidden = models.BooleanField(
        default=False,
        help_text="Hidden types are only sold through a promo code or direct link.",
    )
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_ticket_types"
        ordering = ["sort_order", "created_at"]

    def __str__(self):
        return self.name

    @property
    def is_free(self) -> bool:
        return self.price_cents == 0


class EventPromoCode(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="promo_codes",
    )
    code = models.CharField(max_length=40)
    percent_off = models.PositiveSmallIntegerField(null=True, blank=True)
    amount_off_cents = models.PositiveIntegerField(null=True, blank=True)
    max_uses = models.PositiveIntegerField(null=True, blank=True)
    times_used = models.PositiveIntegerField(default=0)
    valid_from = models.DateTimeField(null=True, blank=True)
    valid_until = models.DateTimeField(null=True, blank=True)
    ticket_types = models.ManyToManyField(
        EventTicketType,
        blank=True,
        related_name="promo_codes",
        help_text="Empty means the code applies to every ticket type.",
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_promo_codes"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["event", "code"],
                name="unique_event_promo_code",
            ),
        ]

    def __str__(self):
        return self.code


class EventTicketOrder(models.Model):
    """A checkout for tickets (or an exhibitor booth), paid through Stripe, Razorpay or free."""

    class Kind(models.TextChoices):
        TICKETS = "tickets", "Tickets"
        BOOTH = "booth", "Exhibitor booth"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending payment"
        PAID = "paid", "Paid"
        FAILED = "failed", "Failed"
        EXPIRED = "expired", "Expired"
        CANCELLED = "cancelled", "Cancelled"
        REFUNDED = "refunded", "Refunded"
        PARTIALLY_REFUNDED = "partially_refunded", "Partially refunded"

    class Provider(models.TextChoices):
        FREE = "free", "Free"
        STRIPE = "stripe", "Stripe"
        RAZORPAY = "razorpay", "Razorpay"
        MOCK = "mock", "Test mode"
        EXTERNAL = "external", "Paid on the organiser's site"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.TICKETS, db_index=True)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="ticket_orders",
    )
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="event_ticket_orders",
    )
    number = models.CharField(max_length=32, unique=True)
    access_token = models.CharField(
        max_length=64,
        unique=True,
        default=generate_checkin_code,
        help_text="Lets the buyer open their order page without an account.",
    )
    buyer_first_name = models.CharField(max_length=150, blank=True, default="")
    buyer_last_name = models.CharField(max_length=150, blank=True, default="")
    buyer_email = models.EmailField()
    buyer_phone = models.CharField(max_length=50, blank=True, default="")
    items = models.JSONField(
        default=list,
        blank=True,
        help_text="[{ticket_type_id, name, unit_price_cents, quantity}]",
    )
    attendees = models.JSONField(
        default=list,
        blank=True,
        help_text="[{ticket_type_id, first_name, last_name, email, answers}]",
    )
    promo_code = models.ForeignKey(
        EventPromoCode,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="orders",
    )
    currency = models.CharField(max_length=3, default="USD")
    subtotal_cents = models.PositiveIntegerField(default=0)
    discount_cents = models.PositiveIntegerField(default=0)
    platform_fee_cents = models.PositiveIntegerField(default=0)
    fee_mode = models.CharField(max_length=10, default=EventHostingSettings.FeeMode.ABSORB)
    tax_cents = models.PositiveIntegerField(default=0)
    tax_name = models.CharField(max_length=30, blank=True, default="")
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    tax_inclusive = models.BooleanField(default=False)
    total_cents = models.PositiveIntegerField(default=0)
    organizer_amount_cents = models.PositiveIntegerField(default=0)
    refunded_cents = models.PositiveIntegerField(default=0)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    provider = models.CharField(
        max_length=10,
        choices=Provider.choices,
        default=Provider.STRIPE,
    )
    stripe_checkout_session_id = models.CharField(max_length=255, blank=True, default="")
    stripe_payment_intent_id = models.CharField(max_length=255, blank=True, default="")
    razorpay_order_id = models.CharField(max_length=255, blank=True, default="", db_index=True)
    razorpay_payment_id = models.CharField(max_length=255, blank=True, default="")
    payout_account_id = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text="Connected/linked account the organiser's share went to (kept for refunds).",
    )
    checkout_url = models.URLField(max_length=2000, blank=True, default="")
    consents = models.JSONField(default=dict, blank=True)
    billing = models.JSONField(
        default=dict,
        blank=True,
        help_text="Buyer's invoice details: company, tax_id, address.",
    )
    invoice_number = models.CharField(max_length=40, blank=True, default="", db_index=True)
    external_order_id = models.CharField(
        max_length=120,
        blank=True,
        default="",
        help_text="The organiser's own order id when the sale was paid on their site.",
    )
    external_payment = models.JSONField(
        default=dict,
        blank=True,
        help_text="Payment details reported by the organiser's site: {provider, payment_id, amount_cents, currency, paid_at, reference}.",
    )
    booth_package = models.ForeignKey(
        "events.EventBoothPackage",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="orders",
    )
    booth_details = models.JSONField(
        default=dict,
        blank=True,
        help_text="Booth orders: company_name, website, description, contact name.",
    )
    exhibitor = models.ForeignKey(
        "events.EventExhibitor",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="booth_orders",
    )
    expires_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text="Seats are held until this time while the buyer pays.",
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_ticket_orders"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["event", "status"], name="evt_order_event_status_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["event", "external_order_id"],
                condition=~models.Q(external_order_id=""),
                name="evt_order_unique_external_id",
            ),
        ]

    def __str__(self):
        return self.number


class EventInvoiceSequence(models.Model):
    """Gapless receipt numbers per workspace and year."""

    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="event_invoice_sequences",
    )
    year = models.PositiveIntegerField()
    last_number = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "event_invoice_sequences"
        constraints = [
            models.UniqueConstraint(fields=["workspace", "year"], name="unique_event_invoice_sequence"),
        ]


class EventRefundRequest(models.Model):
    """An attendee asking the organiser to refund one paid ticket."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Refunded"
        DECLINED = "declined", "Declined"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="refund_requests",
    )
    order = models.ForeignKey(
        EventTicketOrder,
        on_delete=models.CASCADE,
        related_name="refund_requests",
    )
    participant = models.ForeignKey(
        EventParticipant,
        on_delete=models.CASCADE,
        related_name="refund_requests",
    )
    reason = models.TextField(blank=True, default="")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    amount_cents = models.PositiveIntegerField(default=0, help_text="Refunded amount once approved.")
    decision_note = models.TextField(blank=True, default="")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_refund_decisions",
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_refund_requests"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["participant"],
                condition=models.Q(status="pending"),
                name="one_pending_refund_request_per_ticket",
            ),
        ]


class EventPayoutAccount(models.Model):
    """Where a workspace is paid for ticket sales: Stripe Connect or Razorpay Route."""

    class Gateway(models.TextChoices):
        STRIPE = "stripe", "Stripe"
        RAZORPAY = "razorpay", "Razorpay"

    class Status(models.TextChoices):
        NOT_STARTED = "not_started", "Not started"
        PENDING = "pending", "Onboarding in progress"
        ACTIVE = "active", "Active"
        RESTRICTED = "restricted", "Needs attention"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.OneToOneField(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="event_payout_account",
    )
    gateway = models.CharField(max_length=10, choices=Gateway.choices)
    external_account_id = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text="Stripe connected account (acct_…) or Razorpay linked account (acc_…).",
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NOT_STARTED)
    charges_enabled = models.BooleanField(default=False)
    payouts_enabled = models.BooleanField(default=False)
    is_test_mode = models.BooleanField(
        default=False,
        help_text="Created without live keys; checkout uses the test payment page.",
    )
    business_name = models.CharField(max_length=200, blank=True, default="")
    contact_email = models.EmailField(blank=True, default="")
    country = models.CharField(max_length=2, blank=True, default="")
    details = models.JSONField(
        default=dict,
        blank=True,
        help_text="Non-sensitive onboarding details (bank and tax numbers are masked).",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_payout_accounts"

    def __str__(self):
        return f"{self.get_gateway_display()} payouts for {self.workspace_id}"

    @property
    def can_take_payments(self) -> bool:
        return self.status == self.Status.ACTIVE and (self.charges_enabled or self.is_test_mode)
