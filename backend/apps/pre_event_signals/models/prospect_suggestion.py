import uuid

from django.conf import settings
from django.db import models


class ProspectSuggestion(models.Model):
    """
    A person suggested for an event by an Apollo people search on the event's
    ICP profile and location. Not a signal: nothing shows they engaged with
    the event, so suggestions stay out of signal scoring and accuracy reports.
    """

    class Source(models.TextChoices):
        NEARBY_ICP = "nearby_icp", "Nearby ICP"

    class Status(models.TextChoices):
        SUGGESTED = "suggested", "Suggested"
        UNLOCKED = "unlocked", "Unlocked"
        LEAD = "lead", "Saved as lead"
        DISMISSED = "dismissed", "Dismissed"

    class SearchScope(models.TextChoices):
        CITY = "city", "Event city"
        COUNTRY = "country", "Event country"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="prospect_suggestions",
    )
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="prospect_suggestions",
    )
    source = models.CharField(
        max_length=20, choices=Source.choices, default=Source.NEARBY_ICP
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.SUGGESTED,
        db_index=True,
    )
    search_scope = models.CharField(
        max_length=20, choices=SearchScope.choices, blank=True, default=""
    )

    apollo_person_id = models.CharField(max_length=64)
    # Apollo search returns the first name and a masked last name ("Sm***h");
    # full_name and contact details are filled when the suggestion is unlocked.
    first_name = models.CharField(max_length=150, blank=True, default="")
    last_name_hint = models.CharField(max_length=150, blank=True, default="")
    full_name = models.CharField(max_length=255, blank=True, default="")
    title = models.CharField(max_length=255, blank=True, default="")
    company = models.CharField(max_length=255, blank=True, default="")
    has_email = models.BooleanField(default=False)
    has_direct_phone = models.CharField(max_length=32, blank=True, default="")

    email = models.EmailField(blank=True, default="")
    phone = models.CharField(max_length=50, blank=True, default="")
    linkedin_url = models.URLField(max_length=1000, blank=True, default="")
    photo_url = models.URLField(max_length=1000, blank=True, default="")
    city = models.CharField(max_length=100, blank=True, default="")
    country = models.CharField(max_length=100, blank=True, default="")

    icp_score = models.IntegerField(null=True, blank=True)
    icp_score_breakdown = models.JSONField(default=dict, blank=True)
    enrichment_data = models.JSONField(default=dict, blank=True)
    raw = models.JSONField(default=dict, blank=True)

    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="prospect_suggestions",
    )
    person = models.ForeignKey(
        "leads.Person",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="prospect_suggestions",
    )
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
        db_table = "prospect_suggestions"
        ordering = ["-icp_score", "created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["event", "apollo_person_id"],
                name="unique_event_apollo_person_suggestion",
            ),
        ]
        indexes = [
            models.Index(fields=["event", "status"], name="prospect_sugg_event_status"),
        ]

    def __str__(self):
        return f"{self.display_name} ({self.event_id})"

    @property
    def display_name(self) -> str:
        if self.full_name:
            return self.full_name
        return f"{self.first_name} {self.last_name_hint}".strip()
