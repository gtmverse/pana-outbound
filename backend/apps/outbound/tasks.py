"""Celery tasks for outbound autopilot."""

from __future__ import annotations

import logging

from celery import shared_task

logger = logging.getLogger(__name__)


@shared_task(name="apps.outbound.tasks.run_active_autopilot_campaigns")
def run_active_autopilot_campaigns() -> dict:
    from apps.outbound.services import agent_runs
    from apps.outbound.services.autopilot import run_active_campaigns

    agent_runs.record_tick()
    agent_runs.expire_stale()
    return run_active_campaigns()


@shared_task(name="apps.outbound.tasks.run_atlas_review", time_limit=300, soft_time_limit=270)
def run_atlas_review(workspace_id: str) -> dict:
    """Atlas's daily strategy review for one workspace."""
    from apps.outbound.services import atlas_agent
    from apps.workspaces.models import Workspace

    workspace = Workspace.objects.filter(pk=workspace_id).first()
    if workspace is None or not atlas_agent.review_due(workspace_id):
        return {"status": "skipped"}
    return atlas_agent.review(workspace) or {"status": "no_review"}


@shared_task(name="apps.outbound.tasks.run_autopilot_campaign", time_limit=900, soft_time_limit=840)
def run_autopilot_campaign(campaign_id: str, force: bool = False) -> dict:
    """force=True: the first pass over a campaign that is not live yet (no
    mailbox or credits), so the new segment still shows prospects."""
    from apps.outbound.services.autopilot import run_campaign_locked

    result = run_campaign_locked(campaign_id, force=force)
    return result.__dict__ if result else {"status": "skipped"}


@shared_task(name="apps.outbound.tasks.analyze_company_profile", time_limit=600, soft_time_limit=570)
def analyze_company_profile(workspace_id: str, user_id: str | None = None) -> dict:
    """Crawl the website, build the company profile and suggest ICPs."""
    from apps.outbound.models import CompanyProfile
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

    site_meta: dict = {}
    try:
        text = fetch_site_text(profile.website_url, meta=site_meta)
    except WebsiteFetchError as exc:
        return fail(str(exc))
    if len(text) < 200:
        return fail("The website has too little readable text to analyze.")

    try:
        reservation = credits.reserve(workspace_id, credits.ACTION_COMPANY_ANALYZE, reference=profile.website_url)
    except credits.InsufficientCredits:
        return fail("Not enough credits to analyze the website.")
    from apps.outbound.services.segment_history import fresh, past_segments

    try:
        analysis = ai.analyze_company(profile.website_url, text, past=past_segments(workspace_id))
    except ai.AIError as exc:
        credits.release(reservation)
        return fail(str(exc))
    except Exception:
        credits.release(reservation)
        logger.exception("Company analysis failed for workspace %s", workspace_id)
        return fail("Analysis failed. Try again.")
    credits.confirm(reservation, user_id=user_id)

    from apps.outbound.services.autostart import apply_analysis, create_icps

    apply_analysis(profile, analysis, source_text=text, logo_url=site_meta.get("logo_url", ""))
    drafts, _ = fresh(workspace_id, analysis.icps)  # never the segments you already run
    icps = create_icps(workspace_id, drafts, user_id=user_id)
    return {"status": "ready", "icps": len(icps)}


@shared_task(name="apps.outbound.tasks.run_autostart", time_limit=1800, soft_time_limit=1740)
def run_autostart(job_id: str) -> dict:
    """Website -> profile -> segments -> campaigns -> first prospects -> live."""
    from apps.outbound.services.autostart import run

    job = run(job_id)
    return {"status": job.status if job else "not_found"}


@shared_task(name="apps.outbound.tasks.run_event_search", time_limit=3600, soft_time_limit=3540)
def run_event_search(job_id: str) -> dict:
    """Event hashtags -> LinkedIn posts (Apify) -> people -> who-to-meet groups."""
    from apps.outbound.services.event_prospects import run_search

    job = run_search(job_id)
    return {"status": job.status if job else "not_found", "people": job.people_found if job else 0}


@shared_task(name="apps.outbound.tasks.run_event_add_prospects", time_limit=3600, soft_time_limit=3540)
def run_event_add_prospects(job_id: str) -> dict:
    """Picked event groups -> Apollo match -> prospects."""
    from apps.outbound.services.event_prospects import run_add_prospects

    job = run_add_prospects(job_id)
    return {"status": job.status if job else "not_found", "added": job.prospects_added if job else 0}
