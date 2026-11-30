import uuid
from django.db import models
from django.conf import settings


class Event(models.Model):
    class EventStatus(models.TextChoices):
        ACTIVE = "active", "Active"
        COMPLETED = "completed", "Completed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace", on_delete=models.CASCADE, related_name="events"
    )
    team = models.ForeignKey(
        "teams.Team",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events",
    )

    # Basic Info
    name = models.CharField(max_length=255)  # event_name
    category = models.ForeignKey(
        "categories.Category",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events",
    )
    event_type = models.ForeignKey(
        "types.EventType",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events",
    )
    event_subtype = models.ForeignKey(
        "types.EventSubType",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events",
    )
    description = models.TextField(blank=True)  # event_description
    notes = models.TextField(
        blank=True,
        help_text="Internal team notes about this event (not shown publicly).",
    )
    cover_image = models.URLField(
        max_length=1000, blank=True, null=True
    )  # event_cover_image

    # Dates and Times
    start_date = models.DateField(null=True, blank=True)
    start_time = models.TimeField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    timezone = models.CharField(max_length=50, default="UTC")

    # Internal combined fields for querying (kept for backward compatibility)
    start_datetime = models.DateTimeField(null=True, blank=True)
    end_datetime = models.DateTimeField(null=True, blank=True)

    # Location/Venue
    venue_name = models.CharField(max_length=255, blank=True)  # venue_name
    address = models.TextField(blank=True)  # event_address
    city = models.CharField(max_length=100, blank=True)  # event_city
    state = models.CharField(max_length=100, blank=True)  # event_state
    country = models.CharField(max_length=100, blank=True)  # event_country
    map_link = models.URLField(max_length=1000, blank=True)  # event_map_link

    # People & Roles
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="owned_events"
    )  # event_owner
    organizer = models.JSONField(default=list, blank=True)  # event_organizer
    invited_users = models.JSONField(
        default=list, blank=True
    )  # event_invited_user (storing as list of emails/ids)

    # Goals & Budget
    allocated_budget = models.DecimalField(
        max_digits=15, decimal_places=2, default=0.00
    )  # event_allocated_budget
    allocated_budget_currency = models.CharField(
        max_length=3,
        null=True,
        blank=True,
        help_text="ISO currency code for allocated_budget at time of entry",
    )
    allocated_budget_base = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Allocated budget converted to workspace base currency at save time",
    )
    allocated_budget_exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=8,
        null=True,
        blank=True,
        help_text="Rate used: allocated_budget_currency → base at save",
    )
    allocated_budget_rate_date = models.DateField(
        null=True,
        blank=True,
        help_text="Date the allocated budget exchange rate was fetched or set",
    )
    allocated_budget_base_currency_at_save = models.CharField(
        max_length=3,
        null=True,
        blank=True,
        help_text="Workspace base currency when allocated budget was saved",
    )
    expected_leads = models.IntegerField(default=0)  # event_expected_leads
    expected_demo_bookings = models.IntegerField(
        default=0
    )  # event_expected_demo_booking
    expected_revenue = models.DecimalField(
        max_digits=15, decimal_places=2, default=0.00
    )  # event_expected_revenue
    target_icp = models.TextField(
        blank=True,
        help_text=(
            "Event-specific ideal customer profile. Used for ICP scoring when set; "
            "falls back to workspace ICP when empty."
        ),
    )
    icp_profile = models.ForeignKey(
        "workspaces.WorkspaceICPProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events",
        help_text="Account-level ICP for this event; null uses the workspace default.",
    )
    default_expense_currency = models.CharField(
        max_length=3,
        null=True,
        blank=True,
        help_text="Pre-selected currency for new expenses on this event",
    )

    # Status & Metadata
    status = models.CharField(
        max_length=50,
        choices=EventStatus.choices,
        default=EventStatus.ACTIVE,
    )
    custom_fields_data = models.JSONField(default=dict, blank=True)
    custom_fields = models.JSONField(
        default=dict, blank=True
    )  # Deprecated, keep for migration safety
    tags = models.JSONField(default=list, blank=True)
    company_participation = models.JSONField(
        default=dict,
        blank=True,
        help_text=(
            "How the workspace participates at sponsored events: "
            "attend, sponsor_exhibit, speak (+ optional detail fields)."
        ),
    )
    event_goals = models.JSONField(
        default=dict,
        blank=True,
        help_text=(
            "Objectives and expected key results for this event. "
            "Maps objective keys to lists of key-result keys."
        ),
    )

    # Calendar Integration
    google_calendar_event_id = models.CharField(max_length=255, blank=True, null=True)
    microsoft_calendar_event_id = models.CharField(max_length=255, blank=True, null=True)
    calendar_sync_enabled = models.BooleanField(default=True)
    calendar_sync_errors = models.JSONField(default=dict, blank=True)

    # New integration tracking fields
    calendar_join_url = models.URLField(max_length=1000, blank=True, null=True)
    calendar_web_link = models.URLField(max_length=1000, blank=True, null=True)
    calendar_provider = models.CharField(max_length=50, blank=True, null=True)
    calendar_sync_status = models.CharField(max_length=50, blank=True, null=True)
    calendar_last_synced_at = models.DateTimeField(blank=True, null=True)
    online_meeting_enabled = models.BooleanField(default=False)

    # Per-event email template overrides. When set, leads captured at this event
    # use these templates instead of the workspace-wide default triggers.
    # Both are optional: null = fall back to workspace default.
    external_lead_template = models.ForeignKey(
        "emails.EmailTemplate",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events_as_external_lead",
        help_text="Template sent to the lead when captured at this event (lead_created)",
    )
    internal_lead_template = models.ForeignKey(
        "emails.EmailTemplate",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events_as_internal_lead",
        help_text="Template sent to the internal team when a lead is captured at this event (lead_created_internal)",
    )
    external_lead_email_enabled = models.BooleanField(
        default=True,
        help_text="When false, skip external lead_created emails for leads captured at this event.",
    )
    internal_lead_email_enabled = models.BooleanField(
        default=True,
        help_text="When false, skip internal lead_created_internal emails for leads captured at this event.",
    )

    # WhatsApp Reminders & Thank You
    whatsapp_reminder_enabled = models.BooleanField(default=False)
    whatsapp_reminder_offset = models.DurationField(null=True, blank=True)
    whatsapp_thankyou_enabled = models.BooleanField(default=False)
    whatsapp_thankyou_offset = models.DurationField(null=True, blank=True)

    # Post-Event Links
    survey_url = models.URLField(max_length=1000, blank=True, null=True)
    recording_url = models.URLField(max_length=1000, blank=True, null=True)

    # Relationships
    # participating_vendors = models.ManyToManyField(Vendor, related_name='events', blank=True)

    # Snapshot from workspace default landing template when the event is created (WYSIWYG document).
    landing_page_template = models.ForeignKey(
        "landing_pages.LandingPage",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events_seeded_from",
    )
    landing_document = models.JSONField(
        default=dict,
        blank=True,
        help_text="Resolved landing page JSON for /e/<event-id> (filled from default template on create).",
    )

    # Attendee badge look (colours, fonts, texts); see apps.events.services.badge_design.
    badge_design = models.JSONField(default=dict, blank=True)

    # Public landing page (/e/<event-id>) — embed form + attendee list + view analytics
    landing_page = models.JSONField(
        default=dict,
        blank=True,
        help_text=(
            'Keys: enabled, registration_form_id, welcome_message, '
            'show_attendee_list, show_view_count'
        ),
    )
    landing_page_view_count = models.PositiveIntegerField(default=0)

    # AI editor chat for per-event landing editor
    landing_ai_chat_history = models.JSONField(default=list, blank=True)

    class PublicListingStatus(models.TextChoices):
        PRIVATE = "private", "Private"
        PENDING_REVIEW = "pending_review", "Pending review"
        PUBLIC = "public", "Public"

    public_listing_status = models.CharField(
        max_length=20,
        choices=PublicListingStatus.choices,
        default=PublicListingStatus.PRIVATE,
        db_index=True,
        help_text=(
            "Owned events only: private (workspace-only), pending_review "
            "(submitted to directory), public (approved for directory)."
        ),
    )
    directory_entry = models.ForeignKey(
        "platform.EventDirectoryEntry",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="source_events",
        help_text="Curated directory row synced from this owned event.",
    )
    public_listing_requested_at = models.DateTimeField(null=True, blank=True)
    public_listing_reviewed_at = models.DateTimeField(null=True, blank=True)
    public_listing_reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_public_event_listings",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "events"
        ordering = ["-created_at"]

    @classmethod
    def from_db(cls, db, field_names, values):
        # Remember the dates this row was loaded with, so save() can tell
        # whether the event actually moved. Free — no extra query.
        instance = super().from_db(db, field_names, values)

        # Only snapshot fields the query actually selected. Under .only() or
        # .defer() these are deferred, and reading one here would send Django
        # back to the database — which calls from_db again, forever. A partial
        # load simply gets no snapshot, so save() skips the reschedule rather
        # than guessing from values it never saw.
        if "start_datetime" in field_names and "end_datetime" in field_names:
            instance._loaded_start_datetime = instance.start_datetime
            instance._loaded_end_datetime = instance.end_datetime
        return instance

    def save(self, *args, **kwargs):
        # start_datetime/end_datetime are read by the WhatsApp sweeps, campaign
        # step anchors, and the iCal export, but nothing used to write them — so
        # they were NULL everywhere and those consumers silently did nothing.
        # Deriving here covers every writer (API, admin, imports, shell), not
        # just the one serializer.
        from apps.events.services.event_datetime import (
            DERIVED_FIELDS,
            apply_event_datetimes,
        )

        changed = apply_event_datetimes(self)
        update_fields = kwargs.get("update_fields")
        # A partial save that does not name these columns would otherwise drop
        # the values we just computed. An empty update_fields is left alone:
        # Django treats that as "skip the save", and honouring it matters more.
        if changed and update_fields:
            kwargs["update_fields"] = set(update_fields) | set(DERIVED_FIELDS)

        # Only a row that was loaded from the database can have moved; a new
        # event has nothing scheduled against it yet.
        moved = (
            hasattr(self, "_loaded_start_datetime")
            and (
                self._loaded_start_datetime != self.start_datetime
                or self._loaded_end_datetime != self.end_datetime
            )
        )

        super().save(*args, **kwargs)

        # Re-snapshot so a second save() on the same instance compares against
        # what is now in the database. Skipped on a partially loaded row for the
        # same reason from_db skips it — reading a deferred column here would
        # cost a query per save.
        if not self.get_deferred_fields() & set(DERIVED_FIELDS):
            self._loaded_start_datetime = self.start_datetime
            self._loaded_end_datetime = self.end_datetime

        if moved:
            # A WhatsApp step anchored to "two hours before the doors open" had
            # that time worked out once and written down. Postponing the event
            # left those sends pointing at the old date.
            self._reschedule_whatsapp_sends()

    def _reschedule_whatsapp_sends(self):
        """Queue the reschedule; never let it break saving the event."""
        import logging

        try:
            from apps.whatsapp.tasks import reschedule_event_whatsapp_sends

            reschedule_event_whatsapp_sends.delay(str(self.pk))
        except Exception:
            logging.getLogger(__name__).exception(
                "Could not queue a WhatsApp reschedule for event %s", self.pk,
            )

    def __str__(self):
        return self.name


class EventAssetGroup(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        Event, on_delete=models.CASCADE, related_name="asset_groups"
    )
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, null=True)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_asset_groups",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_asset_groups"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.name} ({self.event.name})"
