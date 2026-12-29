"""The live view: what each agent is doing right now, what is waiting for it,
when it runs next, and the hand-offs between agents.

Everything is derived from real state (running AgentRuns, prospect stages,
due enrollments, reply triage, mailbox capacity), never simulated.
"""

from __future__ import annotations

from datetime import datetime

from django.db.models import Q
from django.utils import timezone

from apps.email_campaigns.models import EmailReply, EmailSendLog, EnrollmentStatus, SendLogStatus, SequenceEnrollment
from apps.outbound.models import AgentEvent, AgentRun, AutopilotCampaign, AutostartJob, CampaignLead, ReplyTriage
from apps.outbound.services import agent_runs, credits
from apps.outbound.services.autostart import healthy_workspace_mailboxes, latest_job
from apps.outbound.services.autopilot import PAUSE_BY_TEAM, USER_PAUSE_REASONS, WAITING_MAILBOX

AGENT_ORDER = ["atlas", "scout", "quill", "relay", "echo"]
TEAM_PAUSE_REASON = PAUSE_BY_TEAM

Stage = CampaignLead.Stage
Status = AutopilotCampaign.Status

# Event kinds that hand work from one agent to the next.
HANDOFFS = {
    "segment_created": ("atlas", "scout"),
    "found_prospect": ("scout", "quill"),
    "wrote_email": ("quill", "relay"),
    "queued_email": ("quill", "relay"),
    "reply_received": ("relay", "echo"),
    "drafted_reply": ("echo", "you"),
    "command": ("you", "atlas"),
}


def _iso(value) -> str | None:
    return value.isoformat() if isinstance(value, datetime) else value


def _plural(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else (many or one + 's')}"


def _blocker(workspace_id, campaigns) -> str:
    job = latest_job(workspace_id)
    if job and job.status == AutostartJob.Status.WAITING and job.blocker:
        return job.blocker
    if campaigns and not healthy_workspace_mailboxes(workspace_id):
        return "mailbox"
    if campaigns and credits.available_credits(workspace_id) < credits.cost_per_lead():
        return "credits"
    return ""


def _capacity(workspace_id) -> dict | None:
    mailboxes = healthy_workspace_mailboxes(workspace_id)
    if not mailboxes:
        return None
    limit = sum(int(getattr(m, "effective_daily_limit", 0) or 0) for m in mailboxes)
    today = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    used = EmailSendLog.objects.filter(
        workspace_id=workspace_id,
        status=SendLogStatus.SENT,
        sent_at__gte=today,
        mailbox_connection__in=mailboxes,
    ).count()
    return {"used": used, "limit": limit}


def _run_payload(run: AgentRun | None, *, finished: bool = False) -> dict | None:
    if run is None:
        return None
    # Agents that work in a loop record each step (what they searched, read, checked).
    trace = {"steps": run.steps or [], "cost_usd": float(run.cost_usd or 0)} if run.steps else {}
    if finished:
        return {
            "label": run.label,
            "result": run.result or run.detail,
            "finished_at": _iso(run.finished_at),
            "status": "failed" if run.status == AgentRun.Status.FAILED else "done",
            **trace,
        }
    return {
        "label": run.label,
        "detail": run.detail,
        "started_at": _iso(run.started_at),
        "progress": {"done": run.progress_done, "total": run.progress_total},
        **trace,
    }


def build(workspace_id) -> dict:
    now = timezone.now()
    agent_runs.expire_stale(workspace_id)
    scheduler = agent_runs.scheduler_state()

    campaigns = list(
        AutopilotCampaign.objects.filter(workspace_id=workspace_id)
        .exclude(status__in=(Status.STOPPED, Status.COMPLETED))
        .select_related("icp")
    )
    live = [c for c in campaigns if c.status == Status.ACTIVE]
    paused = [c for c in campaigns if c.status == Status.PAUSED]
    # Set up before a mailbox: still finding people and writing their emails.
    finding = [c for c in campaigns if c.status == Status.DRAFT and c.auto_created]
    # Paused by you: nothing can run (drafts still draft sample emails, which
    # costs credits) and at least one segment was paused by you, from the
    # team button or one at a time.
    team_paused = not any(c.status in (Status.ACTIVE, Status.DRAFT) for c in campaigns) and any(
        c.pause_reason in USER_PAUSE_REASONS for c in paused
    )
    blocker = _blocker(workspace_id, campaigns)
    sequence_ids = [c.email_sequence_id for c in campaigns if c.email_sequence_id]

    # Queues.
    need_prospects = sum(1 for c in live if not (c.icp and c.icp.is_exhausted))
    locked = CampaignLead.objects.filter(campaign__in=campaigns, stage=Stage.LOCKED).count()
    to_write = CampaignLead.objects.filter(
        campaign__in=campaigns, stage__in=(Stage.SOURCED, Stage.ENRICHED, Stage.VERIFIED)
    ).count()
    active_enrollments = SequenceEnrollment.objects.filter(
        sequence_id__in=sequence_ids, status=EnrollmentStatus.ACTIVE, next_send_at__isnull=False
    )
    due_now = active_enrollments.filter(next_send_at__lte=now).count()
    scheduled = active_enrollments.filter(next_send_at__gt=now).count()
    replies = EmailReply.objects.filter(sequence_enrollment__sequence_id__in=sequence_ids)
    to_read = replies.filter(Q(triage__isnull=True) | Q(triage__action=ReplyTriage.Action.PENDING)).count()
    awaiting = ReplyTriage.objects.filter(workspace_id=workspace_id, action=ReplyTriage.Action.DRAFT_READY).count()

    capacity = _capacity(workspace_id)
    next_tick = _iso(scheduler["next_tick_at"])

    runs = AgentRun.objects.filter(workspace_id=workspace_id)
    out = []
    for agent in AGENT_ORDER:
        current = runs.filter(agent=agent, status=AgentRun.Status.RUNNING).order_by("-started_at").first()
        last = runs.filter(agent=agent).exclude(status=AgentRun.Status.RUNNING).order_by("-finished_at").first()
        recent = [
            {"id": str(e.id), "at": _iso(e.created_at), "text": e.text, "kind": e.kind}
            for e in AgentEvent.objects.filter(workspace_id=workspace_id, agent=agent).order_by("-created_at", "-id")[:5]
        ]

        status, note, queue, cap = "idle", "", [], None
        if agent == "atlas":
            queue = [
                {"key": "segments_live", "label": "Live segments", "count": len(live)},
                {"key": "segments_paused", "label": "Paused segments", "count": len(paused)},
            ]
            if blocker == "credits":
                status, note = "blocked", "Out of credits: the team is paused until you top up"
            elif campaigns and not live and finding:
                note = f"{_plural(len(finding), 'segment')} finding people until a mailbox is connected"
            elif campaigns and not live:
                status = "waiting"
                note = "You paused the whole team" if team_paused else "Every segment is paused"
            elif not campaigns:
                note = "No segments yet: give the team your website to start"
            else:
                note = f"Watching {_plural(len(live), 'live segment')} and moving effort to what replies"
        elif agent == "scout":
            queue = [
                {"key": "segments_need_prospects", "label": "Segments to search", "count": need_prospects},
                {"key": "locked", "label": "Locked prospects", "count": locked},
            ]
            if blocker == "credits":
                status, note = "blocked", "Out of credits: can't unlock new people"
            elif locked:
                status, note = "blocked", (
                    f"{_plural(locked, 'prospect')} locked: Apollo has paused prospecting "
                    "until the payment issue on the Apollo account is fixed"
                )
            elif live and not need_prospects:
                note = "Every live segment has run out of new people"
            else:
                note = "Looks for more matching people on each run"
        elif agent == "quill":
            queue = [{"key": "to_write", "label": "Prospects to write to", "count": to_write}]
            if blocker == "credits":
                status, note = "blocked", "Out of credits: can't write new openers"
            elif to_write:
                note = f"{_plural(to_write, 'prospect')} waiting for a first line"
            else:
                note = "Writes a personal first line for each new prospect"
        elif agent == "relay":
            queue = [
                {"key": "due_now", "label": "Due now", "count": due_now},
                {"key": "scheduled", "label": "Scheduled", "count": scheduled},
            ]
            cap = capacity
            if blocker == "mailbox":
                status, note = "blocked", "Waiting for a mailbox to send from"
            elif blocker == "credits":
                status, note = "blocked", "Out of credits: sending is paused"
            elif cap and cap["limit"] and cap["used"] >= cap["limit"]:
                note = "Reached today's safe sending limit; continues tomorrow"
            else:
                note = "Sends a few at a time, inside safe daily limits"
        elif agent == "echo":
            queue = [
                {"key": "to_read", "label": "Replies to read", "count": to_read},
                {"key": "awaiting_approval", "label": "Waiting for your approval", "count": awaiting},
            ]
            if awaiting:
                status = "waiting"
                note = f"{_plural(awaiting, 'reply draft')} waiting for your approval"
            else:
                note = "Reads every reply the moment it arrives"

        if current is not None:
            status = "running"

        out.append({
            "id": agent,
            "status": status,
            "current": _run_payload(current),
            "last_run": _run_payload(last, finished=True),
            "queue": queue,
            "next_run_at": None if agent == "echo" or team_paused else next_tick,
            "note": note,
            "capacity": cap,
            "recent": recent,
        })

    handoffs = [
        {
            "id": str(e.id),
            "from": HANDOFFS[e.kind][0],
            "to": HANDOFFS[e.kind][1],
            "at": _iso(e.created_at),
            "text": e.text,
        }
        for e in AgentEvent.objects.filter(workspace_id=workspace_id, kind__in=HANDOFFS.keys()).order_by(
            "-created_at", "-id"
        )[:10]
    ]

    return {
        "now": _iso(now),
        "paused": team_paused,
        "scheduler": {
            "interval_seconds": scheduler["interval_seconds"],
            "last_tick_at": _iso(scheduler["last_tick_at"]),
            "next_tick_at": next_tick,
        },
        "summary": {
            "working": sum(1 for a in out if a["status"] == "running"),
            # Only things the user can act on in For you. A blocked agent (e.g.
            # Apollo billing hold) is reported separately, not as "on you".
            "waiting_on_you": sum(1 for a in out if a["status"] == "waiting"),
            "blocked": sum(1 for a in out if a["status"] == "blocked"),
        },
        "agents": out,
        "handoffs": handoffs,
    }


def set_team_paused(workspace_id, paused: bool) -> list[str]:
    """Pause every segment that can spend credits (live ones and drafts, which
    draft sample emails), or resume the ones you paused.

    Resume undoes the team pause; when there is none (each segment was paused
    on its own) it resumes every segment you paused. Returns human-readable
    problems (e.g. a segment that couldn't resume).
    """
    from apps.outbound.services import autopilot

    problems: list[str] = []
    if paused:
        from apps.outbound.services import agent_events as ev

        targets = AutopilotCampaign.objects.filter(workspace_id=workspace_id, status__in=(Status.ACTIVE, Status.DRAFT))
        to_pause = list(targets.values_list("id", "name"))
        targets.update(status=Status.PAUSED, pause_reason=TEAM_PAUSE_REASON, updated_at=timezone.now())
        # A bulk update skips the save signal, so say it in each segment's log here.
        for campaign_id, name in to_pause:
            ev.log(workspace_id, ev.ATLAS, "segment_paused", f'Paused "{name}": you paused the whole team', campaign=campaign_id)
        return problems

    mine = AutopilotCampaign.objects.filter(workspace_id=workspace_id, status=Status.PAUSED)
    reasons = (TEAM_PAUSE_REASON,) if mine.filter(pause_reason=TEAM_PAUSE_REASON).exists() else USER_PAUSE_REASONS
    has_credits = credits.available_credits(workspace_id) >= credits.cost_per_lead()
    for campaign in mine.filter(pause_reason__in=reasons):
        if not autopilot.healthy_mailboxes(campaign):
            if campaign.auto_created:
                # Back to waiting: connecting a mailbox starts it.
                campaign.status = Status.DRAFT
                campaign.pause_reason = WAITING_MAILBOX
                campaign.save(update_fields=["status", "pause_reason", "updated_at"])
            else:
                problems.append(f'Connect a mailbox to resume "{campaign.name}"')
            continue
        if not has_credits:
            problems.append(f'Add credits to resume "{campaign.name}"')
            continue
        campaign.status = Status.ACTIVE
        campaign.pause_reason = ""
        campaign.save(update_fields=["status", "pause_reason", "updated_at"])
        autopilot.ensure_sequence_active(campaign)
    return problems
