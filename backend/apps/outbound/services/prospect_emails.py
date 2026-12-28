"""Every email between the team and one prospect, as a thread.

Sequence emails are re-rendered from their step with the prospect's variables
(including Quill's personalised opener), exactly as the sender renders them.
Echo's answers come from the reply triage; prospect replies from EmailReply.
Also lists the next scheduled step for active enrollments.
"""

from __future__ import annotations

from django.utils import timezone

from apps.email_campaigns.models import EmailReply, EmailSendLog, SendLogSource, SequenceEnrollment
from apps.email_campaigns.models import EnrollmentStatus
from apps.email_campaigns.services.template_render import render_email_content, step_content_for_lead
from apps.outbound.models import AutopilotCampaign, CampaignLead, ProspectMessage, ReplyTriage
from apps.outbound.services.reply_agent import reply_text


def _manual_item(base: dict, manual) -> dict:
    user = manual.sent_by
    author = ""
    if user is not None:
        author = (getattr(user, "get_full_name", lambda: "")() or getattr(user, "email", "") or "").strip()
    return {**base, "kind": "manual", "agent": None, "step": None, "subject": manual.subject,
            "body_text": manual.body, "body_html": "", "author": author or "You", "new_thread": not manual.is_reply}


def _segment_for(sequence_id) -> dict | None:
    c = AutopilotCampaign.objects.filter(email_sequence_id=sequence_id).only("id", "name").first()
    return {"id": str(c.id), "name": c.name} if c else None


def _draft_blocker(campaign: AutopilotCampaign) -> str:
    """Why written emails aren't scheduled yet: mailbox | segment | manual | approval | next_run."""
    from apps.outbound.services.autostart import healthy_workspace_mailboxes

    if not healthy_workspace_mailboxes(campaign.workspace_id):
        return "mailbox"
    if campaign.status != AutopilotCampaign.Status.ACTIVE:
        return "segment"
    if campaign.mode == AutopilotCampaign.Mode.MANUAL:
        return "manual"
    if campaign.mode == AutopilotCampaign.Mode.REVIEW_FIRST:
        return "approval"
    return "next_run"


def _unscheduled_drafts(workspace_id, lead, enrolled_sequence_ids: set) -> list[dict]:
    """Emails Quill wrote for this prospect that aren't in a sequence yet
    (e.g. no mailbox connected), so the team can read them before they send."""
    workspace = getattr(lead, "workspace", None)
    out = []
    rows = CampaignLead.objects.filter(
        lead=lead, campaign__workspace_id=workspace_id, stage=CampaignLead.Stage.DRAFTED
    ).select_related("campaign", "campaign__email_sequence")
    for cl in rows:
        campaign = cl.campaign
        sequence = campaign.email_sequence
        if sequence is None or sequence.id in enrolled_sequence_ids:
            continue
        emails = []
        for step in sequence.steps.order_by("step_order"):
            step_subject, step_body = step_content_for_lead(step, lead)
            subject, body_html = render_email_content(
                subject=step_subject, body_html=step_body, lead=lead, workspace=workspace,
                email_template=step.email_template,
            )
            emails.append({"step": step.step_order, "delay_days": step.delay_days, "subject": subject, "body_html": body_html})
        if emails:
            out.append({
                "segment": {"id": str(campaign.id), "name": campaign.name},
                "blocker": _draft_blocker(campaign),
                "to": lead.email or "",
                "emails": emails,
            })
    return out


def _research(lead) -> dict | None:
    """What Quill read on the prospect's company website, if anything."""
    account = getattr(lead, "account", None)
    notes = (account.research or {}) if account else {}
    person = [
        n for n in (((lead.raw_payload or {}).get("outbound") or {}).get("person_research") or [])
        if isinstance(n, dict) and n.get("text")
    ]
    if not notes and not person:
        return None
    return {
        "company": account.name if account else (lead.company or ""),
        "source_url": notes.get("source_url", ""),
        "sources": notes.get("sources") or [],
        "researched_at": account.researched_at.isoformat() if account and account.researched_at else None,
        "by_agent": notes.get("by") == "agent",
        "what_they_do": notes.get("what_they_do", ""),
        "who_they_sell_to": notes.get("who_they_sell_to", ""),
        "details": notes.get("details") or [],
        "angles": notes.get("angles") or [],
        "person": [{"text": n["text"], "source_url": n.get("source_url", "")} for n in person],
    }


def thread(workspace_id, lead) -> dict:
    workspace = getattr(lead, "workspace", None)
    enrollments = list(
        SequenceEnrollment.objects.filter(lead=lead, sequence__workspace_id=workspace_id).select_related(
            "sequence", "sender_connection"
        )
    )
    items: list[dict] = []
    upcoming: list[dict] = []

    for enr in enrollments:
        segment = _segment_for(enr.sequence_id)
        answers = list(
            ReplyTriage.objects.filter(reply__sequence_enrollment=enr)
            .exclude(sent_body="")
            .order_by("handled_at")
            .values_list("sent_body", flat=True)
        )
        logs = (
            EmailSendLog.objects.filter(sequence_enrollment=enr)
            .select_related("sequence_step", "mailbox_connection", "manual_message__sent_by")
            .order_by("created_at")
        )
        for log in logs:
            at = log.sent_at or log.created_at
            base = {
                "id": str(log.id),
                "direction": "out",
                "at": at.isoformat() if at else None,
                "status": log.status,
                "to": log.recipient_email,
                "from": getattr(log.mailbox_connection, "email_address", "") or "",
                "opened_at": log.opened_at.isoformat() if log.opened_at else None,
                "replied_at": log.replied_at.isoformat() if log.replied_at else None,
                "bounced": bool(log.bounced_at),
                "error": log.error_message or "",
                "segment": segment,
            }
            manual = getattr(log, "manual_message", None) if log.source == SendLogSource.MANUAL_REPLY else None
            if manual is not None:
                items.append(_manual_item(base, manual))
            elif log.source == SendLogSource.MANUAL_REPLY:
                items.append({**base, "kind": "agent_reply", "agent": "echo", "step": None,
                              "subject": "", "body_text": answers.pop(0) if answers else "", "body_html": ""})
            elif log.sequence_step_id:
                step = log.sequence_step
                step_subject, step_body = step_content_for_lead(step, lead)
                subject, body_html = render_email_content(
                    subject=step_subject, body_html=step_body, lead=lead, workspace=workspace,
                    email_template=step.email_template, mailbox=log.mailbox_connection or enr.sender_connection,
                )
                items.append({**base, "kind": "sequence", "agent": "quill", "step": step.step_order,
                              "subject": subject, "body_html": body_html, "body_text": ""})

        for r in EmailReply.objects.filter(sequence_enrollment=enr):
            at = r.received_at or r.detected_at
            triage = ReplyTriage.objects.filter(reply=r).only("intent", "summary", "action").first()
            items.append({
                "id": str(r.id), "direction": "in", "kind": "reply", "agent": None, "step": None,
                "at": at.isoformat() if at else None, "status": "received",
                "from": r.from_email, "to": "", "subject": r.subject,
                "body_text": reply_text(r), "body_html": "",
                "intent": triage.intent if triage else "", "summary": triage.summary if triage else "",
                "action": triage.action if triage else "", "segment": segment,
            })

        if enr.status == EnrollmentStatus.ACTIVE and enr.next_send_at:
            step = enr.sequence.steps.filter(step_order=enr.current_step_order).first()
            if step:
                step_subject, step_body = step_content_for_lead(step, lead)
                subject, body_html = render_email_content(
                    subject=step_subject, body_html=step_body, lead=lead, workspace=workspace,
                    email_template=step.email_template, mailbox=enr.sender_connection,
                )
                upcoming.append({"step": step.step_order, "subject": subject, "body_html": body_html,
                                 "to": lead.email or "",
                                 "from": getattr(enr.sender_connection, "email_address", "") or "",
                                 "at": enr.next_send_at.isoformat(), "segment": segment,
                                 "recipient_timezone": (
                                     lead.local_timezone
                                     if enr.sequence.use_recipient_timezone and lead.local_timezone else ""
                                 )})

    # Hand-written emails that started a new thread (not tied to a sequence).
    for manual in ProspectMessage.objects.filter(
        lead=lead, workspace_id=workspace_id, send_log__sequence_enrollment__isnull=True
    ).select_related("send_log__mailbox_connection", "sent_by"):
        log = manual.send_log
        at = log.sent_at or log.created_at
        base = {
            "id": str(log.id), "direction": "out", "at": at.isoformat() if at else None, "status": log.status,
            "to": log.recipient_email, "from": getattr(log.mailbox_connection, "email_address", "") or "",
            "opened_at": log.opened_at.isoformat() if log.opened_at else None,
            "replied_at": log.replied_at.isoformat() if log.replied_at else None,
            "bounced": bool(log.bounced_at), "error": log.error_message or "", "segment": None,
        }
        items.append(_manual_item(base, manual))

    drafts = _unscheduled_drafts(workspace_id, lead, {e.sequence_id for e in enrollments})

    items.sort(key=lambda m: m["at"] or timezone.now().isoformat())
    sent = [m for m in items if m["direction"] == "out" and m["status"] == "sent"]
    return {
        "messages": items,
        "upcoming": upcoming,
        "drafts": drafts,
        "research": _research(lead),
        "summary": {
            "sent": len(sent),
            "opened": sum(1 for m in sent if m.get("opened_at")),
            "replies": sum(1 for m in items if m["direction"] == "in"),
            "answered": sum(1 for m in items if m["kind"] == "agent_reply"),
            "by_you": sum(1 for m in items if m["kind"] == "manual"),
        },
    }


# --------------------------------------------------------------------- sending


class SendError(Exception):
    def __init__(self, message: str, *, status: int = 400):
        super().__init__(message)
        self.status = status


def send(workspace_id, lead, *, body: str, subject: str = "", new_thread: bool = False, user=None) -> dict:
    """Send an email to the prospect from the team's mailbox.

    Reply mode (default) continues the latest conversation (In-Reply-To /
    References), so it lands in the same thread on both sides. New-thread mode
    needs a subject and starts a fresh conversation.
    """
    from html import escape

    from apps.email_campaigns.models import EmailSendLog, SendLogStatus
    from apps.email_campaigns.services.mailbox_send import send_via_mailbox
    from apps.email_campaigns.services.reply_detection import _resolve_check_connection
    from apps.email_campaigns.services.unsubscribe import is_excluded, is_unsubscribed
    from apps.outbound.models import ProspectMessage
    from apps.outbound.services.autostart import healthy_workspace_mailboxes

    text = (body or "").strip()
    subject = (subject or "").strip()
    if not text:
        raise SendError("Write a message first.")
    if len(text) > 20000:
        raise SendError("That message is too long.")
    to_email = (lead.email or "").strip()
    if not to_email:
        raise SendError("This prospect has no email address.")
    if is_unsubscribed(workspace_id, to_email):
        raise SendError("This prospect unsubscribed, so the team can't email them.")
    if is_excluded(workspace_id, to_email):
        raise SendError("This prospect is on your do-not-contact list.")
    if new_thread and not subject:
        raise SendError("Add a subject for a new email.")

    enrollment = (
        SequenceEnrollment.objects.filter(lead=lead, sequence__workspace_id=workspace_id)
        .select_related("sender_connection")
        .order_by("-enrolled_at")
        .first()
    )
    last_log = None
    if enrollment:
        last_log = (
            EmailSendLog.objects.filter(sequence_enrollment=enrollment, status=SendLogStatus.SENT)
            .select_related("mailbox_connection")
            .order_by("-sent_at", "-created_at")
            .first()
        )
    connection = _resolve_check_connection(enrollment, last_log) if enrollment else None
    if connection is None or not getattr(connection, "can_send", True):
        healthy = healthy_workspace_mailboxes(workspace_id)
        connection = healthy[0] if healthy else None
    if connection is None:
        raise SendError("Connect a mailbox first, then try again.")

    headers = {}
    if not new_thread and enrollment:
        last_reply = (
            EmailReply.objects.filter(sequence_enrollment=enrollment).order_by("-received_at", "-detected_at").first()
        )

        def norm(v):
            v = (v or "").strip()
            return "" if not v else (v if v.startswith("<") else f"<{v}>")

        reply_to = norm((last_reply.mime_message_id if last_reply else "") or (last_log.mime_message_id if last_log else ""))
        if reply_to:
            original = norm(last_log.mime_message_id) if last_log else ""
            headers["In-Reply-To"] = reply_to
            headers["References"] = f"{original} {reply_to}".strip() if original and original != reply_to else reply_to
        if not subject:
            base = (last_reply.subject if last_reply else "") or (
                step_content_for_lead(last_log.sequence_step, lead)[0] if last_log and last_log.sequence_step_id else ""
            )
            if base:
                rendered, _ = render_email_content(subject=base, body_html="", lead=lead, workspace=lead.workspace)
                subject = rendered if rendered.lower().startswith("re:") else f"Re: {rendered}"
    subject = subject or "Following up"

    html = f'<div style="white-space:pre-wrap;font-family:sans-serif;">{escape(text)}</div>'
    # Answering someone who replied may go past the outreach limit; a cold
    # new email may not.
    replied = bool(enrollment) and EmailReply.objects.filter(sequence_enrollment=enrollment).exists()
    result = send_via_mailbox(
        connection, to=to_email, subject=subject, html=html, text=text, extra_headers=headers or None,
        conversation=replied and not new_thread,
    )
    if not result.success:
        raise SendError(result.error or "The mailbox couldn't send this email.", status=502)

    log = EmailSendLog.objects.create(
        workspace_id=workspace_id,
        lead=lead,
        recipient_email=to_email.lower(),
        sequence_enrollment=enrollment if not new_thread else None,
        sequence_step=None,
        mailbox_connection=connection,
        source=SendLogSource.MANUAL_REPLY,
        status=SendLogStatus.SENT,
        provider_message_id=result.provider_message_id or "",
        provider_thread_id=result.provider_thread_id or (last_log.provider_thread_id if last_log and not new_thread else ""),
        mime_message_id=result.mime_message_id or "",
        sent_at=timezone.now(),
    )
    ProspectMessage.objects.create(
        workspace_id=workspace_id, lead=lead, send_log=log, subject=subject, body=text,
        is_reply=not new_thread, sent_by=user if getattr(user, "is_authenticated", False) else None,
    )
    return thread(workspace_id, lead)
