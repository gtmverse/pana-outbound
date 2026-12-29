"""Atlas's strategy agent: a daily review of every segment, with the power to act.

The rule-based optimizer still runs every tick (labels, capacity weights,
pausing segments that got nothing at all). Once a day Atlas looks deeper: what
each segment sends, who replied and what they said, and decides whether to
pause a segment, bring one back, try a new one, or rewrite a segment's emails.

Every action is a tool with its own guard, and each kind of change is allowed
at most once per review:
- pause: only after the segment has had a fair test, never the last live one
- resume: only segments Atlas or the optimizer paused, never ones you paused
- add: only below MAX_LIVE_SEGMENTS, in the most hands-on mode you use
  (manual if any segment is manual, else review-first if any reviews first)
- rewrite: only a segment that has sent enough without a positive reply

Manual segments are yours: you write and send their emails, so Atlas never
pauses them or rewrites their emails.
"""

from __future__ import annotations

import json
import logging
from datetime import timedelta

from django.utils import timezone
from pydantic import BaseModel, Field

from apps.outbound.models import AgentRun, AutopilotCampaign, CompanyProfile, ReplyTriage
from apps.outbound.services import agent_events, agent_loop, credits, optimizer

logger = logging.getLogger(__name__)

Status = AutopilotCampaign.Status

Mode = AutopilotCampaign.Mode

LABEL = "Daily strategy review"
REVIEW_EVERY = timedelta(hours=24)
# A review that failed (OpenAI busy or down) is tried again after this, not the next day.
RETRY_FAILED_AFTER = timedelta(hours=1)
LIMITS = agent_loop.Limits(max_steps=10, max_cost_usd=0.10, max_seconds=180, max_web_searches=0)
MAX_LIVE_SEGMENTS = 5
PAUSED_BY_ATLAS = "Paused by Atlas: "
MIN_SENT_TO_PAUSE = optimizer.LEARNING_MIN_SENT
MIN_SENT_TO_REWRITE = optimizer.UNDERPERFORMING_MIN_SENT


class NoArgs(BaseModel):
    pass


class SegmentId(BaseModel):
    segment_id: str


class PauseSegment(BaseModel):
    segment_id: str
    reason: str = Field(description="One sentence the user will see, e.g. 'No replies after 120 emails to agencies'.")


class AddSegment(BaseModel):
    description: str = Field(description="Who to target, in plain words: titles, industry, company size, region.")
    why: str = Field(description="One sentence: what in the results suggests this segment.")


class RewriteEmails(BaseModel):
    segment_id: str
    angle: str = Field(description="The new angle for this segment's emails, one or two sentences.")


class Report(BaseModel):
    summary: str = Field(description="Two or three sentences for the user: how outbound is going and what you changed.")
    observations: list[str] = Field(description="Up to 4 specific things you noticed in the results.")


INSTRUCTIONS = """You are Atlas, the strategist of an outbound sales team. Once a day you review every segment
(a target audience with its own email sequence) and decide what to change.

How to work:
- Start with list_segments. Look closer at segments with get_segment (their emails and what replies said).
- Act only on evidence. Segments with few emails sent are still learning: leave them alone.
- Good reasons to act: a segment sent many emails with no positive replies (pause it or rewrite its angle);
  replies show a different audience is interested (add a segment for them); a paused segment's problem is fixed.
- Segments in "manual" mode are run by the user, who writes and sends their emails: never pause them or
  rewrite their emails. Learn from their results all the same.
- Each kind of action can be used at most once per review. Doing nothing is a fine outcome.
- Finish with a short report for the user."""


def _campaigns(workspace_id):
    return AutopilotCampaign.objects.filter(workspace_id=workspace_id).exclude(
        status__in=[Status.STOPPED, Status.COMPLETED]
    ).select_related("icp")


def _segment_row(c: AutopilotCampaign) -> dict:
    st = optimizer.segment_stats(c)
    icp = c.icp
    return {
        "segment_id": str(c.id),
        "name": c.name,
        "status": c.status,
        "mode": c.mode,
        "pause_reason": c.pause_reason,
        "performance": c.performance,
        "emails_sent": st.sent,
        "replies": st.replies,
        "positive_replies": st.positive,
        "meetings_or_interested": st.hot,
        "prospects": c.campaign_leads.count(),
        "days_running": (timezone.now() - c.created_at).days,
        "target": {
            "description": getattr(icp, "description", ""),
            "titles": ((icp.filters or {}).get("person_titles") or [])[:8] if icp else [],
            "industries": ((icp.filters or {}).get("organization_industries") or [])[:8] if icp else [],
            "angle": ((icp.persona or {}).get("angle") or "") if icp else "",
        },
    }


class _Review:
    """The tools for one review; keeps track of which changes were already made."""

    def __init__(self, workspace, user):
        self.workspace = workspace
        self.user = user
        self.done: set[str] = set()
        self.actions: list[str] = []

    def _campaign(self, segment_id: str) -> AutopilotCampaign | None:
        try:
            return _campaigns(self.workspace.id).filter(pk=segment_id).first()
        except Exception:
            return None

    def _once(self, kind: str) -> str | None:
        if kind in self.done:
            return f"You already used {kind} in this review."
        return None

    # -- read
    def list_segments(self, _args=None):
        rows = [_segment_row(c) for c in _campaigns(self.workspace.id)]
        live = sum(1 for r in rows if r["status"] == Status.ACTIVE)
        return {"segments": rows, "live_segments": live, "max_live_segments": MAX_LIVE_SEGMENTS,
                "credits_available": float(credits.available_credits(self.workspace.id))}

    def get_segment(self, args: SegmentId):
        c = self._campaign(args.segment_id)
        if c is None:
            return "No segment with that id."
        row = _segment_row(c)
        steps = []
        if c.email_sequence_id:
            from apps.outbound.services.autopilot import _sequence_brief

            steps = [{"step": b["step"], "subject": b["subject"], "body": b["body"][:600]} for b in _sequence_brief(c)]
        replies = list(
            ReplyTriage.objects.filter(campaign_lead__campaign=c)
            .exclude(intent="")
            .order_by("-created_at")
            .values("intent", "summary")[:12]
        )
        return {**row, "emails": steps, "recent_replies": replies}

    # -- act
    def pause_segment(self, args: PauseSegment):
        if (msg := self._once("pause_segment")):
            return msg
        c = self._campaign(args.segment_id)
        if c is None or c.status != Status.ACTIVE:
            return "That segment isn't running."
        if c.mode == Mode.MANUAL:
            return "Not paused: it is a manual segment; the user runs it."
        st = optimizer.segment_stats(c)
        if st.sent < MIN_SENT_TO_PAUSE:
            return f"Not paused: it has only sent {st.sent} emails; segments get at least {MIN_SENT_TO_PAUSE} before judging."
        if not _campaigns(self.workspace.id).filter(status=Status.ACTIVE).exclude(pk=c.pk).exists():
            return "Not paused: it is the only live segment."
        from apps.outbound.services.autopilot import pause

        pause(c, (PAUSED_BY_ATLAS + args.reason.strip())[:255])
        self.done.add("pause_segment")
        self.actions.append(f"Paused {c.name}: {args.reason.strip()}")
        return f"Paused {c.name}."

    def resume_segment(self, args: SegmentId):
        if (msg := self._once("resume_segment")):
            return msg
        c = self._campaign(args.segment_id)
        if c is None or c.status != Status.PAUSED:
            return "That segment isn't paused."
        reason = c.pause_reason or ""
        if not (reason.startswith(PAUSED_BY_ATLAS) or reason.startswith("Paused by optimizer")):
            return "Not resumed: it was paused by the user or for another reason (mailbox, credits, budget)."
        from apps.outbound.services.agent_command import _set_campaign_status

        res = _set_campaign_status(self.workspace.id, "resume_segment", str(c.id))
        if res.get("ok"):
            self.done.add("resume_segment")
            self.actions.append(f"Resumed {c.name}")
        return res.get("label") or "Done."

    def add_segment(self, args: AddSegment):
        if (msg := self._once("add_segment")):
            return msg
        if _campaigns(self.workspace.id).filter(status=Status.ACTIVE).count() >= MAX_LIVE_SEGMENTS:
            return f"Not added: there are already {MAX_LIVE_SEGMENTS} live segments."
        if credits.available_credits(self.workspace.id) < credits.cost_per_lead() * 10:
            return "Not added: not enough credits to find prospects for a new segment."
        from apps.outbound.services.agent_command import _add_segment

        profile = CompanyProfile.objects.filter(workspace_id=self.workspace.id).first()
        res = _add_segment(self.workspace, self.user, profile, args.description, mode=new_segment_mode(self.workspace.id))
        if res.get("ok"):
            self.done.add("add_segment")
            self.actions.append(f"{res.get('label')} ({args.why.strip()})")
        return res.get("label") or "Done."

    def rewrite_emails(self, args: RewriteEmails):
        if (msg := self._once("rewrite_emails")):
            return msg
        c = self._campaign(args.segment_id)
        if c is None or not c.email_sequence_id or c.icp is None:
            return "No segment with emails to rewrite."
        if c.mode == Mode.MANUAL:
            return "Not rewritten: it is a manual segment; the user writes its emails."
        st = optimizer.segment_stats(c)
        if st.sent < MIN_SENT_TO_REWRITE or st.positive > 0:
            return (f"Not rewritten: it needs {MIN_SENT_TO_REWRITE}+ emails sent without a positive reply "
                    f"(it has {st.sent} sent, {st.positive} positive).")
        rewritten = rewrite_sequence(c, args.angle.strip(), user=self.user)
        self.done.add("rewrite_emails")
        self.actions.append(f"Rewrote {c.name}'s emails: {args.angle.strip()}")
        return f"Rewrote {rewritten} emails for {c.name}. New prospects get the new angle."

    def tools(self) -> list[agent_loop.Tool]:
        T = agent_loop.Tool
        return [
            T("list_segments", "Every segment with its results so far.", NoArgs, self.list_segments,
              lambda a: "Reviewing every segment's results"),
            T("get_segment", "One segment's emails and what recent replies said.", SegmentId, self.get_segment,
              lambda a: f"Looking closer at {self._name(a.segment_id)}"),
            T("pause_segment", "Pause a running segment that isn't working.", PauseSegment, self.pause_segment,
              lambda a: f"Pausing {self._name(a.segment_id)}"),
            T("resume_segment", "Resume a segment Atlas or the optimizer paused.", SegmentId, self.resume_segment,
              lambda a: f"Resuming {self._name(a.segment_id)}"),
            T("add_segment", "Start a new segment for an audience the results point to.", AddSegment, self.add_segment,
              lambda a: f"Adding a segment: {a.description[:80]}"),
            T("rewrite_emails", "Rewrite a segment's emails around a new angle (new prospects only).", RewriteEmails,
              self.rewrite_emails, lambda a: f"Rewriting {self._name(a.segment_id)}'s emails"),
        ]

    def _name(self, segment_id: str) -> str:
        c = self._campaign(segment_id)
        return c.name if c else "a segment"


def new_segment_mode(workspace_id) -> str:
    """The most hands-on mode any segment uses, so Atlas never adds one that does more on its own."""
    modes = set(_campaigns(workspace_id).values_list("mode", flat=True))
    for mode in (Mode.MANUAL, Mode.REVIEW_FIRST):
        if mode in modes:
            return mode
    return Mode.AUTOPILOT


def rewrite_sequence(campaign: AutopilotCampaign, angle: str, *, user=None) -> int:
    """New shared emails for a segment around `angle` (charged like writing a sequence)."""
    from apps.outbound.services import ai
    from apps.outbound.services.campaign_builder import icp_payload, profile_payload, text_to_html

    icp = campaign.icp
    persona = dict(icp.persona or {})
    persona["angle"] = angle
    icp.persona = persona
    icp.save(update_fields=["persona", "updated_at"])
    steps = list(campaign.email_sequence.steps.order_by("step_order"))
    profile = CompanyProfile.objects.filter(workspace_id=campaign.workspace_id).first()
    reservation = credits.reserve(campaign.workspace_id, credits.ACTION_SEQUENCE_WRITE, reference=f"atlas-rewrite:{campaign.id}")
    try:
        draft = ai.write_sequence(profile_payload(profile), icp_payload(icp), steps=len(steps) or 3)
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=getattr(user, "id", None))
    for step, new in zip(steps, draft.steps):
        step.subject = new.subject[:500]
        step.body_html = text_to_html(new.body)
        step.save(update_fields=["subject", "body_html"])
    return min(len(steps), len(draft.steps))


def review_due(workspace_id) -> bool:
    """Once a day; a failed review is retried after RETRY_FAILED_AFTER."""
    now = timezone.now()
    runs = AgentRun.objects.filter(workspace_id=workspace_id, agent="atlas", label=LABEL)
    if runs.filter(started_at__gte=now - RETRY_FAILED_AFTER).exists():
        return False
    return not runs.filter(started_at__gte=now - REVIEW_EVERY).exclude(status=AgentRun.Status.FAILED).exists()


def review(workspace) -> dict | None:
    """Run today's review for a workspace. Returns {summary, actions} or None if it couldn't."""
    profile = CompanyProfile.objects.filter(workspace_id=workspace.id).first()
    campaigns = list(_campaigns(workspace.id))
    if not campaigns or not any(c.status == Status.ACTIVE for c in campaigns):
        return None
    user = next((c.created_by for c in campaigns if c.created_by_id), None) or getattr(workspace, "owner", None)
    session = _Review(workspace, user)
    seller = {
        "company": getattr(profile, "company_name", ""),
        "offering": getattr(profile, "offering", ""),
        "target_customers": getattr(profile, "target_customers", []),
    }
    try:
        result = agent_loop.run_agent(
            workspace_id=workspace.id,
            agent="atlas",
            label=LABEL,
            detail=f"Reviewing {len(campaigns)} segment{'s' if len(campaigns) != 1 else ''}",
            instructions=INSTRUCTIONS,
            input_text="<seller>\n" + json.dumps(seller, ensure_ascii=False, default=str) + "\n</seller>\nStart your daily review.",
            tools=session.tools(),
            finish=Report,
            finish_description="Your report for the user. Call once, at the end.",
            limits=LIMITS,
            summarize=lambda r: (r.summary or "Reviewed segments")[:300],
        )
    except agent_loop.AgentError as exc:
        logger.info("Atlas review skipped for workspace %s: %s", workspace.id, exc)
        return None
    summary = result.output.summary.strip()
    agent_events.log(workspace.id, "atlas", "strategy", summary or "Reviewed every segment")
    for action in session.actions:
        agent_events.log(workspace.id, "atlas", "strategy_action", action)
    return {"summary": summary, "actions": session.actions, "observations": result.output.observations}
