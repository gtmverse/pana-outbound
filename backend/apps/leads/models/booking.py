import uuid
from django.db import models
from django.conf import settings
from apps.workspaces.models import Workspace
from .lead import Lead
from .person import Person

class DemoBooking(models.Model):
    STATUS_CHOICES = [
        ('scheduled', 'Scheduled'),
        ('completed', 'Attended'),
        ('cancelled', 'Cancelled'),
        ('no-show', 'No-Show'),
        ('rescheduled', 'Rescheduled'),
        ('demo_booked', 'Demo Booked'),  # legacy alias of scheduled
    ]

    # Statuses shown in meeting-status pickers (excludes legacy demo_booked).
    MEETING_STATUS_CHOICES = [
        ('scheduled', 'Scheduled'),
        ('completed', 'Attended'),
        ('cancelled', 'Cancelled'),
        ('no-show', 'No-Show'),
        ('rescheduled', 'Rescheduled'),
    ]

    # Incoming write aliases → canonical status slug.
    STATUS_ALIASES = {
        'attended': 'completed',
        'no_show': 'no-show',
        'noshow': 'no-show',
    }
    
    SOURCE_CHOICES = [
        ('calendly', 'Calendly'),
        ('hubspot', 'HubSpot'),
        ('chili_piper', 'Chili Piper'),
        ('manual', 'Manual'),
        ('qr_form', 'QR Form'),
        ('badge_scan', 'Badge Scan'),
        ('imported', 'Imported'),
    ]
    
    MODE_CHOICES = [
        ('virtual', 'Virtual'),
        ('google_meet', 'Google Meet'),
        ('microsoft_teams', 'Microsoft Teams'),
        ('calendly', 'Calendly'),
        ('in_person', 'In-Person'),
        ('hubspot', 'HubSpot'),
        ('chili_piper', 'Chili Piper'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # Optional relationships - can be null for Calendly bookings
    lead = models.ForeignKey(Lead, on_delete=models.SET_NULL, null=True, blank=True, related_name='demo_bookings')
    person = models.ForeignKey(Person, on_delete=models.SET_NULL, null=True, blank=True, related_name='demo_bookings')
    
    # Workspace and user
    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE, related_name='demo_bookings')
    rep = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='assigned_demos')
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_demo_bookings')
    
    # Lead information (can be stored directly if no Lead/Person exists)
    lead_name = models.CharField(max_length=255)
    lead_email = models.EmailField()
    company = models.CharField(max_length=255, blank=True)
    
    # Event information
    event_name = models.CharField(max_length=255, blank=True)  # Event/company name from Calendly
    # Workspace Event linked via UTM (e.g. utm_content=<Event UUID>) on Calendly scheduling URL / QR
    workspace_event = models.ForeignKey(
        "events.Event",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="demo_bookings",
    )
    
    # Time information
    start_time = models.DateTimeField()
    end_time = models.DateTimeField()
    timezone = models.CharField(max_length=50, blank=True, default='UTC')
    
    # Meeting details
    meeting_link = models.URLField(max_length=1000, blank=True)
    calendar_event_id = models.CharField(max_length=255, blank=True)
    
    # New integration tracking fields
    calendar_web_link = models.URLField(max_length=1000, blank=True, null=True)
    calendar_provider = models.CharField(max_length=50, blank=True, null=True)
    calendar_sync_status = models.CharField(max_length=50, blank=True, null=True)
    calendar_last_synced_at = models.DateTimeField(blank=True, null=True)
    
    # Calendly specific fields
    calendly_event_type_uri = models.CharField(max_length=500, blank=True)
    calendly_event_uri = models.CharField(max_length=500, blank=True, unique=True, null=True)
    calendly_event_type_uri = models.CharField(max_length=500, blank=True)
    calendly_invitee_uri = models.CharField(max_length=500, blank=True, unique=True, null=True)
    calendly_meeting_url = models.URLField(blank=True)
    calendly_cancel_url = models.URLField(blank=True)
    calendly_reschedule_url = models.URLField(blank=True)
    raw_calendly_data = models.JSONField(default=dict, blank=True)

    # HubSpot CRM meetings (inbound sync)
    hubspot_meeting_id = models.CharField(
        max_length=64, blank=True, null=True, unique=True, db_index=True
    )
    raw_hubspot_meeting_data = models.JSONField(default=dict, blank=True)
    
    # Status and metadata
    status = models.CharField(max_length=50, choices=STATUS_CHOICES, default='scheduled')
    source = models.CharField(max_length=50, choices=SOURCE_CHOICES, default='manual')
    mode = models.CharField(max_length=50, choices=MODE_CHOICES, blank=True)
    notes = models.TextField(blank=True)
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'demo_bookings'
        ordering = ['-start_time']
        indexes = [
            models.Index(fields=['workspace', 'status']),
            models.Index(fields=['calendly_event_uri']),
            models.Index(fields=['calendly_invitee_uri']),
            models.Index(fields=['lead_email']),
            models.Index(fields=['workspace', 'source']),
        ]

    def __str__(self):
        return f"Demo: {self.lead_name} - {self.start_time.strftime('%Y-%m-%d %H:%M')}"
