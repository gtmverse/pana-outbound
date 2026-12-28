"""Reply agent: triage every inbound campaign reply and act on it.

interested / meeting / question  -> mark hot, auto-answer (reply_mode auto) or draft
objection / referral / other     -> draft for a human
not_interested                   -> stop the sequence
unsubscribe                      -> suppress the address workspace-wide
out_of_office / auto_reply       -> pause, resume the sequence after they're back
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from datetime import timezone as dt_timezone

from django.db import transaction
from django.utils import timezone
from django.utils.html import strip_tags

from apps.email_campaigns.models import (
    EmailReply,
    EmailSendLog,
    EnrollmentStatus,
    SendLogSource,
    SendLogStatus,
    SequenceEnrollment,
)
from apps.outbound.models import CampaignLead, CompanyProfile, ReplyTriage
from apps.outbound.services import credits

logger = logging.getLogger(__name__)

Intent = ReplyTriage.Intent
Action = ReplyTriage.Action
Stage = CampaignLead.Stage

ACTION_REPLY_AI = credits.ACTION_REPLY_AI
AUTO_SEND_MIN_CONFIDENCE = 70
MAX_AUTO_REPLIES_PER_THREAD = 2
OOO_DEFAULT_DAYS = 7

HOT_INTENTS = {Intent.INTERESTED, Intent.MEETING, Intent.QUESTION}
DRAFT_ONLY_INTENTS = {Intent.OBJECTION, Intent.REFERRAL, Intent.OTHER}
PAUSE_INTENTS = {Intent.OUT_OF_OFFICE, Intent.AUTO_REPLY}


class ReplyActionError(Exception):
    pass


# ------------------------------------------------------------------ text helpers

_QUOTE_MARKERS = [
    re.compile(r"^\s*On .{0,200}wrote:\s*$", re.I),
    re.compile(r"^\s*-{2,}\s*Original Message\s*-{2,}", re.I),
    re.compile(r"^\s*From:\s.+", re.I),
    re.compile(r"^\s*Sent from my ", re.I),
    re.compile(r"^_{5,}\s*$"),
]


def strip_quoted(text: str) -> str:
    """Drop the quoted history under a reply."""
    out: list[str] = []
    for line in (text or "").splitlines():
        if line.lstrip().startswith(">"):
            break
        if any(p.match(line) for p in _QUOTE_MARKERS):
            break
        out.append(line)
    return "\n".join(out).strip()


def reply_text(reply: EmailReply) -> str:
    raw = reply.body_text or strip_tags(reply.body_html or "") or reply.snippet or ""
    return strip_quoted(raw) or raw.strip()


_OOO_SUBJECT = re.compile(
    r"(automatic reply|auto(matic)?[- ]?reply|out of (the )?office|ooo\b|away from (the )?office|on vacation|on leave|abwesenheit|absence)",
    re.I,
)
_AUTO_SUBJECT = re.compile(
    r"(undeliverable|delivery status notification|mail delivery failed|returned mail|ticket (received|#)|we('ve| have) received your)",
    re.I,
)
_UNSUB = re.compile(
    r"\b(unsubscribe|remove me|take me off|stop emailing|stop e-?mailing me|do not (contact|email) me|don'?t (contact|email) me|opt[- ]?out)\b",
    re.I,
)


def precheck(subject: str, text: str) -> tuple[str, int] | None:
    """Rules that decide without AI. Returns (intent, confidence) or None."""
    subject = subject or ""
    if _AUTO_SUBJECT.search(subject):
        return Intent.AUTO_REPLY, 95
    if _OOO_SUBJECT.search(subject):
        return Intent.OUT_OF_OFFICE, 95
    body = (text or "")[:600]
    # Short messages that are clearly opt-outs; long ones go to the AI so
    # "don't unsubscribe me, I'm interested" is not misread.
    if len(body) <= 300 and _UNSUB.search(body):
        return Intent.UNSUBSCRIBE, 90
    if re.search(r"\b(out of (the )?office|I am currently away|I'?m currently away|limited access to (my )?email)\b", body, re.I):
        return Intent.OUT_OF_OFFICE, 85
    return None


def _parse_return_date(value) -> datetime | None:
    if not value:
        return None
    try:
        d = date.fromisoformat(str(value)[:10])
    except ValueError:
        return None
    return timezone.make_aware(datetime.combine(d, time(9, 0)))


# ------------------------------------------------------------------ context


@dataclass
class Context:
    reply: EmailReply
    enrollment: SequenceEnrollment | None
    lead: object | None
    campaign_lead: CampaignLead | None
    profile: CompanyProfile | None
    thread: list[dict] = field(default_factory=list)


def _campaign_lead_for(enrollment: SequenceEnrollment | None) -> CampaignLead | None:
    if not enrollment or not enrollment.lead_id:
        return None
    return (
        CampaignLead.objects.filter(lead_id=enrollment.lead_id, campaign__email_sequence_id=enrollment.sequence_id)
        .select_related("campaign")
        .first()
    )


def _render_step(step, opener: str) -> str:
    text = strip_tags((step.body_html or "").replace("<br>", "\n").replace("</p>", "\n"))
    return text.replace("{personalized_line}", opener or "").strip()


def build_thread(enrollment: SequenceEnrollment, *, exclude_reply_id=None, opener: str = "") -> list[dict]:
    items: list[tuple] = []
    sent_bodies = list(
        ReplyTriage.objects.filter(reply__sequence_enrollment=enrollment)
        .exclude(sent_body="")
        .order_by("handled_at")
        .values_list("sent_body", flat=True)
    )
    logs = (
        EmailSendLog.objects.filter(sequence_enrollment=enrollment, status=SendLogStatus.SENT)
        .select_related("sequence_step")
        .order_by("sent_at", "created_at")
    )
    for log in logs:
        ts = log.sent_at or log.created_at
        if log.source == SendLogSource.MANUAL_REPLY:
            body = sent_bodies.pop(0) if sent_bodies else "(reply sent)"
            items.append((ts, {"direction": "seller", "subject": "", "body": body}))
        elif log.sequence_step_id:
            step = log.sequence_step
            items.append((ts, {"direction": "seller", "subject": step.subject, "body": _render_step(step, opener)}))
    for r in EmailReply.objects.filter(sequence_enrollment=enrollment).exclude(id=exclude_reply_id):
        ts = r.received_at or r.detected_at
        items.append((ts, {"direction": "prospect", "subject": r.subject, "body": reply_text(r)}))
    items.sort(key=lambda x: x[0] or timezone.now())
    return [m for _, m in items]


def load_context(reply: EmailReply) -> Context:
    enrollment = None
    if reply.sequence_enrollment_id:
        enrollment = (
            SequenceEnrollment.objects.select_related("lead", "sequence", "sender_connection")
            .filter(id=reply.sequence_enrollment_id)
            .first()
        )
    cl = _campaign_lead_for(enrollment)
    profile = CompanyProfile.objects.filter(workspace_id=reply.workspace_id).first()
    opener = ((cl.personalization or {}).get("opener") or "") if cl else ""
    thread = build_thread(enrollment, exclude_reply_id=reply.id, opener=opener) if enrollment else []
    return Context(
        reply=reply,
        enrollment=enrollment,
        lead=enrollment.lead if enrollment else None,
        campaign_lead=cl,
        profile=profile,
        thread=thread,
    )


# ------------------------------------------------------------------ triage


def _claim(triage: ReplyTriage) -> bool:
    """Atomically take ownership so two workers never act on the same reply."""
    return bool(
        ReplyTriage.objects.filter(id=triage.id, handled_at__isnull=True).update(handled_at=timezone.now())
    )


def triage_reply(reply_id, *, force: bool = False) -> ReplyTriage | None:
    reply = EmailReply.objects.filter(id=reply_id).first()
    if not reply:
        return None
    triage, _ = ReplyTriage.objects.get_or_create(reply=reply, defaults={"workspace_id": reply.workspace_id})
    if force:
        if triage.action in (Action.AUTO_REPLIED, Action.SENT):
            raise ReplyActionError("A reply was already sent for this message.")
        ReplyTriage.objects.filter(id=triage.id).update(handled_at=None)
        triage.refresh_from_db()
    if not _claim(triage):
        return triage
    triage.refresh_from_db()

    from apps.outbound.services import agent_runs

    who = (reply.from_name or reply.from_email or "a prospect").strip()
    with agent_runs.track(reply.workspace_id, "echo", "Reading replies", detail=f"Reading a reply from {who}", total=1) as run:
        _triage(reply, triage)
        triage.refresh_from_db()
        verdicts = {
            "auto_replied": f"Answered {who}",
            "draft_ready": f"Drafted a reply to {who} for your approval",
            "sent": f"Answered {who}",
            "failed": f"Couldn't handle the reply from {who}",
        }
        run.finish(verdicts.get(triage.action) or f"Sorted the reply from {who}" + (f" ({triage.intent})" if triage.intent else ""))
    return triage


def _triage(reply, triage):
    ctx = load_context(reply)
    if ctx.campaign_lead and triage.campaign_lead_id != ctx.campaign_lead.id:
        triage.campaign_lead = ctx.campaign_lead
    triage.error = ""
    text = reply_text(reply)

    rule = precheck(reply.subject, text)
    if rule:
        intent, confidence = rule
        _apply(triage, ctx, intent=intent, confidence=confidence, summary=_rule_summary(intent), draft="")
        return triage

    try:
        reservation = credits.reserve(
            reply.workspace_id,
            ACTION_REPLY_AI,
            campaign=ctx.campaign_lead.campaign if ctx.campaign_lead else None,
            reference=f"reply:{reply.id}",
        )
    except credits.InsufficientCredits:
        triage.action = Action.NONE
        triage.error = "Not enough credits for the reply agent. Add credits to handle replies automatically."
        triage.save()
        return triage

    from apps.outbound.services import echo_agent, reply_ai

    try:
        decision = echo_agent.decide(
            ctx,
            profile=_profile_payload(ctx.profile),
            booking_url=(ctx.profile.booking_url if ctx.profile else ""),
            sender_name=_sender_name(ctx),
            prospect=_prospect_payload(ctx),
            reply_subject=reply.subject,
            text=text,
        )
    except Exception as exc:
        credits.release(reservation)
        if not isinstance(exc, reply_ai.AIError):
            logger.exception("Reply triage failed for %s", reply.id)
        triage.action = Action.FAILED
        triage.error = str(exc) if isinstance(exc, reply_ai.AIError) else "Reply triage failed."
        triage.save()
        return triage
    credits.confirm(reservation)

    _apply(
        triage,
        ctx,
        intent=decision.intent,
        confidence=decision.confidence,
        summary=decision.summary,
        draft=(decision.reply_body or "").strip(),
        return_date=decision.return_date,
        meeting_start=getattr(decision, "meeting_start", ""),
    )
    return triage


def _rule_summary(intent: str) -> str:
    return {
        Intent.OUT_OF_OFFICE: "Out-of-office auto-reply.",
        Intent.AUTO_REPLY: "Automatic message.",
        Intent.UNSUBSCRIBE: "Asked to stop receiving emails.",
    }.get(intent, "")


def _profile_payload(profile: CompanyProfile | None) -> dict:
    if not profile:
        return {}
    return {
        "company": profile.company_name,
        "summary": profile.summary,
        "offering": profile.offering,
        "value_props": "; ".join(profile.value_props or []),
        "proof_points": "; ".join(profile.proof_points or []),
        "tone": profile.tone,
    }


def _prospect_payload(ctx: Context) -> dict:
    lead = ctx.lead
    if not lead:
        return {"email": ctx.reply.from_email, "name": ctx.reply.from_name}
    return {
        "name": lead.display_name or f"{lead.first_name} {lead.last_name}".strip(),
        "title": lead.job_title,
        "company": lead.company,
        "email": lead.email,
    }


def _sender_name(ctx: Context) -> str:
    conn = ctx.enrollment.sender_connection if ctx.enrollment else None
    return (getattr(conn, "display_name", "") or "") if conn else ""


def _prior_auto_replies(triage: ReplyTriage, enrollment) -> int:
    if not enrollment:
        return 0
    return (
        ReplyTriage.objects.filter(reply__sequence_enrollment=enrollment, action=Action.AUTO_REPLIED)
        .exclude(id=triage.id)
        .count()
    )


def _set_stage(cl: CampaignLead | None, stage: str) -> None:
    if not cl:
        return
    # A booked meeting outranks interest; never downgrade it.
    if cl.stage == Stage.MEETING and stage == Stage.INTERESTED:
        return
    if cl.stage != stage:
        cl.stage = stage
        cl.save(update_fields=["stage", "updated_at"])


def _promote_lead(lead) -> None:
    if not lead:
        return
    try:
        from apps.leads.lifecycle_choices import PANA_LIFECYCLE_LEAD
        from apps.leads.services.lifecycle import _resolve_contact, promote_pana_lifecycle

        contact = _resolve_contact(lead)
        if contact:
            promote_pana_lifecycle(contact, PANA_LIFECYCLE_LEAD, source="outbound")
    except Exception:
        logger.exception("Lifecycle promotion failed for lead %s", getattr(lead, "id", None))


def _notify_hot(triage: ReplyTriage, ctx: Context) -> None:
    try:
        from apps.notifications.emitters import emit_notification_event

        lead = ctx.lead
        name = (_prospect_payload(ctx).get("name") or ctx.reply.from_email or "A prospect").strip()
        emit_notification_event(
            workspace_id=triage.workspace_id,
            event_type="outbound.hot_reply",
            payload={
                "triage_id": str(triage.id),
                "lead_id": str(lead.id) if lead else "",
                "display_name": name,
                "company": getattr(lead, "company", "") if lead else "",
                "intent": triage.intent,
                "summary": triage.summary,
                "action": triage.action,
                "target_url": f"/w/{triage.workspace_id}/inbox"
                + (f"?thread=email:{ctx.enrollment.id}" if ctx.enrollment else ""),
            },
            idempotency_key=f"outbound.hot_reply:{triage.reply_id}",
        )
    except Exception:
        logger.exception("Failed to emit hot reply notification")


def _apply(
    triage: ReplyTriage,
    ctx: Context,
    *,
    intent: str,
    confidence: int,
    summary: str,
    draft: str,
    return_date=None,
    meeting_start: str = "",
) -> None:
    profile = ctx.profile
    reply_mode = profile.reply_mode if profile else "draft"
    enrollment = ctx.enrollment
    cl = ctx.campaign_lead

    triage.intent = intent
    triage.confidence = confidence
    triage.summary = (summary or "")[:500]
    triage.draft = draft if reply_mode != "off" else ""
    triage.resume_at = None
    triage.meeting_at = _meeting_time(meeting_start) if intent == Intent.MEETING else None

    if intent in HOT_INTENTS:
        _set_stage(cl, Stage.MEETING if intent == Intent.MEETING else Stage.INTERESTED)
        _promote_lead(ctx.lead)
        if reply_mode == "off" or not draft:
            triage.action = Action.NONE
        elif (
            reply_mode == "auto"
            and cl is not None
            and enrollment is not None
            and confidence >= AUTO_SEND_MIN_CONFIDENCE
            and _prior_auto_replies(triage, enrollment) < MAX_AUTO_REPLIES_PER_THREAD
        ):
            try:
                if triage.meeting_at:
                    # Book first: the reply promises an invite, so don't send it if booking fails.
                    from apps.outbound.services import echo_agent

                    if not echo_agent.book(triage, ctx):
                        raise ReplyActionError("couldn't create the calendar invite")
                _send(triage, enrollment, draft)
                triage.action = Action.AUTO_REPLIED
            except Exception as exc:
                logger.warning("Auto-reply failed for triage %s: %s", triage.id, exc)
                triage.action = Action.DRAFT_READY
                triage.error = f"Auto-reply failed: {getattr(exc, 'message', None) or exc}"[:1000]
        else:
            triage.action = Action.DRAFT_READY
    elif intent in DRAFT_ONLY_INTENTS:
        triage.action = Action.DRAFT_READY if (draft and reply_mode != "off") else Action.NONE
    elif intent == Intent.NOT_INTERESTED:
        _stop(enrollment)
        _set_stage(cl, Stage.NOT_INTERESTED)
        triage.action = Action.STOPPED
    elif intent == Intent.UNSUBSCRIBE:
        from apps.email_campaigns.models import UnsubscribeSource
        from apps.email_campaigns.services.unsubscribe import record_unsubscribe

        email = (getattr(ctx.lead, "email", "") or ctx.reply.from_email or "").strip()
        if email:
            record_unsubscribe(triage.workspace_id, email, source=UnsubscribeSource.MANUAL)
        _stop(enrollment, status=EnrollmentStatus.UNSUBSCRIBED)
        _set_stage(cl, Stage.NOT_INTERESTED)
        triage.action = Action.STOPPED
    elif intent in PAUSE_INTENTS:
        resume = _parse_return_date(return_date)
        now = timezone.now()
        if not resume or resume < now:
            resume = now + timedelta(days=OOO_DEFAULT_DAYS)
        else:
            resume = resume + timedelta(days=1)
        triage.resume_at = resume
        triage.action = Action.RESCHEDULED if enrollment else Action.NONE
    else:
        triage.action = Action.NONE

    triage.handled_at = timezone.now()
    triage.save()

    if intent in (Intent.INTERESTED, Intent.MEETING):
        _notify_hot(triage, ctx)


def _meeting_time(value: str):
    """A confirmed meeting start in the future, else None."""
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=dt_timezone.utc)
    return dt if dt > timezone.now() else None


def _stop(enrollment: SequenceEnrollment | None, *, status: str | None = None) -> None:
    if not enrollment:
        return
    fields = []
    if enrollment.next_send_at is not None:
        enrollment.next_send_at = None
        fields.append("next_send_at")
    if status and enrollment.status != status:
        enrollment.status = status
        fields.append("status")
    elif enrollment.status in (EnrollmentStatus.ACTIVE, EnrollmentStatus.PAUSED):
        enrollment.status = EnrollmentStatus.REPLIED
        fields.append("status")
    if fields:
        enrollment.save(update_fields=fields)


def _send(triage: ReplyTriage, enrollment: SequenceEnrollment, body: str) -> None:
    from apps.email_campaigns.services.campaign_replies import make_thread_id, reply_to_campaign_thread

    reply_to_campaign_thread(triage.workspace_id, make_thread_id("email", enrollment.id), body)
    triage.sent_body = body


# ------------------------------------------------------------------ user actions


def send_draft(triage: ReplyTriage, body: str | None = None) -> ReplyTriage:
    text = (body if body is not None else triage.draft or "").strip()
    if not text:
        raise ReplyActionError("Nothing to send: the draft is empty.")
    if triage.action in (Action.AUTO_REPLIED, Action.SENT):
        raise ReplyActionError("A reply was already sent for this message.")
    enrollment = triage.reply.sequence_enrollment
    if not enrollment:
        raise ReplyActionError("This reply is not linked to a sequence thread.")
    # Claim before sending so a double click can't send twice.
    claimed = ReplyTriage.objects.filter(id=triage.id).exclude(action__in=[Action.AUTO_REPLIED, Action.SENT]).update(
        action=Action.SENT, handled_at=timezone.now()
    )
    if not claimed:
        raise ReplyActionError("A reply was already sent for this message.")
    previous = triage.action
    try:
        _send(triage, enrollment, text)
    except Exception as exc:
        ReplyTriage.objects.filter(id=triage.id).update(action=previous)
        raise ReplyActionError(getattr(exc, "message", None) or str(exc) or "Send failed.") from exc
    triage.action = Action.SENT
    triage.error = ""
    if triage.meeting_at and not triage.meeting_link:
        # You approved the reply, so book the time Echo confirmed was free.
        from apps.outbound.services import echo_agent

        try:
            if not echo_agent.book(triage, load_context(triage.reply)):
                triage.error = "Reply sent. Connect Google Calendar to send the invite automatically."
        except Exception as exc:
            logger.warning("Booking failed for triage %s: %s", triage.id, exc)
            triage.error = f"Reply sent, but the calendar invite couldn't be created: {exc}"[:1000]
    triage.save(update_fields=["sent_body", "action", "error", "handled_at", "meeting_link"])
    return triage


def dismiss(triage: ReplyTriage) -> ReplyTriage:
    if triage.action in (Action.AUTO_REPLIED, Action.SENT):
        raise ReplyActionError("A reply was already sent for this message.")
    triage.action = Action.DISMISSED
    triage.resume_at = None
    triage.handled_at = timezone.now()
    triage.save(update_fields=["action", "resume_at", "handled_at"])
    return triage


# ------------------------------------------------------------------ out of office


def resume_out_of_office(limit: int = 200) -> dict:
    """Restart sequences paused by an out-of-office reply once the person is back."""
    now = timezone.now()
    due = (
        ReplyTriage.objects.filter(action=Action.RESCHEDULED, resume_at__lte=now)
        .select_related("reply", "reply__sequence_enrollment", "campaign_lead")
        .order_by("resume_at")[:limit]
    )
    resumed = skipped = 0
    for triage in due:
        with transaction.atomic():
            enrollment = triage.reply.sequence_enrollment
            ts = triage.reply.received_at or triage.reply.detected_at
            newer_human = (
                EmailReply.objects.filter(sequence_enrollment=enrollment)
                .exclude(id=triage.reply_id)
                .filter(received_at__gt=ts)
                .exclude(triage__intent__in=[Intent.OUT_OF_OFFICE, Intent.AUTO_REPLY])
                .exists()
                if enrollment
                else True
            )
            if (
                not enrollment
                or newer_human
                or enrollment.status not in (EnrollmentStatus.REPLIED, EnrollmentStatus.PAUSED)
            ):
                triage.action = Action.NONE
                triage.resume_at = None
                triage.save(update_fields=["action", "resume_at"])
                skipped += 1
                continue
            enrollment.status = EnrollmentStatus.ACTIVE
            enrollment.next_send_at = now
            enrollment.inbox_handled_at = now
            enrollment.save(update_fields=["status", "next_send_at", "inbox_handled_at"])
            cl = triage.campaign_lead
            if cl and cl.stage == Stage.REPLIED:
                cl.stage = Stage.ENROLLED
                cl.save(update_fields=["stage", "updated_at"])
            triage.resume_at = None
            triage.action = Action.NONE
            triage.summary = (triage.summary + " Follow-ups resumed.").strip()[:500]
            triage.save(update_fields=["resume_at", "action", "summary"])
            resumed += 1
    return {"resumed": resumed, "skipped": skipped}
