import uuid
from django.db import models
from django.db.models import F
from django.db.models.functions import Lower, Trim
from django.conf import settings
from apps.events.models import Event
from .person import Person

class Lead(models.Model):
    WORKSPACE_ASSIGNMENT_SOURCES = [
        ('explicit', 'Explicit'),
        ('inferred', 'Inferred'),
    ]

    SOURCE_CHOICES = [
        ('qr', 'QR Scan'),
        ('ocr', 'Badge'),
        ('manual', 'Manual Entry'),
        ('crm', 'CRM Sync'),
        ('demo_booking', 'Demo Booking'),
        ('calendly', 'Calendly'),
        ('google_meet', 'Google Meet'),
        ('csv', 'CSV Import'),
        ('business_card', 'Business Card'),
        ('form', 'Form'),
        ('knowlarity', 'Knowlarity Call'),
        ('pre_event_signal', 'Pre-Event Signal'),
        ('nearby_icp', 'Nearby ICP'),
        ('pipedrive', 'Pipedrive CRM'),
        ('salesforce', 'Salesforce CRM'),
        ('hubspot', 'HubSpot CRM'),
        ('zoho-crm', 'Zoho CRM'),
        ('attio', 'Attio'),
        ('microsoft-dynamics-365', 'Microsoft Dynamics 365'),
        ('conversation', 'AI Conversation'),
        ('ticket', 'Ticket Purchase'),
    ]
  
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.CharField(max_length=12, unique=True, blank=True, null=True, db_index=True)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='leads',
        db_index=True,
    )
    workspace_assignment_source = models.CharField(
        max_length=20,
        choices=WORKSPACE_ASSIGNMENT_SOURCES,
        blank=True,
        default='',
    )
    business_card = models.ForeignKey(
        'users.BusinessCard',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='captured_leads',
    )
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='leads', null=True, blank=True)
    capture_activation = models.ForeignKey(
        'events.EventActivation',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='captured_leads',
        help_text='Activation attributed at capture (QR / staff), if known',
    )
    team = models.ForeignKey(
        'teams.Team',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='leads',
    )
    person = models.ForeignKey(Person, on_delete=models.CASCADE, related_name='leads')
    
    # Event Snapshot (optional - not used for demo_booking leads)
    event_name = models.CharField(max_length=150, blank=True)
    event_date = models.DateField(null=True, blank=True)
    event_channel = models.CharField(max_length=100, blank=True)

    # Capture Details
    source = models.CharField(max_length=50, choices=SOURCE_CHOICES)
    captured_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='captured_leads')
    captured_at = models.DateTimeField(auto_now_add=True)

    # Event Lead Source — set once when the event lead is created; never overwrite.
    event_lead_source = models.CharField(max_length=40, blank=True, default="")

    # First-touch attribution (immutable once set)
    first_capture_method = models.CharField(max_length=40, blank=True, default="")
    first_activity_source = models.CharField(max_length=255, blank=True, default="")
    first_source_channel = models.CharField(max_length=40, blank=True, default="")
    first_source_medium = models.CharField(max_length=100, blank=True, default="")
    first_source_platform = models.CharField(max_length=100, blank=True, default="")
    first_campaign = models.CharField(max_length=255, blank=True, default="")
    first_event_phase = models.CharField(max_length=20, blank=True, default="")
    first_touch_at = models.DateTimeField(null=True, blank=True)

    # Latest-touch attribution (engagement activities only)
    latest_event_source = models.CharField(max_length=40, blank=True, default="")
    latest_capture_method = models.CharField(max_length=40, blank=True, default="")
    latest_activity_source = models.CharField(max_length=255, blank=True, default="")
    latest_source_channel = models.CharField(max_length=40, blank=True, default="")
    latest_source_medium = models.CharField(max_length=100, blank=True, default="")
    latest_source_platform = models.CharField(max_length=100, blank=True, default="")
    latest_campaign = models.CharField(max_length=255, blank=True, default="")
    latest_event_phase = models.CharField(max_length=20, blank=True, default="")
    latest_touch_at = models.DateTimeField(null=True, blank=True)

    # Raw attribution (last known / capture-time UTMs)
    utm_source = models.CharField(max_length=255, blank=True, default="")
    utm_medium = models.CharField(max_length=255, blank=True, default="")
    utm_campaign = models.CharField(max_length=255, blank=True, default="")
    utm_content = models.CharField(max_length=255, blank=True, default="")
    utm_term = models.CharField(max_length=255, blank=True, default="")
    referrer_url = models.URLField(max_length=1000, blank=True, default="")
    landing_page_url = models.URLField(max_length=1000, blank=True, default="")

    # Identity Snapshot
    first_name = models.CharField(max_length=150)
    last_name = models.CharField(max_length=150, blank=True)
    display_name = models.CharField(max_length=300, blank=True)
    company = models.CharField(max_length=150, blank=True)
    job_title = models.CharField(max_length=150, blank=True)
    
    email = models.EmailField(null=True, blank=True)
    phone = models.CharField(max_length=50, null=True, blank=True)
    # Extra contacts from OCR / imports — primary stays on email/phone.
    additional_emails = models.JSONField(default=list, blank=True)
    additional_phones = models.JSONField(default=list, blank=True)
    address = models.TextField(blank=True, default="")
    city = models.CharField(max_length=100, blank=True)
    state = models.CharField(max_length=100, blank=True)
    country = models.CharField(max_length=100, blank=True)
    website = models.URLField(max_length=500, blank=True)
    profile_image_url = models.URLField(max_length=1000, blank=True, default='')

    # IP-derived visitor geo (public capture paths; capture_ip is anonymized)
    capture_ip = models.GenericIPAddressField(null=True, blank=True)
    ip_city = models.CharField(max_length=100, blank=True)
    ip_state = models.CharField(max_length=100, blank=True)
    ip_country = models.CharField(max_length=100, blank=True, db_index=True)
    LOCATION_SOURCE_CHOICES = [
        ('contact', 'Contact'),
        ('ip', 'IP'),
        ('event', 'Event'),
        ('crm', 'CRM'),
        ('enrichment', 'Enrichment'),
    ]
    location_source = models.CharField(
        max_length=20,
        choices=LOCATION_SOURCE_CHOICES,
        blank=True,
        default='',
    )
    geo_resolved_at = models.DateTimeField(null=True, blank=True)

    # Company Enrichment
    company_size = models.CharField(
        max_length=20,
        choices=[
            ('startup', 'Startup (1-10)'),
            ('smb', 'SMB (11-50)'),
            ('mid_market', 'Mid-Market (51-500)'),
            ('enterprise', 'Enterprise (500+)'),
        ],
        blank=True,
        null=True
    )
    industry = models.CharField(max_length=100, blank=True)
    annual_revenue = models.CharField(
        max_length=20,
        choices=[
            ('under_1m', 'Under $1M'),
            ('1m_10m', '$1M - $10M'),
            ('10m_50m', '$10M - $50M'),
            ('50m_plus', '$50M+'),
        ],
        blank=True,
        null=True
    )
    employee_count = models.IntegerField(blank=True, null=True)
    
    # Event Qualification
    event_interest_level = models.CharField(
        max_length=10,
        choices=[
            ('cold', 'Cold'),
            ('warm', 'Warm'),
            ('hot', 'Hot'),
        ],
        blank=True,
        null=True
    )
    decision_maker = models.BooleanField(default=False)
    decision_role = models.CharField(
        max_length=32,
        blank=True,
        default="",
        choices=[
            ("decision_maker", "Decision Maker"),
            ("influencer", "Influencer"),
            ("evaluator", "Evaluator"),
            ("end_user", "End User"),
        ],
    )
    
    # Social Profiles
    linkedin_url = models.URLField(max_length=500, blank=True)
    twitter_url = models.URLField(max_length=500, blank=True)
    instagram_url = models.URLField(max_length=500, blank=True)
    facebook_url = models.URLField(max_length=500, blank=True)
    
    # Sales Management
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_leads',
    )
    next_follow_up_date = models.DateTimeField(blank=True, null=True)
    # next_follow_up_date stores the wall clock the user picked, pinned to UTC.
    # These record how to read it: whether a time was picked (date-only
    # follow-ups are stored at 09:00), the zone it was picked in, and when it
    # was scheduled. Follow-up reminders use all three.
    follow_up_has_time = models.BooleanField(default=False)
    follow_up_timezone = models.CharField(max_length=64, blank=True, default="")
    follow_up_scheduled_at = models.DateTimeField(blank=True, null=True)
    next_action = models.CharField(
        max_length=32,
        blank=True,
        default="",
        choices=[
            ("email", "Email"),
            ("call", "Call"),
            ("whatsapp", "WhatsApp"),
            ("schedule_demo", "Schedule Demo"),
            ("meeting", "Meeting"),
            ("proposal", "Proposal"),
            ("no_action", "No Action"),
        ],
    )
    detailed_next_action = models.CharField(max_length=300, blank=True, default="")
    follow_up_reminder = models.CharField(
        max_length=32,
        blank=True,
        default="",
        choices=[
            ("1_day_before", "1 day before"),
            ("1_hour_before", "1 hour before"),
            ("3_days_before", "3 days before"),
            ("none", "None"),
        ],
    )
    preferred_contact_method = models.CharField(
        max_length=20,
        choices=[
            ('email', 'Email'),
            ('phone', 'Phone'),
            ('whatsapp', 'WhatsApp'),
            ('linkedin', 'LinkedIn'),
        ],
        default='email',
        blank=True
    )

    # Scoring & Enrichment
    lead_score = models.IntegerField(null=True, blank=True, default=None)
    icp_match_score = models.IntegerField(null=True, blank=True)
    icp_match_breakdown = models.JSONField(default=dict, blank=True)
    ai_lead_score = models.IntegerField(null=True, blank=True)
    ai_lead_breakdown = models.JSONField(default=dict, blank=True)
    department = models.CharField(max_length=100, blank=True, default="")
    tech_stack = models.CharField(max_length=255, blank=True, default="")
    interested_in = models.JSONField(default=list, blank=True)
    purchase_timeline = models.CharField(
        max_length=32,
        blank=True,
        null=True,
        choices=[
            ("immediate", "Immediately"),
            ("0_30_days", "30 Days"),
            ("1_3_months", "3 Months"),
            ("3_6_months", "6 Months"),
            ("future", "Future"),
            ("unknown", "Unknown"),
        ],
    )
    deal_budget_range = models.CharField(
        max_length=32,
        blank=True,
        null=True,
        choices=[
            ("under_5k", "<$5k"),
            ("5k_20k", "5–20k"),
            ("20k_50k", "20–50k"),
            ("50k_100k", "50–100k"),
            ("100k_plus", "100k+"),
            ("unknown", "Unknown"),
        ],
    )
    meeting_intent = models.CharField(
        max_length=16,
        blank=True,
        null=True,
        choices=[
            ("yes", "Yes"),
            ("no", "No"),
            ("unknown", "Unknown"),
        ],
    )
    customer_type = models.CharField(
        max_length=16,
        blank=True,
        null=True,
        choices=[
            ("prospect", "Prospect"),
            ("customer", "Customer"),
            ("partner", "Partner"),
            ("champion", "Champion"),
            ("unknown", "Unknown"),
        ],
    )
    tags = models.JSONField(default=list, blank=True)
    notes = models.TextField(blank=True)

    # Raw Payload & Integration
    raw_payload = models.JSONField(default=dict, blank=True)
    matched_crm_id = models.CharField(max_length=255, blank=True)
    demo_booking_id = models.CharField(max_length=255, blank=True)

    # Pipeline Status
    status = models.CharField(max_length=50, default='qualified')
    consent_given = models.BooleanField(default=False)
    consent_at = models.DateTimeField(null=True, blank=True)
    whatsapp_opt_out = models.BooleanField(default=False)
    # Captured separately from `phone` because they are often different numbers:
    # a desk line or work mobile is fine for calling but has no WhatsApp account,
    # and Meta accepts a send to either without telling us which is which.
    # Asking on the form is the only reliable way to know.
    whatsapp_phone = models.CharField(max_length=50, blank=True, default='')

    # Attachments
    attachments = models.JSONField(default=list, blank=True)
    custom_fields_data = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # One-time Resend “connection” follow-up from business card template (scheduled).
    connection_follow_up_sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'leads'
        ordering = ['-captured_at']
        indexes = [
            models.Index(fields=['event', 'email']),
            models.Index(fields=['person', 'email']),
            models.Index(fields=['workspace', 'captured_at']),
            models.Index(fields=['workspace', 'status']),
            models.Index(
                fields=['workspace', 'event'],
                name='leads_workspace_event_idx',
            ),
            # Duplicate lookup: name + Company within a workspace
            # (lead_dedup.find_lead_by_identity) — display name, with first
            # name for leads that have none. Not unique: existing leads already
            # share identities, and the parts are compared normalized.
            models.Index(
                F('workspace'),
                Lower(Trim('display_name')),
                name='leads_ws_display_name_ci_idx',
            ),
            models.Index(
                F('workspace'),
                Lower(Trim('first_name')),
                name='leads_ws_first_name_ci_idx',
            ),
        ]

    def save(self, *args, **kwargs):
        if not self.slug:
            import secrets
            import string
            # Generate a unique 8-character alphanumeric slug
            alphabet = string.ascii_uppercase + string.digits
            while True:
                slug = ''.join(secrets.choice(alphabet) for _ in range(8))
                if not Lead.objects.filter(slug=slug).exists():
                    self.slug = slug
                    break
        super().save(*args, **kwargs)

    @property
    def whatsapp_number(self) -> str:
        """
        The number to message on WhatsApp, or empty when there is none.

        Only the number the person gave *as* their WhatsApp number counts. It
        used to fall back to the general phone, which made everybody who ever
        left a phone number reachable on WhatsApp whether they had offered that
        or not — a desk line is not a WhatsApp account, and a number given for
        a phone call is not consent to be messaged.

        A form that does not ask for a WhatsApp number therefore produces
        nobody a campaign can message. That is the intent: asking is what makes
        someone reachable.
        """
        return (self.whatsapp_phone or '').strip()

    def __str__(self):
        return f"{self.display_name} ({self.company}) - {self.event_name} [#{self.slug}]"
