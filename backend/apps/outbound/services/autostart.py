"""One-step autostart: the customer gives a website (or a description) and the
agent does the rest.

    learn      analyze the website -> CompanyProfile
    segments   1-3 ICPs ranked by fit, sized with Apollo
    prospects  one autopilot campaign per segment, first prospects sourced
    emails     sequence written + a personalized opener per prospect
    send       with a mailbox and credits: campaigns go live

Without a mailbox the job waits (blocker "mailbox") after drafting sample
prospects; connecting one (signals.py) starts sending. Without credits it waits
on "credits" and a top-up resumes it. Each step is resumable: re-running a job
skips steps already marked done.
"""

from __future__ import annotations

import logging

from django.db import transaction
from django.utils import timezone

from apps.email_campaigns.models import MailboxConnection
from apps.outbound.models import AutopilotCampaign, AutostartJob, CampaignLead, CompanyProfile, ICP
from apps.outbound.services import ai, apollo_sourcing, credits

logger = logging.getLogger(__name__)

STEPS = [
    ("learn", "Learning what you sell"),
    ("segments", "Figuring out who buys it"),
    ("prospects", "Finding the right people"),
    ("emails", "Writing personal emails"),
    ("send", "Sending and booking meetings"),
]
MAX_SEGMENTS = 5
# You may keep up to this many segments while reviewing (Atlas proposes MAX_SEGMENTS).
MAX_REVIEW_SEGMENTS = 5
MAX_CHAT_TEXT = 1000
MAX_EXPANSIONS_PER_ROOT = 3

Status = AutostartJob.Status
Blocker = AutostartJob.Blocker


class AutostartBlocked(Exception):
    def __init__(self, blocker: str, message: str):
        super().__init__(message)
        self.blocker = blocker


def initial_steps() -> list[dict]:
    return [{"key": k, "label": label, "status": "pending", "detail": ""} for k, label in STEPS]


def job_payload(job: AutostartJob | None) -> dict | None:
    if not job:
        return None
    return {
        "id": str(job.id),
        "status": job.status,
        "blocker": job.blocker or "",
        "error": job.error,
        "website_url": job.website_url,
        "description": job.description,
        "company": job.company or {},
        "started_at": job.started_at.isoformat() if job.started_at else None,
        "finished_at": job.finished_at.isoformat() if job.finished_at else None,
        "campaign_ids": [str(cid) for cid in job.campaigns.values_list("id", flat=True)],
        "steps": job.steps or initial_steps(),
        "review": review_payload(job) if job.review_segments else None,
        "audience": job.audience or {},
    }


def review_payload(job: AutostartJob) -> dict:
    """What the review screen shows: the proposed segments, the meeting link
    and the conversation with Atlas."""
    from apps.outbound.api.serializers import ICPSerializer

    profile = CompanyProfile.objects.filter(workspace_id=job.workspace_id).first()
    icps = sorted(job.icps.all(), key=lambda i: (-(i.fit_score or 0), i.created_at))
    return {
        "approved": bool(job.approved_at),
        "segments": ICPSerializer(icps, many=True).data,
        "booking_url": profile.booking_url if profile else "",
        "chat": job.chat or [],
        "max_segments": MAX_REVIEW_SEGMENTS,
        "sample_size": job.sample_size,
        "cost_per_lead": float(credits.cost_per_lead() or 0),
        "has_mailbox": bool(healthy_workspace_mailboxes(job.workspace_id)),
    }


def latest_job(workspace_id, site: str | None = None) -> AutostartJob | None:
    """The newest run; with site (a host like "acme.io"), the newest run for that website."""
    jobs = AutostartJob.objects.filter(workspace_id=workspace_id)
    if not site:
        return jobs.first()
    site = site_host(site)
    return next((j for j in jobs.exclude(website_url="") if site_host(j.website_url) == site), None)


def site_host(url: str) -> str:
    """ "https://www.Acme.io/x" -> "acme.io" (same as the app's folders)."""
    from urllib.parse import urlparse

    raw = (url or "").strip()
    if not raw:
        return ""
    host = urlparse(raw if "://" in raw else f"https://{raw}").hostname or raw
    return host.lower().removeprefix("www.")


COMPANY_FIELDS = (
    "company_name", "summary", "offering", "value_props", "proof_points",
    "target_customers", "competitors", "tone",
)


def company_snapshot(profile: CompanyProfile) -> dict:
    """The profile as it is now, kept on a run so its project keeps its own company."""
    return {
        **{k: getattr(profile, k) for k in COMPANY_FIELDS},
        "website_url": profile.website_url,
        "logo_url": profile.logo_url,
    }


def update_company(job: AutostartJob, data: dict) -> dict:
    """Change what this run's project knows about its company."""
    company = dict(job.company or {})
    for k in COMPANY_FIELDS:
        if k not in data:
            continue
        v = data[k]
        if k in ("value_props", "proof_points", "target_customers", "competitors"):
            if not isinstance(v, list):
                raise ReviewError(f"{k} must be a list.")
            v = [str(x).strip()[:300] for x in v if str(x).strip()][:20]
        else:
            v = str(v or "").strip()[: 255 if k in ("company_name", "tone") else 5000]
        company[k] = v
    job.company = company
    job.save(update_fields=["company"])
    return company


def healthy_workspace_mailboxes(workspace_id) -> list:
    return [m for m in MailboxConnection.objects.filter(workspace_id=workspace_id) if m.can_send]


def _set_step(job: AutostartJob, key: str, status: str, detail: str | None = None) -> None:
    steps = job.steps or initial_steps()
    for step in steps:
        if step["key"] == key:
            step["status"] = status
            if detail is not None:
                step["detail"] = detail[:300]
    job.steps = steps
    job.save(update_fields=["steps"])
    _mirror_step(job, key, status, detail)


STEP_AGENT = {"learn": "atlas", "segments": "atlas", "prospects": "scout", "emails": "quill", "send": "relay"}


def _mirror_step(job: AutostartJob, key: str, status: str, detail: str | None) -> None:
    """Show the setup step on the live agents view as that agent's work."""
    from apps.outbound.models import AgentRun
    from apps.outbound.services import agent_runs

    agent = STEP_AGENT.get(key)
    if not agent:
        return
    label = dict(STEPS).get(key, key)
    try:
        open_run = (
            AgentRun.objects.filter(
                workspace_id=job.workspace_id, agent=agent, label=label, status=AgentRun.Status.RUNNING
            )
            .order_by("-started_at")
            .first()
        )
        if status == "running":
            if open_run is None:
                agent_runs.start(job.workspace_id, agent, label, detail=detail or "")
            return
        if open_run is not None:
            agent_runs.close(
                open_run,
                status="failed" if status == "failed" else "done",
                result=(detail or ("Waiting on you" if status == "blocked" else "Done")),
            )
    except Exception:
        logger.exception("Could not mirror autostart step %s", key)


def _step_status(job: AutostartJob, key: str) -> str:
    for step in job.steps or []:
        if step["key"] == key:
            return step["status"]
    return "pending"


def _finish(job: AutostartJob, status: str, *, blocker: str = "", error: str = "") -> None:
    job.status = status
    job.blocker = blocker
    job.error = error[:1000]
    if status in (Status.DONE, Status.FAILED):
        job.finished_at = timezone.now()
    job.save(update_fields=["status", "blocker", "error", "finished_at"])


# ------------------------------------------------------------------ start


def start(
    workspace, *, user=None, website_url: str = "", description: str = "", booking_url: str = "", review: bool = False,
    audience: dict | None = None,
) -> AutostartJob:
    """Record the inputs, create the job and queue the run (after commit)."""
    profile, _ = CompanyProfile.objects.get_or_create(workspace=workspace)
    fields = ["updated_at"]
    if website_url:
        profile.website_url = website_url
        fields.append("website_url")
    if description:
        profile.description = description
        fields.append("description")
    if booking_url:
        profile.booking_url = booking_url
        fields.append("booking_url")
    profile.save(update_fields=fields)

    job = AutostartJob.objects.create(
        workspace=workspace,
        website_url=website_url,
        description=description,
        steps=initial_steps(),
        review_segments=review,
        audience=audience or {},
        created_by=user if getattr(user, "pk", None) else None,
    )
    dispatch(job)
    return job


def dispatch(job: AutostartJob) -> None:
    from apps.outbound.tasks import run_autostart

    job_id = str(job.id)
    transaction.on_commit(lambda: run_autostart.delay(job_id))


# -------------------------------------------------------------------- run


def apply_analysis(profile: CompanyProfile, analysis: ai.CompanyAnalysis, *, source_text: str = "", logo_url: str | None = None) -> None:
    profile.company_name = analysis.company_name[:255]
    if logo_url is not None:
        profile.logo_url = logo_url[:1000]
    profile.summary = analysis.summary
    profile.offering = analysis.offering
    profile.value_props = analysis.value_props
    profile.proof_points = analysis.proof_points
    profile.target_customers = analysis.target_customers
    profile.competitors = analysis.competitors
    profile.tone = analysis.tone[:255]
    if source_text:
        profile.source_text = source_text
    profile.status = CompanyProfile.Status.READY
    profile.error = ""
    profile.analyzed_at = timezone.now()
    profile.save()


def create_icps(workspace_id, drafts: list, *, user_id=None) -> list[ICP]:
    """Replace unused AI suggestions with these drafts, best fit first."""
    ICP.objects.filter(
        workspace_id=workspace_id, source=ICP.Source.WEBSITE_AI, campaigns__isnull=True
    ).delete()
    ranked = sorted(drafts, key=lambda d: getattr(d, "fit_score", 0) or 0, reverse=True)[:MAX_SEGMENTS]
    return [_icp_from_draft(workspace_id, d, user_id=user_id) for d in ranked]


def _icp_from_draft(workspace_id, draft, *, user_id=None, parent: ICP | None = None) -> ICP:
    return ICP.objects.create(
        workspace_id=workspace_id,
        name=draft.name[:255],
        description=draft.description,
        source=ICP.Source.WEBSITE_AI,
        filters={k: v for k, v in draft.filters.model_dump().items() if v},
        persona=draft.persona.model_dump(),
        exclusions=draft.exclusions.model_dump(),
        fit_score=max(0, min(100, int(getattr(draft, "fit_score", 0) or 0))) or None,
        parent=parent,
        created_by_id=user_id,
    )


def _learn(job: AutostartJob, profile: CompanyProfile, user_id) -> ai.CompanyAnalysis:
    from apps.outbound.services.website import WebsiteFetchError, fetch_site_text

    _set_step(job, "learn", "running", "Reading your website" if job.website_url else "Reading your description")
    profile.status = CompanyProfile.Status.ANALYZING
    profile.error = ""
    profile.save(update_fields=["status", "error", "updated_at"])

    text = ""
    site_meta: dict = {}
    if job.website_url:
        try:
            text = fetch_site_text(job.website_url, meta=site_meta)
        except WebsiteFetchError as exc:
            raise ai.AIError(str(exc)) from exc
        if len(text) < 200:
            raise ai.AIError("The website has too little readable text to analyze. Describe your business instead.")

    try:
        reservation = credits.reserve(job.workspace_id, credits.ACTION_COMPANY_ANALYZE, reference=job.website_url or "description")
    except credits.InsufficientCredits as exc:
        raise AutostartBlocked(Blocker.CREDITS, "Add credits to start.") from exc
    from apps.outbound.services.segment_history import past_segments

    past = past_segments(job.workspace_id)  # so Atlas proposes new segments, not these again
    try:
        analysis = (
            ai.analyze_company(job.website_url, text, past=past)
            if job.website_url
            else ai.describe_business(job.description, past=past)
        )
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=user_id)
    apply_analysis(profile, analysis, source_text=text, logo_url=site_meta.get("logo_url") if job.website_url else None)
    job.company = company_snapshot(profile)
    job.save(update_fields=["company"])
    _set_step(job, "learn", "done", profile.summary or profile.offering or profile.company_name)
    return analysis


def _segments(job: AutostartJob, analysis: ai.CompanyAnalysis | None, user_id) -> list[ICP]:
    if job.approved_at and job.icps.exists():
        return list(job.icps.all())  # you approved these; run them as they are
    from apps.outbound.services.segment_history import fresh, used_icps

    running = len(used_icps(job.workspace_id))
    _set_step(job, "segments", "running", f"Comparing with the {running} segments you already run" if running else "Scoring possible buyers")
    if analysis is not None:
        drafts, _repeats = fresh(job.workspace_id, analysis.icps)
        if not drafts:
            raise ai.AIError(
                "Atlas only came up with segments you already run. Try again, or describe a new buyer to go after."
            )
        icps = create_icps(job.workspace_id, drafts, user_id=user_id)
        for icp in icps:
            _apply_audience(job, icp)
    else:  # resumed run: learn already done
        icps = _job_icps(job)
    if not icps:
        raise ai.AIError("Could not find a buyer segment for this business.")
    for icp in icps:
        try:
            apollo_sourcing.preview(icp)
        except Exception:
            logger.warning("Apollo preview failed for ICP %s", icp.id, exc_info=True)
    job.icps.set(icps)
    parts = [f"{icp.name} ({icp.fit_score}%)" if icp.fit_score else icp.name for icp in icps]
    if job.review_segments and not job.approved_at:
        return icps  # run() stops here for your review
    new = " new" if running else ""
    _set_step(job, "segments", "done", f"Found {len(icps)}{new} segment{'s' if len(icps) != 1 else ''}: " + ", ".join(parts))
    return icps


def _apply_audience(job: AutostartJob, icp: ICP) -> None:
    """The include / exclude rules you gave when starting (or in the review chat)."""
    if job.audience:
        from apps.outbound.services import audience

        audience.apply(icp, job.audience)


def _job_icps(job: AutostartJob) -> list[ICP]:
    used = {c.icp_id for c in job.campaigns.all()}
    qs = ICP.objects.filter(workspace_id=job.workspace_id, source=ICP.Source.WEBSITE_AI, parent=None, is_active=True)
    icps = [i for i in qs if i.id in used or not i.campaigns.exists()]
    return sorted(icps, key=lambda i: i.fit_score or 0, reverse=True)[:MAX_SEGMENTS]


def _build_campaigns(job: AutostartJob, icps: list[ICP], user) -> list[AutopilotCampaign]:
    from apps.outbound.services.campaign_builder import auto_create_campaign

    mailboxes = healthy_workspace_mailboxes(job.workspace_id)
    existing = {c.icp_id: c for c in job.campaigns.all()}
    campaigns = []
    for icp in icps:
        campaign = existing.get(icp.id)
        if campaign is None:
            try:
                campaign = auto_create_campaign(
                    workspace=job.workspace,
                    icp=icp,
                    mailbox_ids=[m.id for m in mailboxes],
                    mode=AutopilotCampaign.Mode.AUTOPILOT,
                    user=user,
                    auto_created=True,
                    allow_no_mailbox=True,
                )
            except credits.InsufficientCredits as exc:
                raise AutostartBlocked(Blocker.CREDITS, "Add credits to write your emails.") from exc
            campaign.sample_size = job.sample_size
            update = ["sample_size", "updated_at"]
            if not mailboxes:
                campaign.pause_reason = "Connect a mailbox to start sending."
                update.append("pause_reason")
            campaign.save(update_fields=update)
            job.campaigns.add(campaign)
        campaigns.append(campaign)
    return campaigns


def _activate(campaign: AutopilotCampaign) -> None:
    from apps.outbound.services.autopilot import ensure_sequence_active, refresh_status, user_paused

    refresh_status(campaign)
    if user_paused(campaign):
        return  # the user paused it; only their resume restarts it
    if campaign.status in (AutopilotCampaign.Status.STOPPED, AutopilotCampaign.Status.COMPLETED):
        return
    campaign.status = AutopilotCampaign.Status.ACTIVE
    campaign.pause_reason = ""
    campaign.save(update_fields=["status", "pause_reason", "updated_at"])
    ensure_sequence_active(campaign)


def launch_segment(workspace, icp: ICP, *, user=None) -> AutopilotCampaign:
    """A segment the user built (a people search), run the way autostart runs
    its own: autopilot mode, every healthy mailbox, no review step.

    Without a mailbox the campaign waits in draft and connecting one starts it
    (on_mailbox_ready); without credits it pauses and a top-up resumes it. The
    first pass (sourcing + drafting) runs in the background either way, so the
    segment shows sample prospects right away. Launching the same segment twice
    returns the campaign already running it.
    """
    from apps.outbound.services.autopilot import PAUSE_OUT_OF_CREDITS
    from apps.outbound.services.campaign_builder import auto_create_campaign

    existing = (
        AutopilotCampaign.objects.filter(workspace=workspace, icp=icp)
        .exclude(status__in=(AutopilotCampaign.Status.STOPPED, AutopilotCampaign.Status.COMPLETED))
        .first()
    )
    if existing:
        return existing

    mailboxes = healthy_workspace_mailboxes(workspace.id)
    campaign = auto_create_campaign(
        workspace=workspace,
        icp=icp,
        mailbox_ids=[m.id for m in mailboxes],
        mode=AutopilotCampaign.Mode.AUTOPILOT,
        user=user,
        auto_created=True,
        allow_no_mailbox=True,
    )
    if not mailboxes:
        campaign.pause_reason = "Connect a mailbox to start sending."
        campaign.save(update_fields=["pause_reason", "updated_at"])
    elif credits.available_credits(workspace.id) < credits.cost_per_lead():
        campaign.status = AutopilotCampaign.Status.PAUSED
        campaign.pause_reason = PAUSE_OUT_OF_CREDITS
        campaign.save(update_fields=["status", "pause_reason", "updated_at"])
    else:
        _activate(campaign)

    from apps.outbound.tasks import run_autopilot_campaign

    campaign_id = str(campaign.id)
    transaction.on_commit(lambda: run_autopilot_campaign.delay(campaign_id, force=True))
    return campaign


def _first_tick(job: AutostartJob, campaigns: list[AutopilotCampaign], can_send: bool) -> None:
    from apps.outbound.services.autopilot import run_campaign

    _set_step(job, "prospects", "running", "Searching for people who match each segment")
    _set_step(job, "emails", "running", "Writing a personal first line for each person")
    stopped = []
    for campaign in campaigns:
        if can_send:
            _activate(campaign)
        try:
            result = run_campaign(campaign, force=True)
            if result.stopped:
                stopped.append(result.stopped)
        except Exception:
            logger.exception("Autostart first tick failed for campaign %s", campaign.id)

    leads = CampaignLead.objects.filter(campaign__in=campaigns).exclude(
        stage__in=(CampaignLead.Stage.SKIPPED, CampaignLead.Stage.FAILED, CampaignLead.Stage.SOURCED)
    )
    companies = []
    for cl in leads.select_related("lead")[:50]:
        name = (cl.lead.company if cl.lead else "") or (cl.preview or {}).get("company", "")
        if name and name not in companies:
            companies.append(name)
    total = leads.count()
    if companies:
        extra = total - min(2, len(companies))
        detail = ", ".join(companies[:2]) + (f" +{extra} more" if extra > 0 else "")
    elif "out_of_credits" in stopped:
        detail = "Paused: out of credits"
    elif any("not enabled for the platform Apollo" in s for s in stopped):
        detail = "Prospect search is not enabled for the Apollo API key (403). Use a key with People Search access."
    elif any("unavailable" in s for s in stopped):
        detail = "Prospect search is busy; autopilot will keep trying"
    else:
        detail = "Searching; new people are added every 15 minutes"
    _set_step(job, "prospects", "done", detail)
    drafted = leads.exclude(personalization={}).count()
    _set_step(job, "emails", "done", f"{drafted} email{'s' if drafted != 1 else ''} drafted" if drafted else "Email sequence written")
    if "out_of_credits" in stopped and not total:
        raise AutostartBlocked(Blocker.CREDITS, "Add credits to find prospects.")


def run(job_id) -> AutostartJob | None:
    job = AutostartJob.objects.select_related("workspace", "created_by").filter(pk=job_id).first()
    if not job or job.status == Status.DONE:
        return job
    if job.status != Status.RUNNING:
        _finish(job, Status.RUNNING)
    user = job.created_by
    user_id = getattr(user, "id", None)
    profile, _ = CompanyProfile.objects.get_or_create(workspace_id=job.workspace_id)
    current = "learn"
    try:
        analysis = None
        if _step_status(job, "learn") != "done":
            analysis = _learn(job, profile, user_id)
        current = "segments"
        if _step_status(job, "segments") != "done" or not job.campaigns.exists():
            icps = _segments(job, analysis, user_id)
        else:
            icps = [c.icp for c in job.campaigns.select_related("icp")]
        if job.review_segments and not job.approved_at:
            from apps.outbound.services.segment_history import used_icps

            running = len(used_icps(job.workspace_id))
            found = f"Atlas found {len(icps)} new segment{'s' if len(icps) != 1 else ''}" + (
                f", different from the {running} you already run" if running else ""
            )
            _set_step(job, "segments", "review", found + ". Pick, edit and approve them to start.")
            _finish(job, Status.WAITING, blocker=Blocker.REVIEW)
            return job
        current = "prospects"
        campaigns = _build_campaigns(job, icps, user)
        mailboxes = healthy_workspace_mailboxes(job.workspace_id)
        can_send = bool(mailboxes) and credits.available_credits(job.workspace_id) >= credits.cost_per_lead()
        if _step_status(job, "prospects") != "done":
            _first_tick(job, campaigns, can_send)
        current = "send"
        if not mailboxes:
            _set_step(job, "send", "blocked", "Connect a mailbox to start sending")
            _finish(job, Status.WAITING, blocker=Blocker.MAILBOX)
        elif credits.available_credits(job.workspace_id) < credits.cost_per_lead():
            _set_step(job, "send", "blocked", "Add credits to keep sending")
            _finish(job, Status.WAITING, blocker=Blocker.CREDITS)
        else:
            for campaign in campaigns:
                _activate(campaign)
            _set_step(job, "send", "done", _send_detail(mailboxes))
            _finish(job, Status.DONE)
    except AutostartBlocked as exc:
        _set_step(job, current, "blocked", str(exc))
        _finish(job, Status.WAITING, blocker=exc.blocker)
    except ai.AIError as exc:
        _fail(job, profile, current, str(exc))
    except Exception:
        logger.exception("Autostart job %s failed", job.id)
        _fail(job, profile, current, "Something went wrong. Try again.")
    return job


def _send_detail(mailboxes) -> str:
    names = ", ".join(m.email_address for m in mailboxes[:2])
    more = f" +{len(mailboxes) - 2} more" if len(mailboxes) > 2 else ""
    return f"Live: sending from {names}{more}"


def _fail(job: AutostartJob, profile: CompanyProfile, step: str, message: str) -> None:
    _set_step(job, step, "failed", message)
    if step == "learn":
        profile.status = CompanyProfile.Status.FAILED
        profile.error = message[:1000]
        profile.save(update_fields=["status", "error", "updated_at"])
    _finish(job, Status.FAILED, error=message)


# --------------------------------------------------------------- unblock


def on_mailbox_ready(mailbox: MailboxConnection) -> list:
    """A mailbox can send: attach it to every autostart campaign and go live."""
    from apps.outbound.services.campaign_builder import attach_mailboxes

    campaigns = AutopilotCampaign.objects.filter(
        workspace_id=mailbox.workspace_id, auto_created=True
    ).exclude(status__in=(AutopilotCampaign.Status.STOPPED, AutopilotCampaign.Status.COMPLETED))
    has_credits = credits.available_credits(mailbox.workspace_id) >= credits.cost_per_lead()
    activated = []
    for campaign in campaigns:
        if not campaign.mailboxes.filter(pk=mailbox.pk).exists():
            attach_mailboxes(campaign, [mailbox])
        waiting = campaign.status == AutopilotCampaign.Status.DRAFT or (
            campaign.status == AutopilotCampaign.Status.PAUSED
            and campaign.pause_reason in ("Connect a mailbox to start sending.", "No healthy mailbox to send from.")
        )
        if waiting and has_credits:
            _activate(campaign)
            activated.append(campaign.id)
    for job in AutostartJob.objects.filter(
        workspace_id=mailbox.workspace_id, status=Status.WAITING, blocker=Blocker.MAILBOX
    ):
        if has_credits:
            _set_step(job, "send", "done", _send_detail([mailbox]))
            _finish(job, Status.DONE)
        else:
            _set_step(job, "send", "blocked", "Add credits to keep sending")
            _finish(job, Status.WAITING, blocker=Blocker.CREDITS)
    return activated


def on_credits_added(workspace_id) -> list:
    """Credits are available again: resume paused campaigns and waiting jobs."""
    from apps.outbound.services.autopilot import resume_credit_paused

    if credits.available_credits(workspace_id) < credits.cost_per_lead():
        return []
    resumed = resume_credit_paused(workspace_id)
    for job in AutostartJob.objects.filter(workspace_id=workspace_id, status=Status.WAITING, blocker=Blocker.CREDITS):
        if _step_status(job, "prospects") != "done":
            # Blocked before the pipeline finished: run the remaining steps.
            _finish(job, Status.RUNNING)
            dispatch(job)
            continue
        if healthy_workspace_mailboxes(workspace_id):
            for campaign in job.campaigns.all():
                _activate(campaign)
                resumed.append(campaign.id)
            _set_step(job, "send", "done", _send_detail(healthy_workspace_mailboxes(workspace_id)))
            _finish(job, Status.DONE)
        else:
            _set_step(job, "send", "blocked", "Connect a mailbox to start sending")
            _finish(job, Status.WAITING, blocker=Blocker.MAILBOX)
    return resumed


# -------------------------------------------------------------- expansion


def _root(icp: ICP) -> ICP:
    seen = set()
    while icp.parent_id and icp.id not in seen:
        seen.add(icp.id)
        icp = icp.parent
    return icp


def expansion_count(root: ICP) -> int:
    count, frontier = 0, [root.id]
    while frontier:
        children = list(ICP.objects.filter(parent_id__in=frontier).values_list("id", flat=True))
        count += len(children)
        frontier = children
    return count


def expand_campaign(campaign: AutopilotCampaign) -> AutopilotCampaign | None:
    """Create a lookalike segment + campaign for an exhausted autostart campaign."""
    from apps.outbound.services.campaign_builder import auto_create_campaign, icp_payload, profile_payload
    from apps.outbound.services.optimizer import segment_stats

    icp = campaign.icp
    if icp.expansions.exists():
        return None  # already expanded once from this ICP
    root = _root(icp)
    if expansion_count(root) >= MAX_EXPANSIONS_PER_ROOT:
        return None
    profile = CompanyProfile.objects.filter(workspace_id=campaign.workspace_id).first()
    st = segment_stats(campaign)
    covered = [icp_payload(i) for i in ICP.objects.filter(workspace_id=campaign.workspace_id, is_active=True)[:10]]
    draft = ai.expand_icp(
        profile_payload(profile),
        {**icp_payload(icp), "filters": icp.filters, "exclusions": icp.exclusions},
        {"sent": st.sent, "replies": st.replies, "positive": st.positive},
        covered=covered,
    )
    new_icp = _icp_from_draft(campaign.workspace_id, draft, user_id=campaign.created_by_id, parent=icp)
    # A lookalike keeps who its parent leaves out (countries, projects, lists);
    # its parent's included people are already on the parent.
    kept = {k: (icp.exclusions or {}).get(k) for k in ("countries", "projects", "lists") if (icp.exclusions or {}).get(k)}
    if kept:
        new_icp.exclusions = {**(new_icp.exclusions or {}), **kept}
        new_icp.save(update_fields=["exclusions", "updated_at"])
    new_campaign = auto_create_campaign(
        workspace=campaign.workspace,
        icp=new_icp,
        mailbox_ids=list(campaign.mailboxes.values_list("id", flat=True)),
        mode=campaign.mode,
        user=campaign.created_by,
        auto_created=True,
        allow_no_mailbox=True,
    )
    for job in campaign.autostart_jobs.all():
        job.campaigns.add(new_campaign)
    if campaign.status == AutopilotCampaign.Status.ACTIVE and new_campaign.mailboxes.exists():
        _activate(new_campaign)
    return new_campaign


# ------------------------------------------------------------------ review


class ReviewError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _reviewable(job: AutostartJob) -> None:
    if job.blocker != Blocker.REVIEW or job.approved_at:
        raise ReviewError("These segments are already running.", 409)


def _clean_booking_url(url: str) -> str:
    from apps.outbound.services.website import normalize_url

    url = (url or "").strip()
    if not url:
        return ""
    if " " in url or "." not in url:
        raise ReviewError("That meeting link doesn't look right. Paste the full link, e.g. https://cal.com/you.")
    return normalize_url(url)[:500]


MAX_SAMPLE = 5000


def clean_sample_size(value) -> int:
    """People to find before a mailbox: 0 means all of them."""
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise ReviewError("Choose how many people to find.")
    if n < 0 or n > MAX_SAMPLE:
        raise ReviewError(f"Choose between 1 and {MAX_SAMPLE:,} people, or all of them.")
    return n


def approve(job: AutostartJob, icp_ids: list, *, booking_url: str | None = None, sample_size=None) -> AutostartJob:
    """You picked the segments to run (and maybe a meeting link): carry on."""
    _reviewable(job)
    ids = {str(i) for i in icp_ids}
    chosen = [i for i in job.icps.all() if str(i.id) in ids]
    if not chosen:
        raise ReviewError("Pick at least one segment to start.")
    if len(chosen) > MAX_REVIEW_SEGMENTS:
        raise ReviewError(f"Pick up to {MAX_REVIEW_SEGMENTS} segments.")
    if booking_url is not None:
        profile, _ = CompanyProfile.objects.get_or_create(workspace_id=job.workspace_id)
        profile.booking_url = _clean_booking_url(booking_url)
        profile.save(update_fields=["booking_url", "updated_at"])
    fields = ["approved_at", "status", "blocker"]
    if sample_size is not None:
        job.sample_size = clean_sample_size(sample_size)
        fields.append("sample_size")
    job.icps.set(chosen)
    names = ", ".join(i.name for i in chosen)
    _set_step(job, "segments", "done", f"You approved {len(chosen)} segment{'s' if len(chosen) != 1 else ''}: {names}")
    job.approved_at = timezone.now()
    job.status = Status.RUNNING
    job.blocker = ""
    job.save(update_fields=fields)
    dispatch(job)
    return job


def _apply_revision(job: AutostartJob, rev: ai.SegmentRevision, existing: dict, user_id) -> ICP:
    filters = {k: v for k, v in rev.filters.model_dump().items() if v}
    icp = existing.get(rev.id)
    fit = max(0, min(100, int(rev.fit_score or 0))) or None
    if icp is None:
        icp = ICP.objects.create(
            workspace_id=job.workspace_id, name=rev.name[:255], description=rev.description,
            source=ICP.Source.WEBSITE_AI, filters=filters, persona=rev.persona.model_dump(),
            exclusions={}, fit_score=fit, created_by_id=user_id,
        )
        _apply_audience(job, icp)
        changed = True
    else:
        changed = icp.filters != filters
        icp.name, icp.description = rev.name[:255] or icp.name, rev.description or icp.description
        icp.filters, icp.persona = filters or icp.filters, rev.persona.model_dump()
        icp.fit_score = fit or icp.fit_score
        icp.save()
    if changed:
        try:
            apollo_sourcing.preview(icp)
        except Exception:
            logger.warning("Apollo preview failed for ICP %s", icp.id, exc_info=True)
    return icp


def chat(job: AutostartJob, message: str, *, user=None) -> dict:
    """Ask Atlas to change the proposed segments. Returns Atlas's reply."""
    from apps.outbound.api.serializers import ICPSerializer
    from apps.outbound.services.campaign_builder import profile_payload

    _reviewable(job)
    text = (message or "").strip()[:MAX_CHAT_TEXT]
    if not text:
        raise ReviewError("Tell Atlas what to change.")
    profile = CompanyProfile.objects.filter(workspace_id=job.workspace_id).first()
    current = list(job.icps.all())
    existing = {str(i.id): i for i in current}
    segments = [
        {k: v for k, v in ICPSerializer(i).data.items() if k in ("id", "name", "description", "filters", "persona", "fit_score", "estimated_total")}
        for i in current
    ]
    try:
        reservation = credits.reserve(job.workspace_id, credits.ACTION_AGENT_COMMAND, reference=f"autostart-chat:{job.id}")
    except credits.InsufficientCredits as exc:
        raise ReviewError("Not enough credits. Add credits to chat with Atlas.", 402) from exc
    try:
        result = ai.revise_segments(profile_payload(profile) if profile else {}, segments, job.chat or [], text)
    except ai.AIError as exc:
        credits.release(reservation)
        raise ReviewError(str(exc), 503) from exc
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=getattr(user, "id", None))

    user_id = getattr(user, "id", None)
    from apps.outbound.services import audience

    said = audience.from_prompt(text, job.workspace_id, current_site=job.website_url)
    if said:
        job.audience = audience.merge(job.audience, said)
        job.save(update_fields=["audience"])
    kept = [_apply_revision(job, rev, existing, user_id) for rev in result.segments[:MAX_REVIEW_SEGMENTS] if rev.name.strip()]
    if kept:
        job.icps.set(kept)
    if said:
        for icp in job.icps.all():
            audience.apply(icp, said)
    reply = result.reply.strip() or "Done."
    if said:
        reply += " " + audience.rules_summary(said)
    if result.booking_url and profile:
        try:
            profile.booking_url = _clean_booking_url(result.booking_url)
            profile.save(update_fields=["booking_url", "updated_at"])
        except ReviewError:
            reply += " That meeting link didn't look right, so I didn't save it."
    now = timezone.now().isoformat()
    job.chat = [*(job.chat or []), {"role": "user", "text": text, "at": now}, {"role": "atlas", "text": reply, "at": now}][-40:]
    job.save(update_fields=["chat"])
    return {"reply": reply, "review": review_payload(job)}
