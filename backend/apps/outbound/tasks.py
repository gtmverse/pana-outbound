"""Celery tasks for outbound autopilot."""

from __future__ import annotations

import logging

from celery import shared_task
from django.utils import timezone

logger = logging.getLogger(__name__)


@shared_task(name="apps.outbound.tasks.run_active_autopilot_campaigns")
def run_active_autopilot_campaigns() -> dict:
    from apps.outbound.services.autopilot import run_active_campaigns

    return run_active_campaigns()


@shared_task(name="apps.outbound.tasks.run_autopilot_campaign", time_limit=900, soft_time_limit=840)
def run_autopilot_campaign(campaign_id: str) -> dict:
    from apps.outbound.services.autopilot import run_campaign_locked

    result = run_campaign_locked(campaign_id)
    return result.__dict__ if result else {"status": "skipped"}


@shared_task(name="apps.outbound.tasks.analyze_company_profile", time_limit=600, soft_time_limit=570)
def analyze_company_profile(workspace_id: str, user_id: str | None = None) -> dict:
    """Crawl the website, build the company profile and suggest ICPs."""
    from apps.outbound.models import CompanyProfile, ICP
    from apps.outbound.services import ai, credits
    from apps.outbound.services.website import WebsiteFetchError, fetch_site_text

    profile = CompanyProfile.objects.filter(workspace_id=workspace_id).first()
    if not profile:
        return {"status": "not_found"}

    def fail(message: str) -> dict:
        profile.status = CompanyProfile.Status.FAILED
        profile.error = message[:1000]
        profile.save(update_fields=["status", "error", "updated_at"])
        return {"status": "failed", "error": message}

    try:
        text = fetch_site_text(profile.website_url)
    except WebsiteFetchError as exc:
        return fail(str(exc))
    if len(text) < 200:
        return fail("The website has too little readable text to analyze.")

    try:
        reservation = credits.reserve(workspace_id, credits.ACTION_COMPANY_ANALYZE, reference=profile.website_url)
    except credits.InsufficientCredits:
        return fail("Not enough credits to analyze the website.")
    try:
        analysis = ai.analyze_company(profile.website_url, text)
    except ai.AIError as exc:
        credits.release(reservation)
        return fail(str(exc))
    except Exception:
        credits.release(reservation)
        logger.exception("Company analysis failed for workspace %s", workspace_id)
        return fail("Analysis failed. Try again.")
    credits.confirm(reservation, user_id=user_id)

    profile.company_name = analysis.company_name[:255]
    profile.summary = analysis.summary
    profile.offering = analysis.offering
    profile.value_props = analysis.value_props
    profile.proof_points = analysis.proof_points
    profile.target_customers = analysis.target_customers
    profile.competitors = analysis.competitors
    profile.tone = analysis.tone[:255]
    profile.source_text = text
    profile.status = CompanyProfile.Status.READY
    profile.error = ""
    profile.analyzed_at = timezone.now()
    profile.save()

    # Replace earlier unused suggestions; keep any ICP already used by a campaign.
    ICP.objects.filter(
        workspace_id=workspace_id, source=ICP.Source.WEBSITE_AI, campaigns__isnull=True
    ).delete()
    for draft in analysis.icps[:3]:
        ICP.objects.create(
            workspace_id=workspace_id,
            name=draft.name[:255],
            description=draft.description,
            source=ICP.Source.WEBSITE_AI,
            filters={k: v for k, v in draft.filters.model_dump().items() if v},
            persona=draft.persona.model_dump(),
            exclusions=draft.exclusions.model_dump(),
            created_by_id=user_id,
        )
    return {"status": "ready", "icps": len(analysis.icps[:3])}
