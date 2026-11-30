"""On-demand Apollo enrichment for event intelligence entities."""

from __future__ import annotations

import logging
from typing import Any

from django.utils import timezone

from apps.integrations.services.apollo_mapping import (
    build_person_enrichment_fields,
    firmographics_from_org,
    resolve_company_domain,
)
from apps.integrations.services.apollo_service import ApolloService
from apps.leads.services.enrichment import (
    apollo_reveal_params_for_workspace,
    build_apollo_match_params,
)
from apps.events.models.intelligence import EventIntelligenceEntity
from apps.integrations.services.apollo_urls import normalize_apollo_linkedin_url

logger = logging.getLogger(__name__)


def enrich_intelligence_entity(entity: EventIntelligenceEntity) -> dict[str, Any]:
    """
    Enrich a single intelligence row via Apollo.
    Speakers/attendees → person; sponsors/exhibitors → organization.
    """
    entity.enrichment_status = EventIntelligenceEntity.EnrichmentStatus.IN_PROGRESS
    entity.save(update_fields=["enrichment_status", "updated_at"])

    from apps.billing.services.credits.context import credits_scope

    workspace_id = getattr(getattr(entity, "event", None), "workspace_id", None)

    with credits_scope(
        workspace_id=workspace_id,
        feature="intelligence_enrich",
        reference_type="intelligence_entity",
        reference_id=str(entity.id),
    ):
        return _enrich_intelligence_entity(entity)


def _enrich_intelligence_entity(entity: EventIntelligenceEntity) -> dict[str, Any]:
    try:
        if entity.entity_type in (
            EventIntelligenceEntity.EntityType.SPONSOR,
            EventIntelligenceEntity.EntityType.EXHIBITOR,
            EventIntelligenceEntity.EntityType.OTHER,
        ):
            payload = _enrich_org(entity)
        else:
            payload = _enrich_person(entity)
    except Exception as exc:
        logger.exception("Intelligence enrich failed for %s", entity.id)
        payload = {
            "status": "failed",
            "reason": str(exc),
            "enriched_at": timezone.now().isoformat(),
        }

    entity.enrichment_data = payload
    entity.enrichment_status = (
        EventIntelligenceEntity.EnrichmentStatus.COMPLETED
        if payload.get("status") == "completed"
        else EventIntelligenceEntity.EnrichmentStatus.FAILED
    )
    # Backfill useful fields when missing
    if payload.get("status") == "completed":
        if not entity.website and payload.get("website"):
            entity.website = payload["website"][:2000]
        if not entity.linkedin_url and payload.get("linkedin_url"):
            entity.linkedin_url = payload["linkedin_url"][:2000]
        if not entity.photo_url and payload.get("photo_url"):
            entity.photo_url = payload["photo_url"][:2000]
        if not entity.company and payload.get("company"):
            entity.company = payload["company"][:512]
    entity.save(
        update_fields=[
            "enrichment_data",
            "enrichment_status",
            "website",
            "linkedin_url",
            "photo_url",
            "company",
            "updated_at",
        ]
    )
    return payload


def _enrich_org(entity: EventIntelligenceEntity) -> dict[str, Any]:
    domain = resolve_company_domain(
        website_url=entity.website or None,
        primary_domain=None,
        email=None,
    )
    org_data, status = ApolloService.enrich_organization(
        domain=domain,
        name=entity.company or entity.name or None,
        website=entity.website or None,
    )
    if not org_data:
        return {
            "status": "failed",
            "reason": "organization_not_found",
            "apollo_status": status,
            "enriched_at": timezone.now().isoformat(),
        }
    fields = firmographics_from_org(org_data)
    return {
        "status": "completed",
        "kind": "organization",
        "apollo_status": status,
        "enriched_at": timezone.now().isoformat(),
        **fields,
    }


def _workspace_for_entity(entity: EventIntelligenceEntity):
    event = getattr(entity, "event", None)
    if event is not None and getattr(event, "workspace", None) is not None:
        return event.workspace
    if entity.event_id:
        from apps.events.models import Event

        event = (
            Event.objects.select_related("workspace")
            .filter(id=entity.event_id)
            .first()
        )
        return event.workspace if event else None
    return None


def _enrich_person(entity: EventIntelligenceEntity) -> dict[str, Any]:
    workspace = _workspace_for_entity(entity)
    reveal = apollo_reveal_params_for_workspace(workspace, include_phone=False)
    linkedin = normalize_apollo_linkedin_url(entity.linkedin_url or "") or (
        entity.linkedin_url or ""
    ).strip()
    params = build_apollo_match_params(
        display_name=entity.name or "",
        company=entity.company or "",
        linkedin_url=linkedin or None,
        reveal_personal_emails=reveal.get("reveal_personal_emails"),
    )
    identity_keys = {
        k
        for k in params
        if k
        not in (
            "reveal_personal_emails",
            "reveal_phone_number",
            "webhook_url",
        )
    }
    if not identity_keys:
        return {
            "status": "failed",
            "reason": "no_match_keys",
            "enriched_at": timezone.now().isoformat(),
        }

    person_data, status = ApolloService.match_person_params(**params)
    if not person_data:
        return {
            "status": "failed",
            "reason": "person_not_found",
            "apollo_status": status,
            "enriched_at": timezone.now().isoformat(),
        }
    fields = build_person_enrichment_fields(person_data)
    return {
        "status": "completed",
        "kind": "person",
        "apollo_status": status,
        "enriched_at": timezone.now().isoformat(),
        **fields,
    }
