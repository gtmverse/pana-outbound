"""One project (the segments made from one website) at a glance: what the
team is doing for it right now, what it has finished, and how it performs."""

from __future__ import annotations

from datetime import timedelta

from django.db.models import Count
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.email_campaigns.models import EmailReply, EmailSendLog, SendLogStatus
from apps.outbound.models import AgentEvent, AgentRun, AutopilotCampaign, CampaignLead
from apps.outbound.services.autopilot import campaign_stats
from apps.outbound.services.autostart import site_host

MANUAL = "__manual__"  # segments made by hand (the app's "No website" folder)
DAYS = 14
Stage = CampaignLead.Stage
WRITTEN = (
    Stage.DRAFTED, Stage.ENROLLED, Stage.REPLIED, Stage.INTERESTED, Stage.MEETING,
    Stage.NOT_INTERESTED, Stage.BOUNCED, Stage.FINISHED, Stage.UNSUBSCRIBED,
)


def _site_of(campaign: AutopilotCampaign) -> str:
    """Same folder the app puts the segment in: its website, else its setup run's."""
    url = campaign.source_website
    if not url:
        jobs = sorted(campaign.autostart_jobs.all(), key=lambda j: j.started_at)
        url = next((j.website_url for j in jobs if j.website_url), "")
    return site_host(url) or MANUAL


def project_campaigns(workspace_id, site: str) -> list[AutopilotCampaign]:
    site = site if site == MANUAL else site_host(site)
    rows = (
        AutopilotCampaign.objects.filter(workspace_id=workspace_id)
        .exclude(status=AutopilotCampaign.Status.STOPPED)
        .select_related("email_sequence")
        .prefetch_related("autostart_jobs")
        .order_by("created_at")
    )
    return [c for c in rows if _site_of(c) == site]


def _run(r: AgentRun, names: dict) -> dict:
    return {
        "id": str(r.id),
        "agent": r.agent,
        "label": r.label,
        "detail": r.detail,
        "result": r.result,
        "status": r.status,
        "done": r.progress_done,
        "total": r.progress_total,
        "segment": names.get(r.campaign_id, ""),
        "started_at": r.started_at.isoformat(),
        "finished_at": r.finished_at.isoformat() if r.finished_at else None,
    }


def project_overview(workspace_id, site: str) -> dict:
    campaigns = project_campaigns(workspace_id, site)
    ids = [c.id for c in campaigns]
    names = {c.id: c.name for c in campaigns}
    seq_ids = [c.email_sequence_id for c in campaigns if c.email_sequence_id]

    sends = EmailSendLog.objects.filter(sequence_enrollment__sequence_id__in=seq_ids, status=SendLogStatus.SENT)
    opened_by_seq = dict(
        sends.exclude(opened_at=None).values_list("sequence_enrollment__sequence_id").annotate(n=Count("id"))
    )
    bounced_by_seq = dict(
        EmailSendLog.objects.filter(sequence_enrollment__sequence_id__in=seq_ids).exclude(bounced_at=None)
        .values_list("sequence_enrollment__sequence_id").annotate(n=Count("id"))
    )
    written_by = dict(
        CampaignLead.objects.filter(campaign_id__in=ids, stage__in=WRITTEN)
        .values_list("campaign_id").annotate(n=Count("id"))
    )

    segments = []
    for c in campaigns:
        st = campaign_stats(c)
        segments.append({
            "id": str(c.id),
            "name": c.name,
            "status": c.status,
            "auto_created": c.auto_created,
            "pause_reason": c.pause_reason,
            "found": st["sourced"],
            "written": written_by.get(c.id, 0),
            "waiting": st["waiting"],
            "sent": st["sent"],
            "opened": opened_by_seq.get(c.email_sequence_id, 0) if c.email_sequence_id else 0,
            "replied": st["replied"],
            "positive": st["positive"],
            "meetings": st["meetings"],
            "bounced": bounced_by_seq.get(c.email_sequence_id, 0) if c.email_sequence_id else 0,
            "unsubscribed": st["unsubscribed"],
            "credits_spent": st["credits_spent"],
            "last_run_at": c.last_run_at.isoformat() if c.last_run_at else None,
        })

    keys = ("found", "written", "waiting", "sent", "opened", "replied", "positive", "meetings", "bounced", "unsubscribed")
    totals = {k: sum(s[k] for s in segments) for k in keys}
    totals["segments"] = len(segments)
    totals["credits_spent"] = str(sum(float(s["credits_spent"] or 0) for s in segments))
    totals["companies"] = (
        CampaignLead.objects.filter(campaign_id__in=ids).exclude(lead=None)
        .values("lead__company").distinct().count()
    )

    # The last two weeks, day by day.
    since = (timezone.now() - timedelta(days=DAYS - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    sent_days = dict(
        sends.filter(sent_at__gte=since).annotate(d=TruncDate("sent_at")).values_list("d").annotate(n=Count("id"))
    )
    reply_days = dict(
        EmailReply.objects.filter(sequence_enrollment__sequence_id__in=seq_ids, received_at__gte=since)
        .annotate(d=TruncDate("received_at")).values_list("d").annotate(n=Count("id"))
    )
    found_days = dict(
        CampaignLead.objects.filter(campaign_id__in=ids, created_at__gte=since)
        .annotate(d=TruncDate("created_at")).values_list("d").annotate(n=Count("id"))
    )
    daily = []
    for i in range(DAYS):
        d = (since + timedelta(days=i)).date()
        daily.append({"date": d.isoformat(), "found": found_days.get(d, 0), "sent": sent_days.get(d, 0), "replies": reply_days.get(d, 0)})

    runs = AgentRun.objects.filter(workspace_id=workspace_id, campaign_id__in=ids)
    running = [_run(r, names) for r in runs.filter(status=AgentRun.Status.RUNNING).order_by("-started_at")[:10]]
    finished = [_run(r, names) for r in runs.exclude(status=AgentRun.Status.RUNNING).order_by("-started_at")[:12]]
    events = AgentEvent.objects.filter(workspace_id=workspace_id, campaign_id__in=ids).order_by("-created_at")[:30]
    activity = [
        {
            "id": str(e.id),
            "agent": e.agent,
            "kind": e.kind,
            "text": e.text,
            "segment": names.get(e.campaign_id, ""),
            "at": e.created_at.isoformat(),
        }
        for e in events
    ]
    return {
        "site": site,
        "segments": segments,
        "totals": totals,
        "daily": daily,
        "running": running,
        "finished": finished,
        "activity": activity,
    }
