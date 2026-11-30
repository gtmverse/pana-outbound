import uuid

from django.conf import settings
from django.db import models


class ChiliPiperRouting(models.Model):
    """One Chili Piper Concierge routing session started for a lead.

    A session either hands back a booking link the lead completes themselves, or
    offers start times that we book on their behalf. `route_id` and `meeting_id`
    are Chili Piper's identifiers, indexed so a future webhook (self-booked,
    rescheduled, cancelled) can find the row.
    """

    class Status(models.TextChoices):
        LINK_CREATED = 'link_created', 'Booking link created'
        SLOTS_OFFERED = 'slots_offered', 'Start times offered'
        SCHEDULING = 'scheduling', 'Booking in progress'
        SCHEDULED = 'scheduled', 'Meeting scheduled'
        CANCELLED = 'cancelled', 'Cancelled'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='chili_piper_routings',
    )
    connection = models.ForeignKey(
        'integrations.Connection',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='chili_piper_routings',
    )
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='chili_piper_routings',
    )
    demo_booking = models.ForeignKey(
        'leads.DemoBooking',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='chili_piper_routings',
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='chili_piper_routings',
    )

    router_slug = models.CharField(max_length=255)
    route_id = models.CharField(max_length=64, unique=True)
    routing_link = models.URLField(max_length=1000, blank=True)
    meeting_id = models.CharField(max_length=64, unique=True, null=True, blank=True)
    status = models.CharField(max_length=32, choices=Status.choices, default=Status.LINK_CREATED)
    scheduling_allowed = models.BooleanField(default=False)
    # Bookable slots (ISO-8601 strings) when routing ran with an interval.
    start_times = models.JSONField(default=list, blank=True)
    duration = models.CharField(max_length=64, blank=True)
    start_time = models.DateTimeField(null=True, blank=True)
    # calendar_assignment=lead_owner: the Chili Piper user slug we forced via
    # options.assignee, or blank + a note saying why routing decided instead.
    assigned_user_slug = models.CharField(max_length=255, blank=True)
    assignment_note = models.CharField(max_length=500, blank=True)
    # Trimmed copy of Chili Piper's routing response — see chili_piper_service.trim_routing_response.
    raw_response = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'chili_piper_routings'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['workspace', 'created_at']),
            models.Index(fields=['lead', 'created_at']),
        ]

    def __str__(self):
        return f'Chili Piper {self.router_slug} → {self.status} ({self.route_id})'
