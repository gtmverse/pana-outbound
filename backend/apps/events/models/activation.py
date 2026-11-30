"""Event activations — physical/digital touchpoints at an event."""

import uuid

from django.db import models


class EventActivation(models.Model):
    """
    A first-class activation at an event (booth, demo room, dinner, …).

    Allocated budget lives on this row (Approach A). Spend is rolled up from
    linked expenses; QR codes and lead capture attach here.
    """

    class Status(models.TextChoices):
        PLANNED = "planned", "Planned"
        LIVE = "live", "Live"
        DONE = "done", "Done"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="activations",
    )
    touchpoint_type = models.ForeignKey(
        "events.TouchpointType",
        on_delete=models.PROTECT,
        related_name="activations",
    )
    name = models.CharField(
        max_length=255,
        help_text="Display name, e.g. Main exhibition booth",
    )
    description = models.TextField(blank=True)
    location = models.CharField(max_length=255, blank=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PLANNED,
    )
    allocated_budget = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Optional envelope earmarked for this activation",
    )
    allocated_budget_currency = models.CharField(
        max_length=3,
        null=True,
        blank=True,
        help_text="ISO currency for allocated_budget (defaults to event/workspace)",
    )
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_activations"
        ordering = ["sort_order", "name"]
        indexes = [
            models.Index(fields=["event", "status"]),
            models.Index(fields=["event", "touchpoint_type"]),
        ]

    def __str__(self):
        return f"{self.name} ({self.event_id})"
