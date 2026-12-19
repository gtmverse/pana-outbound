"""The home screen in one call: what the agent is doing and what it produced."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone

from apps.email_campaigns.models import EmailReply, EmailSendLog, SendLogStatus
from apps.outbound.models import (
    AutopilotCampaign,
    AutostartJob,
    CampaignLead,
    CompanyProfile,
    CreditReservation,
    ReplyTriage,
)
from apps.outbound.services import credits, team_pause
from apps.outbound.services.autostart import healthy_workspace_mailboxes, job_payload, latest_job
from apps.outbound.services.optimizer import HOT_INTENTS, POSITIVE_INTENTS, segment_stats

Stage = CampaignLead.Stage
ACTIVITY_LIMIT = 15


def _num(value) -> float | None:
    if value is None:
        return None
    return float(round(Decimal(value), 2))


def _lead_name(lead) -> str:
    if not lead:
        return ""
    return lead.display_name or f"{lead.first_name} {lead.last_name}".strip() or lead.email or ""


def _profile(workspace_id) -> dict | None:
    profile = CompanyProfile.objects.filter(workspace_id=workspace_id).first()
    if not profile:
        return None
    return {
        "company_name": profile.company_name,
        "website_url": profile.website_url,
        "status": profile.status,
        "booking_url": profile.booking_url,
        "reply_mode": profile.reply_mode,
    }


def _credits(workspace_id) -> dict:
    available = credits.available_credits(workspace_id)
    confirmed = CreditReservation.objects.filter(
        workspace_id=workspace_id, status=CreditReservation.Status.CONFIRMED
    )
    week = confirmed.filter(settled_at__gte=timezone.now() - timedelta(days=7))
    return {
        "available": None if available == Decimal("Infinity") else _num(available),
        "spent_7d": _num(week.aggregate(t=Sum("amount"))["t"] or 0),
        "spent_total": _num(confirmed.aggregate(t=Sum("amount"))["t"] or 0),
    }


def _hot_lead_ids(workspace_id) -> set:
    ids = set()
    for cl_lead, enr_lead in ReplyTriage.objects.filter(
        workspace_id=workspace_id, intent__in=HOT_INTENTS
    ).values_list("campaign_lead__lead_id", "reply__sequence_enrollment__lead_id"):
        ids.add(cl_lead or enr_lead)
    ids |= set(
        CampaignLead.objects.filter(
            campaign__workspace_id=workspace_id, stage__in=(Stage.INTERESTED, Stage.MEETING)
        ).exclude(lead=None).values_list("lead_id", flat=True)
    )
    ids.discard(None)
    return ids


def _segments(campaigns) -> list[dict]:
    rows = []
    for c in campaigns:
        st = segment_stats(c)
        rows.append({
            "campaign_id": str(c.id),
            "icp_id": str(c.icp_id),
            "name": c.name,
            "description": c.icp.description,
            "fit_score": c.icp.fit_score,
            "status": c.status,
            "pause_reason": c.pause_reason,
            "performance": c.performance,
            "capacity_weight": _num(c.capacity_weight),
            "prospects": c.campaign_leads.exclude(stage__in=(Stage.SKIPPED, Stage.FAILED)).count(),
            "sent": st.sent,
            "replies": st.replies,
            "hot_leads": st.hot,
            "reply_rate": round(st.reply_rate, 4),
            "credits_spent": _num(c.credits_spent),
        })
    return rows


def _campaign_for_triage(t: ReplyTriage):
    if t.campaign_lead_id:
        return t.campaign_lead.campaign
    enrollment = t.reply.sequence_enrollment
    if enrollment:
        return AutopilotCampaign.objects.filter(email_sequence_id=enrollment.sequence_id).first()
    return None


def _hot_leads(workspace_id) -> list[dict]:
    rows = []
    qs = (
        ReplyTriage.objects.filter(workspace_id=workspace_id, intent__in=POSITIVE_INTENTS)
        .select_related("reply__sequence_enrollment__lead", "campaign_lead__lead", "campaign_lead__campaign")
        .order_by("-created_at")[:10]
    )
    for t in qs:
        lead = (t.campaign_lead.lead if t.campaign_lead_id else None) or (
            t.reply.sequence_enrollment.lead if t.reply.sequence_enrollment_id else None
        )
        campaign = _campaign_for_triage(t)
        rows.append({
            "triage_id": str(t.id),
            "lead_id": str(lead.id) if lead else None,
            "name": _lead_name(lead) or t.reply.from_name or t.reply.from_email,
            "title": getattr(lead, "job_title", "") or "",
            "company": getattr(lead, "company", "") or "",
            "email": (getattr(lead, "email", "") or t.reply.from_email or ""),
            "intent": t.intent,
            "summary": t.summary,
            "received_at": (t.reply.received_at or t.created_at).isoformat(),
            "action": t.action,
            "campaign_id": str(campaign.id) if campaign else None,
            "campaign_name": campaign.name if campaign else "",
        })
    return rows


def _activity(workspace_id, sequence_ids) -> list[dict]:
    events = []
    drafted = (
        CampaignLead.objects.filter(campaign__workspace_id=workspace_id, stage__in=(Stage.DRAFTED, Stage.ENROLLED))
        .select_related("lead", "campaign").order_by("-updated_at")[:ACTIVITY_LIMIT]
    )
    for cl in drafted:
        who = _lead_name(cl.lead) or (cl.preview or {}).get("first_name", "")
        company = (cl.lead.company if cl.lead else "") or (cl.preview or {}).get("company", "")
        at = f" at {company}" if company else ""
        if cl.stage == Stage.ENROLLED:
            events.append((cl.updated_at, f"Queued email to {who}{at}", "relay"))
        else:
            events.append((cl.updated_at, f"Wrote a personalised email for {who}{at}", "quill"))
    found = (
        CampaignLead.objects.filter(campaign__workspace_id=workspace_id)
        .select_related("lead", "campaign").order_by("-created_at")[:ACTIVITY_LIMIT]
    )
    for cl in found:
        preview = cl.preview or {}
        who = _lead_name(cl.lead) or preview.get("first_name", "") or "a prospect"
        title = (cl.lead.job_title if cl.lead else "") or preview.get("title", "")
        company = (cl.lead.company if cl.lead else "") or preview.get("company", "")
        detail = ", ".join(x for x in (title, company) if x)
        if cl.lead_id:
            text = f"Found {who}" + (f" ({detail})" if detail else "") + f" for \"{cl.campaign.name}\""
        elif cl.stage == Stage.LOCKED:
            text = f"{who}" + (f" ({detail})" if detail else "") + f" is locked for \"{cl.campaign.name}\""
        else:
            continue
        events.append((cl.created_at, text, "scout"))
    sends = (
        EmailSendLog.objects.filter(sequence_enrollment__sequence_id__in=sequence_ids, status=SendLogStatus.SENT)
        .select_related("lead").order_by("-sent_at")[:ACTIVITY_LIMIT]
    )
    for log in sends:
        events.append((log.sent_at or log.created_at, f"Emailed {_lead_name(log.lead) or log.recipient_email}", "relay"))
    replies = (
        EmailReply.objects.filter(sequence_enrollment__sequence_id__in=sequence_ids)
        .select_related("sequence_enrollment__lead").order_by("-detected_at")[:ACTIVITY_LIMIT]
    )
    for r in replies:
        lead = r.sequence_enrollment.lead if r.sequence_enrollment_id else None
        events.append((r.received_at or r.detected_at, f"{_lead_name(lead) or r.from_email} replied", "echo"))
    auto = (
        ReplyTriage.objects.filter(
            workspace_id=workspace_id,
            action__in=(ReplyTriage.Action.AUTO_REPLIED, ReplyTriage.Action.SENT),
        )
        .select_related("reply").order_by("-handled_at")[:ACTIVITY_LIMIT]
    )
    for t in auto:
        events.append((t.handled_at or t.created_at, f"Answered {t.reply.from_name or t.reply.from_email}", "echo"))
    for c in AutopilotCampaign.objects.filter(
        workspace_id=workspace_id, pause_reason__startswith="Paused by optimizer"
    ).order_by("-updated_at")[:5]:
        events.append((c.updated_at, f"Paused segment \"{c.name}\": no replies; budget moved to better segments", "atlas"))
    for c in AutopilotCampaign.objects.filter(
        workspace_id=workspace_id, performance=AutopilotCampaign.Performance.SCALING
    )[:5]:
        events.append((c.updated_at, f"Scaling segment \"{c.name}\": it gets the best replies", "atlas"))
    events = [e for e in events if e[0]]
    events.sort(key=lambda e: e[0], reverse=True)
    return [{"at": at.isoformat(), "text": text, "agent": agent} for at, text, agent in events[:ACTIVITY_LIMIT * 2]]


def _team_activity(workspace_id, sequence_ids) -> list[dict]:
    """Latest agent events; the computed feed only covers workspaces with no log yet."""
    from apps.outbound.services.agent_events import page

    items = page(workspace_id, limit=ACTIVITY_LIMIT)["results"]
    return items or _activity(workspace_id, sequence_ids)[:ACTIVITY_LIMIT]


def build_overview(workspace_id) -> dict:
    campaigns = list(
        AutopilotCampaign.objects.filter(workspace_id=workspace_id)
        .exclude(status=AutopilotCampaign.Status.STOPPED)
        .select_related("icp")
    )
    campaigns.sort(key=lambda c: (c.status != AutopilotCampaign.Status.ACTIVE, -(c.icp.fit_score or 0)))
    sequence_ids = [c.email_sequence_id for c in campaigns if c.email_sequence_id]
    job = latest_job(workspace_id)
    credit_info = _credits(workspace_id)
    mailboxes = healthy_workspace_mailboxes(workspace_id)

    hot_ids = _hot_lead_ids(workspace_id)
    spent_total = credit_info["spent_total"] or 0
    blocker = ""
    # A team pause is the user's choice, not something to fix: reported as
    # team_paused below, never as a blocker.
    if job and job.status == AutostartJob.Status.WAITING and job.blocker != AutostartJob.Blocker.PAUSED:
        blocker = job.blocker or ""
    elif campaigns and not mailboxes:
        blocker = "mailbox"
    elif campaigns and credits.available_credits(workspace_id) < credits.cost_per_lead():
        blocker = "credits"

    return {
        "profile": _profile(workspace_id),
        "job": job_payload(job),
        "credits": credit_info,
        "counts": {
            "prospects": CampaignLead.objects.filter(campaign__workspace_id=workspace_id)
            .exclude(stage__in=(Stage.SKIPPED, Stage.FAILED)).count(),
            "emailed": EmailSendLog.objects.filter(
                sequence_enrollment__sequence_id__in=sequence_ids, status=SendLogStatus.SENT
            ).count(),
            "replies": EmailReply.objects.filter(sequence_enrollment__sequence_id__in=sequence_ids)
            .values("sequence_enrollment_id").distinct().count(),
            "hot_leads": len(hot_ids),
            "meetings": CampaignLead.objects.filter(
                campaign__workspace_id=workspace_id, stage=Stage.MEETING
            ).count(),
        },
        "cost_per_hot_lead": round(spent_total / len(hot_ids), 2) if hot_ids else None,
        "blocker": blocker,
        "team_paused": team_pause.is_paused(workspace_id),
        "mailboxes_connected": len(mailboxes),
        "segments": _segments(campaigns),
        "hot_leads": _hot_leads(workspace_id),
        "activity": _team_activity(workspace_id, sequence_ids),
    }
