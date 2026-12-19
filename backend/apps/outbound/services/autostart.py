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
import re
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.email_campaigns.models import MailboxConnection
from apps.outbound.models import AutopilotCampaign, AutostartJob, CampaignLead, CompanyProfile, ICP
from apps.outbound.services import ai, apollo_sourcing, credits, team_pause

logger = logging.getLogger(__name__)

STEPS = [
    ("learn", "Learning what you sell"),
    ("segments", "Figuring out who buys it"),
    ("prospects", "Finding the right people"),
    ("emails", "Writing personal emails"),
    ("send", "Sending and booking meetings"),
]
MAX_SEGMENTS = 3
# A running job with no agent at work for this long is offered "Start over".
STALL_AFTER = timedelta(minutes=10)
MAX_EXPANSIONS_PER_ROOT = 3

Status = AutostartJob.Status
Blocker = AutostartJob.Blocker


class _Superseded(Exception):
    """The job was restarted (or ended) elsewhere while this run was going."""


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
        "started_at": job.started_at.isoformat() if job.started_at else None,
        "finished_at": job.finished_at.isoformat() if job.finished_at else None,
        "campaign_ids": [str(cid) for cid in job.campaigns.values_list("id", flat=True)],
        "steps": job.steps or initial_steps(),
        "stalled": is_stalled(job),
    }


def is_stalled(job: AutostartJob) -> bool:
    """Marked running, but nothing has happened for a while: the worker lost it
    (restarted or crashed mid-run) or never picked it up."""
    from apps.outbound.models import AgentRun

    if job.status != Status.RUNNING or not job.started_at:
        return False
    if timezone.now() - job.started_at < STALL_AFTER:
        return False
    return not AgentRun.objects.filter(workspace_id=job.workspace_id, status=AgentRun.Status.RUNNING).exists()


def latest_job(workspace_id) -> AutostartJob | None:
    return AutostartJob.objects.filter(workspace_id=workspace_id).first()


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
            elif detail is not None and open_run.detail != detail[:300]:
                open_run.detail = detail[:300]
                open_run.save(update_fields=["detail"])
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


def start(workspace, *, user=None, website_url: str = "", description: str = "", booking_url: str = "") -> AutostartJob:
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
        created_by=user if getattr(user, "pk", None) else None,
    )
    # Show the work on the live view right away, not only once a worker picks
    # the job up: until then the team would read as idle next to a "Working" job.
    _set_step(job, "learn", "running", "Starting")
    dispatch(job)
    return job


def dispatch(job: AutostartJob) -> None:
    from apps.outbound.tasks import run_autostart

    job_id = str(job.id)
    transaction.on_commit(lambda: run_autostart.delay(job_id))


# -------------------------------------------------------------------- run


def apply_analysis(profile: CompanyProfile, analysis: ai.CompanyAnalysis, *, source_text: str = "") -> None:
    profile.company_name = analysis.company_name[:255]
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
    if job.website_url:
        try:
            text = fetch_site_text(job.website_url)
        except WebsiteFetchError as exc:
            raise ai.AIError(str(exc)) from exc
        if len(text) < 200:
            raise ai.AIError("The website has too little readable text to analyze. Describe your business instead.")

    try:
        reservation = credits.reserve(job.workspace_id, credits.ACTION_COMPANY_ANALYZE, reference=job.website_url or "description")
    except credits.InsufficientCredits as exc:
        raise AutostartBlocked(Blocker.CREDITS, "Add credits to start.") from exc
    try:
        analysis = (
            ai.analyze_company(job.website_url, text) if job.website_url else ai.describe_business(job.description)
        )
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=user_id)
    apply_analysis(profile, analysis, source_text=text)
    _set_step(job, "learn", "done", profile.summary or profile.offering or profile.company_name)
    return analysis


def _segments(job: AutostartJob, analysis: ai.CompanyAnalysis | None, user_id) -> list[ICP]:
    _set_step(job, "segments", "running", "Scoring possible buyers")
    if analysis is not None:
        icps = create_icps(job.workspace_id, analysis.icps, user_id=user_id)
    else:  # resumed run: learn already done
        icps = _job_icps(job)
    if not icps:
        raise ai.AIError("Could not find a buyer segment for this business.")
    for icp in icps:
        try:
            apollo_sourcing.preview(icp)
        except Exception:
            logger.warning("Apollo preview failed for ICP %s", icp.id, exc_info=True)
    parts = [f"{icp.name} ({icp.fit_score}%)" if icp.fit_score else icp.name for icp in icps]
    _set_step(job, "segments", "done", f"Found {len(icps)} segment{'s' if len(icps) != 1 else ''}: " + ", ".join(parts))
    return icps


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
            if not mailboxes:
                campaign.pause_reason = "Connect a mailbox to start sending."
                campaign.save(update_fields=["pause_reason", "updated_at"])
            job.campaigns.add(campaign)
        campaigns.append(campaign)
    return campaigns


def _activate(campaign: AutopilotCampaign) -> None:
    from apps.outbound.services.autopilot import ensure_sequence_active

    if campaign.status in (AutopilotCampaign.Status.STOPPED, AutopilotCampaign.Status.COMPLETED):
        return
    if team_pause.is_paused(campaign.workspace_id):
        team_pause.hold(campaign)
        return
    campaign.status = AutopilotCampaign.Status.ACTIVE
    campaign.pause_reason = ""
    campaign.save(update_fields=["status", "pause_reason", "updated_at"])
    ensure_sequence_active(campaign)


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
    # Only a job still marked running runs: every dispatch sets that first, and
    # a late delivery for a job that was restarted, finished or held is ignored.
    if not job or job.status != Status.RUNNING:
        return job
    user = job.created_by
    user_id = getattr(user, "id", None)
    profile, _ = CompanyProfile.objects.get_or_create(workspace_id=job.workspace_id)
    current = "learn"
    try:
        analysis = None
        if _step_status(job, "learn") != "done":
            _hold_if_paused(job)
            analysis = _learn(job, profile, user_id)
        current = "segments"
        if _step_status(job, "segments") != "done" or not job.campaigns.exists():
            _hold_if_paused(job)
            icps = _segments(job, analysis, user_id)
        else:
            icps = [c.icp for c in job.campaigns.select_related("icp")]
        current = "prospects"
        _hold_if_paused(job)
        campaigns = _build_campaigns(job, icps, user)
        mailboxes = healthy_workspace_mailboxes(job.workspace_id)
        can_send = bool(mailboxes) and credits.available_credits(job.workspace_id) >= credits.cost_per_lead()
        if _step_status(job, "prospects") != "done":
            _first_tick(job, campaigns, can_send)
        current = "send"
        _hold_if_paused(job)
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
    except _Superseded:
        logger.info("Autostart job %s was restarted elsewhere; stopping this run", job.id)
    except AutostartBlocked as exc:
        _set_step(job, current, "blocked", str(exc))
        _finish(job, Status.WAITING, blocker=exc.blocker)
    except ai.AIError as exc:
        _fail(job, profile, current, str(exc))
    except Exception as exc:
        logger.exception("Autostart job %s failed", job.id)
        _fail(job, profile, current, describe_error(exc, current))
    return job


_SECRET_PATTERNS = [
    (re.compile(r"(\w+://)[^/@\s:]+:[^/@\s]+@"), r"\1***@"),  # user:password@ in URLs
    (re.compile(r"(?i)\b((?:api[_-]?)?key|token|secret|password|authorization)\b(\s*[=:]\s*)(?:bearer\s+|basic\s+)?\S+"), r"\1\2***"),
    (re.compile(r"\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{8,}"), "***"),  # API keys
]


def _redact(text: str) -> str:
    for pattern, repl in _SECRET_PATTERNS:
        text = pattern.sub(repl, text)
    return text


def describe_error(exc: Exception, step: str) -> str:
    """What went wrong, for the user: the real cause instead of a generic
    "Something went wrong", with credentials masked."""
    label = dict(STEPS).get(step, step)
    if isinstance(exc, apollo_sourcing.ApolloUnavailable):
        if exc.billing:
            return "Apollo has paused prospecting until the payment issue on the Apollo account is fixed."
        if exc.forbidden:
            return (
                f"Apollo rejected the API key (status {exc.status}). "
                "Check APOLLO_API_KEY on the API and worker services."
            )
        return f"{label}: Apollo didn't answer ({_redact(str(exc)) or 'no details'}). Try again in a few minutes."
    message = _redact(str(exc).strip())
    if "Fernet key" in message:
        return (
            "Saved connection details can't be read: FERNET_KEY on the worker is invalid "
            "or differs from the API service's."
        )
    detail = f"{type(exc).__name__}: {message}" if message else type(exc).__name__
    return f"{label} failed: {detail}"[:500]


def _hold_if_paused(job: AutostartJob) -> None:
    """Stop between steps while the team is paused; resuming picks up here.
    Also stops quietly if the job was restarted ("Start over") meanwhile, so an
    old run never works alongside its replacement."""
    current = AutostartJob.objects.filter(pk=job.pk).values_list("status", flat=True).first()
    if current != Status.RUNNING:
        raise _Superseded()
    if team_pause.is_paused(job.workspace_id):
        raise AutostartBlocked(Blocker.PAUSED, "Paused by you. Resume the team to continue.")


def on_team_resumed(workspace_id) -> list[str]:
    """Run setup jobs the team pause held, from the step they stopped at."""
    ids = []
    for job in AutostartJob.objects.filter(workspace_id=workspace_id, status=Status.WAITING, blocker=Blocker.PAUSED):
        _finish(job, Status.RUNNING)
        dispatch(job)
        ids.append(str(job.id))
    return ids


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
