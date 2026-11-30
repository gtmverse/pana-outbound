"""Workspace-scoped contact profile (Person identity + per-workspace lifecycle)."""

import uuid

from django.conf import settings
from django.db import models

from apps.leads.lifecycle_choices import (
    ACQUISITION_SOURCE_CHOICES,
    CONTACT_ORIGIN_CHOICES,
    DEAL_OUTCOME_CHOICES,
    LIFECYCLE_UPDATE_SOURCE_CHOICES,
    PANA_LIFECYCLE_CONTACT,
    PANA_LIFECYCLE_STAGE_CHOICES,
)


class WorkspaceContact(models.Model):
    """
    One contact per person within a workspace.

    Person is the global identity (email/phone). WorkspaceContact holds
    Pana lifecycle, CRM mirror stage, owner, and deal/revenue properties.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="contacts",
    )
    person = models.ForeignKey(
        "leads.Person",
        on_delete=models.CASCADE,
        related_name="workspace_contacts",
    )

    contact_origin = models.CharField(
        max_length=32,
        choices=CONTACT_ORIGIN_CHOICES,
        default="pana",
        help_text="Where the contact was first created. Set once; never overwrite.",
    )
    acquisition_source = models.CharField(
        max_length=32,
        choices=ACQUISITION_SOURCE_CHOICES,
        blank=True,
        default="",
        help_text="How the contact was acquired in Pana. Set once; never overwrite.",
    )

    pana_lifecycle_stage = models.CharField(
        max_length=32,
        choices=PANA_LIFECYCLE_STAGE_CHOICES,
        default=PANA_LIFECYCLE_CONTACT,
        db_index=True,
    )
    crm_lifecycle_stage = models.CharField(
        max_length=64,
        blank=True,
        default="",
        help_text="Mirrored CRM lifecycle (HubSpot/SF/etc). CRM-owned.",
    )
    lifecycle_updated_source = models.CharField(
        max_length=16,
        choices=LIFECYCLE_UPDATE_SOURCE_CHOICES,
        blank=True,
        default="",
    )
    lifecycle_updated_at = models.DateTimeField(null=True, blank=True)

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="owned_contacts",
    )

    demo_booked_date = models.DateTimeField(null=True, blank=True)
    demo_attended_date = models.DateTimeField(
        null=True,
        blank=True,
        help_text="Optional property; not a lifecycle stage.",
    )
    deal_created_date = models.DateTimeField(null=True, blank=True)
    closed_won_date = models.DateTimeField(null=True, blank=True)
    pipeline_value = models.DecimalField(
        max_digits=15, decimal_places=2, null=True, blank=True
    )
    closed_revenue = models.DecimalField(
        max_digits=15, decimal_places=2, null=True, blank=True
    )
    deal_stage = models.CharField(max_length=100, blank=True, default="")
    deal_outcome = models.CharField(
        max_length=16,
        choices=DEAL_OUTCOME_CHOICES,
        blank=True,
        default="",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "workspace_contacts"
        ordering = ["-updated_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "person"],
                name="unique_workspace_contact_per_person",
            ),
        ]
        indexes = [
            models.Index(fields=["workspace", "pana_lifecycle_stage"]),
            models.Index(fields=["workspace", "updated_at"]),
        ]

    def __str__(self):
        return f"Contact {self.person_id} @ {self.workspace_id} ({self.pana_lifecycle_stage})"
