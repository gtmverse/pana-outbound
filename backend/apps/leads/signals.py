"""
Django signals for the leads app.
Pushes captured leads to every connected CRM whose "push captured leads"
box is ticked, and keeps CRM-imported leads in two-way sync.
"""
from __future__ import annotations

import logging

from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from apps.leads.models import Lead
from apps.leads.services.lead_status_service import invalidate_lead_counts_cache

logger = logging.getLogger(__name__)

CRM_PUSH_FIELDS = {"first_name", "last_name", "display_name", "email", "phone", "company", "job_title", "assigned_to", "assigned_to_id", "event_name"}
# CRMs also carry the provisioned event fields (hubspot_properties, crm_fields),
# so a change to any of them pushes the lead again.
CRM_EVENT_PUSH_FIELDS = CRM_PUSH_FIELDS | {
    "event",
    "event_id",
    "event_interest_level",
    "tags",
    "decision_maker",
    "decision_role",
    "notes",
    "next_follow_up_date",
    "linkedin_url",
}


@receiver(post_save, sender=Lead)
@receiver(post_delete, sender=Lead)
def clear_lead_counts_cache(sender, instance, **kwargs):
    if instance.workspace_id:
        invalidate_lead_counts_cache(instance.workspace_id)
        # Event card lead counts and dashboard KPIs are cached too.
        try:
            from apps.dashboard.services.cache_version import (
                invalidate_workspace_dashboard_cache,
            )
            from apps.events.services.list_cache import (
                invalidate_workspace_active_events_cache,
            )

            invalidate_workspace_active_events_cache(instance.workspace_id)
            invalidate_workspace_dashboard_cache(instance.workspace_id)
        except Exception:
            logger.exception("Failed to invalidate lead-dependent caches")


def _lead_change_needs_crm_push(created, kwargs) -> bool:
    update_fields = kwargs.get("update_fields")
    if kwargs.get("raw"):
        return False
    if update_fields is not None and not created:
        return bool(CRM_EVENT_PUSH_FIELDS.intersection(update_fields))
    return True


def _auto_push(provider_key: str, lead, created, kwargs) -> None:
    """
    Push a saved lead to one CRM. Each connected CRM has its own
    "push captured leads" checkbox; see ``crm_auto_push`` for the rules.
    """
    if not _lead_change_needs_crm_push(created, kwargs):
        return
    from apps.integrations.services.crm_auto_push import auto_push_lead

    auto_push_lead(provider_key, lead)


@receiver(post_save, sender="leads.Lead")
def sync_lead_to_hubspot(sender, instance, created, **kwargs):
    _auto_push("hubspot", instance, created, kwargs)


@receiver(post_save, sender="leads.Lead")
def sync_lead_to_pipedrive(sender, instance, created, **kwargs):
    _auto_push("pipedrive", instance, created, kwargs)


@receiver(post_save, sender="leads.Lead")
def sync_lead_to_salesforce(sender, instance, created, **kwargs):
    _auto_push("salesforce", instance, created, kwargs)


@receiver(post_save, sender="leads.Lead")
def sync_lead_to_zoho_crm(sender, instance, created, **kwargs):
    _auto_push("zoho-crm", instance, created, kwargs)


@receiver(post_save, sender="leads.Lead")
def sync_lead_to_attio(sender, instance, created, **kwargs):
    _auto_push("attio", instance, created, kwargs)


@receiver(post_save, sender="leads.Lead")
def sync_lead_to_microsoft_dynamics_365(sender, instance, created, **kwargs):
    _auto_push("microsoft-dynamics-365", instance, created, kwargs)


@receiver(post_save, sender="leads.LeadNote")
def sync_lead_note_to_hubspot(sender, instance, created, **kwargs):
    """
    A new or edited note changes the lead's "Event Notes" in
    HubSpot (the latest note), so the lead is pushed again.
    """
    update_fields = kwargs.get("update_fields")
    if update_fields is not None and not created and "body" not in update_fields:
        return
    lead = instance.lead
    if lead is None:
        return
    from apps.integrations.services.crm_auto_push import auto_push_lead

    auto_push_lead("hubspot", lead)


@receiver(post_save, sender="leads.Lead")
def score_lead_on_create(sender, instance, created, raw=False, **kwargs):
    """Give every new lead a score, whichever path created it.

    Several creation paths (forms, imports, CRM syncs, ticket purchases) never
    computed one, so those leads had no score and never showed as hot.
    Runs after commit, in the background, and only when no score exists yet.
    """
    if not created or raw:
        return
    if instance.lead_score is not None or instance.ai_lead_score is not None:
        return
    from django.db import transaction

    from apps.leads.tasks import score_new_lead

    lead_id = str(instance.pk)

    def _enqueue():
        try:
            score_new_lead.delay(lead_id)
        except Exception:
            logger.exception("Could not queue scoring for lead %s", lead_id)

    transaction.on_commit(_enqueue)
