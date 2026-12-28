"""Echo's reply agent: investigates before it answers.

Where the old reply step made one classification call, Echo can read the
seller's own site to answer a question accurately, look into the prospect's
company, and check the sender's Google Calendar when the prospect proposes a
time. Its answer is a ReplyDecision (plus a confirmed meeting time), and
reply_agent._apply still decides what happens: reply modes, confidence and
per-thread limits are unchanged. Booking happens only when the reply is sent.

Falls back to reply_ai.classify_and_draft if the agent can't finish.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone as dt_timezone

import requests
from django.utils import timezone
from pydantic import BaseModel, Field

from apps.outbound.services import agent_loop, quill_agent, reply_ai

logger = logging.getLogger(__name__)

LIMITS = agent_loop.Limits(max_steps=5, max_cost_usd=0.04, max_seconds=60, max_web_searches=2)
MEETING_MINUTES = 30
MAX_CALENDAR_DAYS = 14


class EchoDecision(reply_ai.ReplyDecision):
    meeting_start: str = Field(
        default="",
        description="ISO 8601 start (with offset) of a time the prospect proposed or accepted AND you confirmed "
        "is free with check_calendar. Empty otherwise.",
    )


class CheckCalendar(BaseModel):
    start: str = Field(description="ISO 8601 start of the window to check, with offset.")
    end: str = Field(description="ISO 8601 end of the window, at most 14 days after start.")


INSTRUCTIONS = reply_ai.SYSTEM + """

You are Echo, and you can investigate before you answer:
- If they ask something factual (pricing, features, integrations, who it's for), read the seller's website
  with read_page and answer from what it says. Never state anything the site or seller profile does not say.
- Use web search sparingly, only when knowing more about their company changes the answer.
- If they propose or accept a specific time and a calendar is connected, call check_calendar for that time.
  If it is free, accept it and set meeting_start. If it is busy, offer two free times from the calendar instead
  (or the booking link) and leave meeting_start empty.
- Then call finish with your decision. Most replies need one or two steps, or none."""


def _calendar_user(ctx):
    conn = getattr(ctx.enrollment, "sender_connection", None) if ctx.enrollment else None
    user = getattr(conn, "connected_by", None)
    if user is None and ctx.campaign_lead is not None:
        user = getattr(ctx.campaign_lead.campaign, "created_by", None)
    return user


def google_token(ctx):
    """(access token, user) for the sender's Google Calendar, or (None, None)."""
    from apps.integrations.services.calendar_service import CalendarService

    user = _calendar_user(ctx)
    workspace = getattr(ctx.reply, "workspace", None)
    if user is None or workspace is None:
        return None, None
    oauth = CalendarService.get_workspace_google_token(workspace, user)
    if oauth is None:
        return None, None
    try:
        return CalendarService.ensure_valid_token(oauth), user
    except Exception as exc:
        logger.info("Google Calendar token unavailable for %s: %s", getattr(user, "pk", None), exc)
        return None, None


def _parse_iso(value: str) -> datetime:
    dt = datetime.fromisoformat((value or "").strip().replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=dt_timezone.utc)


def busy_blocks(access_token: str, start: datetime, end: datetime) -> list[dict]:
    from apps.integrations.services.calendar_service import CalendarService

    resp = requests.post(
        f"{CalendarService.GOOGLE_CALENDAR_API}/freeBusy",
        headers={"Authorization": f"Bearer {access_token}"},
        json={"timeMin": start.isoformat(), "timeMax": end.isoformat(), "items": [{"id": "primary"}]},
        timeout=10,
    )
    resp.raise_for_status()
    return (((resp.json().get("calendars") or {}).get("primary") or {}).get("busy")) or []


def _tools(ctx, token: str | None) -> list[agent_loop.Tool]:
    tools = [
        agent_loop.Tool(
            name="read_page",
            description="Read one public web page as plain text (the seller's site, or the prospect's).",
            params=quill_agent.ReadPage,
            run=quill_agent._read_page,
            describe=lambda a: f"Reading {a.url[:120]}",
        )
    ]
    if token:
        def check(args: CheckCalendar):
            start, end = _parse_iso(args.start), _parse_iso(args.end)
            if end <= start:
                return "end must be after start."
            end = min(end, start + timedelta(days=MAX_CALENDAR_DAYS))
            busy = busy_blocks(token, start, end)
            return {"window": [start.isoformat(), end.isoformat()], "busy": busy,
                    "note": "Times not listed as busy are free."}

        tools.append(agent_loop.Tool(
            name="check_calendar",
            description="See when the sender is busy on their Google Calendar in a time window.",
            params=CheckCalendar,
            run=check,
            describe=lambda a: f"Checking the calendar around {a.start[:16].replace('T', ' ')}",
        ))
    return tools


def _input(ctx, *, profile, booking_url, sender_name, prospect, research, reply_subject, text, calendar) -> str:
    lead = ctx.lead
    lines = [
        "<seller_profile>", *(f"{k}: {v}" for k, v in profile.items() if v), "</seller_profile>",
        f"<seller_website>{getattr(ctx.profile, 'website_url', '') or 'unknown'}</seller_website>",
        f"<booking_link>{booking_url or 'none'}</booking_link>",
        f"<sender_name>{sender_name or ''}</sender_name>",
        f"<calendar>{'connected' if calendar else 'not connected (use the booking link)'}</calendar>",
        f"<now>{timezone.now().isoformat()}</now>",
        f"<prospect_time_zone>{getattr(lead, 'local_timezone', '') or 'unknown'}</prospect_time_zone>",
        "<prospect>", *(f"{k}: {v}" for k, v in prospect.items() if v), "</prospect>",
    ]
    if research:
        lines += ["<prospect_research>", json.dumps(research, ensure_ascii=False), "</prospect_research>"]
    lines.append("<thread_so_far>")
    for msg in ctx.thread[-8:]:
        lines += [f"[{msg['direction']}] {msg.get('subject') or ''}\n{(msg.get('body') or '')[:2000]}", "---"]
    lines += ["</thread_so_far>", "<new_reply>", f"Subject: {reply_subject}", text[:6000], "</new_reply>"]
    return "\n".join(lines)


def _research(ctx) -> dict:
    lead = ctx.lead
    account = getattr(lead, "account", None) if lead else None
    notes = {
        "company": (account.research or {}) if account else {},
        "person_notes": (((getattr(lead, "raw_payload", None) or {}).get("outbound") or {}).get("person_research")) or [],
    }
    return quill_agent.for_prompt(notes)


def decide(ctx, *, profile: dict, booking_url: str, sender_name: str, prospect: dict,
           reply_subject: str, text: str) -> EchoDecision:
    """Echo's decision for one reply. Falls back to the single-call classifier."""
    from apps.outbound.services import sandbox

    def plain() -> EchoDecision:
        d = reply_ai.classify_and_draft(
            profile=profile, booking_url=booking_url, sender_name=sender_name, prospect=prospect,
            thread=ctx.thread, reply_subject=reply_subject, reply_text=text,
        )
        return EchoDecision(**d.model_dump())

    if sandbox.ai_enabled():
        return plain()
    token, _user = google_token(ctx)
    who = prospect.get("name") or ctx.reply.from_email or "a prospect"
    try:
        result = agent_loop.run_agent(
            workspace_id=ctx.reply.workspace_id,
            agent="echo",
            label="Answering a reply",
            detail=f"Reading {who}'s reply",
            instructions=INSTRUCTIONS,
            input_text=_input(
                ctx, profile=profile, booking_url=booking_url, sender_name=sender_name, prospect=prospect,
                research=_research(ctx), reply_subject=reply_subject, text=text, calendar=bool(token),
            ),
            tools=_tools(ctx, token),
            finish=EchoDecision,
            finish_description="Your decision about this reply, with the answer to send if one is appropriate.",
            limits=LIMITS,
            web_search=True,
            campaign=ctx.campaign_lead.campaign if ctx.campaign_lead else None,
            summarize=lambda d: f"{who}: {d.intent.replace('_', ' ')}" + (" (meeting time confirmed)" if d.meeting_start else ""),
        )
    except agent_loop.AgentError as exc:
        logger.info("Echo agent fell back for reply %s: %s", ctx.reply.id, exc)
        return plain()
    decision = result.output
    decision.confidence = max(0, min(100, int(decision.confidence or 0)))
    if decision.meeting_start and not token:
        decision.meeting_start = ""  # no calendar: nothing was confirmed
    return decision


def book(triage, ctx) -> str:
    """Create the calendar event for triage.meeting_at. Returns the Meet link ('' if not booked)."""
    from apps.integrations.services.calendar_service import CalendarService

    if not triage.meeting_at or triage.meeting_link:
        return triage.meeting_link or ""
    attendee = (getattr(ctx.lead, "email", "") or ctx.reply.from_email or "").strip()
    token, _user = google_token(ctx)
    if not token or not attendee:
        return ""
    seller = getattr(ctx.profile, "company_name", "") or "Intro"
    company = getattr(ctx.lead, "company", "") or ""
    event = CalendarService.create_demo_event_with_meet(
        token,
        f"{seller} × {company}".strip(" ×") if company else f"{seller} intro call",
        triage.meeting_at,
        triage.meeting_at + timedelta(minutes=MEETING_MINUTES),
        attendee,
        description=triage.summary or "",
    )
    link = (event or {}).get("meeting_link") or (event or {}).get("html_link") or ""
    triage.meeting_link = link[:500]
    return triage.meeting_link
