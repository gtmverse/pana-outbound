"""Insights: how the team's outreach performed over a period.

One call returns period totals (with the previous equal period for deltas),
a zero-filled daily series, per-segment results, agent workload and the reply
intent mix. Everything is aggregated in the database.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, Sum
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone

from apps.email_campaigns.models import EmailReply, EmailSendLog, SendLogSource, SendLogStatus
from apps.outbound.models import AgentEvent, AutopilotCampaign, CampaignLead, CreditReservation, ReplyTriage
from apps.outbound.services.optimizer import HOT_INTENTS

ALLOWED_DAYS = (7, 30, 90)
DEFAULT_DAYS = 30


def _num(value) -> float:
    return float(round(Decimal(value or 0), 2))


def _rate(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


def _per(credits: float, n: int) -> float | None:
    return round(credits / n, 2) if n else None


class _Scope:
    """Querysets for one workspace, filtered to a time window on demand."""

    def __init__(self, workspace_id):
        self.workspace_id = workspace_id
        campaigns = AutopilotCampaign.objects.filter(workspace_id=workspace_id)
        self.seq_to_campaign = {
            seq: cid for cid, seq in campaigns.exclude(email_sequence=None).values_list("id", "email_sequence_id")
        }
        seq_ids = list(self.seq_to_campaign)
        self.sends = EmailSendLog.objects.filter(
            sequence_enrollment__sequence_id__in=seq_ids,
            status=SendLogStatus.SENT,
        ).exclude(source=SendLogSource.MANUAL_REPLY).annotate(at=Coalesce("sent_at", "created_at"))
        self.replies = EmailReply.objects.filter(sequence_enrollment__sequence_id__in=seq_ids).annotate(
            at=Coalesce("received_at", "detected_at")
        )
        self.found = CampaignLead.objects.filter(campaign__workspace_id=workspace_id)
        self.hot = ReplyTriage.objects.filter(workspace_id=workspace_id, intent__in=HOT_INTENTS)
        self.triage = ReplyTriage.objects.filter(workspace_id=workspace_id).exclude(intent="")
        self.meetings = CampaignLead.objects.filter(
            campaign__workspace_id=workspace_id, stage=CampaignLead.Stage.MEETING
        )
        self.credits = CreditReservation.objects.filter(
            workspace_id=workspace_id, status=CreditReservation.Status.CONFIRMED
        ).annotate(at=Coalesce("settled_at", "created_at"))

    @staticmethod
    def window(qs, field, start, end):
        return qs.filter(**{f"{field}__gte": start, f"{field}__lt": end})

    def totals(self, start, end) -> dict:
        w = self.window
        found = w(self.found, "created_at", start, end).count()
        sent = w(self.sends, "at", start, end).count()
        replies = w(self.replies, "at", start, end).count()
        hot = w(self.hot, "created_at", start, end).count()
        meetings = w(self.meetings, "updated_at", start, end).count()
        credits = _num(w(self.credits, "at", start, end).aggregate(t=Sum("amount"))["t"])
        return {
            "found": found,
            "sent": sent,
            "replies": replies,
            "hot_leads": hot,
            "meetings": meetings,
            "credits": credits,
            "reply_rate": _rate(replies, sent),
            "cost_per_hot_lead": _per(credits, hot),
        }


def _daily(scope: _Scope, start, end, days: int) -> list[dict]:
    def by_day(qs, field):
        rows = (
            scope.window(qs, field, start, end)
            .annotate(day=TruncDate(field))
            .values("day")
            .annotate(n=Count("id"))
        )
        return {r["day"]: r["n"] for r in rows}

    sent = by_day(scope.sends, "at")
    replies = by_day(scope.replies, "at")
    hot = by_day(scope.hot, "created_at")
    # One point per day, ending with the day the window ends on (zero-filled).
    last = timezone.localtime(end).date() if timezone.is_aware(end) else end.date()
    series = []
    for i in range(days - 1, -1, -1):
        d = last - timedelta(days=i)
        series.append({"date": d.isoformat(), "sent": sent.get(d, 0), "replies": replies.get(d, 0), "hot_leads": hot.get(d, 0)})
    return series


def _segments(scope: _Scope, start, end) -> list[dict]:
    w = scope.window
    campaigns = (
        AutopilotCampaign.objects.filter(workspace_id=scope.workspace_id)
        .exclude(status=AutopilotCampaign.Status.STOPPED)
        .select_related("icp")
    )
    found = dict(
        w(scope.found, "created_at", start, end).values("campaign_id").annotate(n=Count("id")).values_list("campaign_id", "n")
    )
    meetings = dict(
        w(scope.meetings, "updated_at", start, end).values("campaign_id").annotate(n=Count("id")).values_list("campaign_id", "n")
    )
    credits = {
        cid: _num(t)
        for cid, t in w(scope.credits, "at", start, end)
        .exclude(campaign=None)
        .values("campaign_id")
        .annotate(t=Sum("amount"))
        .values_list("campaign_id", "t")
    }

    def per_sequence(qs, field):
        out: dict = {}
        rows = (
            w(qs, field, start, end)
            .values("sequence_enrollment__sequence_id")
            .annotate(n=Count("id"))
            .values_list("sequence_enrollment__sequence_id", "n")
        )
        for seq, n in rows:
            cid = scope.seq_to_campaign.get(seq)
            if cid:
                out[cid] = out.get(cid, 0) + n
        return out

    sent = per_sequence(scope.sends, "at")
    replies = per_sequence(scope.replies, "at")
    hot: dict = {}
    for cl_campaign, seq in w(scope.hot, "created_at", start, end).values_list(
        "campaign_lead__campaign_id", "reply__sequence_enrollment__sequence_id"
    ):
        cid = cl_campaign or scope.seq_to_campaign.get(seq)
        if cid:
            hot[cid] = hot.get(cid, 0) + 1

    rows = []
    for c in campaigns:
        s, r, h, cr = sent.get(c.id, 0), replies.get(c.id, 0), hot.get(c.id, 0), credits.get(c.id, 0.0)
        rows.append({
            "id": str(c.id),
            "name": c.name,
            "status": c.status,
            "performance": c.performance,
            "fit_score": c.icp.fit_score if c.icp_id else None,
            "found": found.get(c.id, 0),
            "sent": s,
            "replies": r,
            "hot": h,
            "meetings": meetings.get(c.id, 0),
            "reply_rate": _rate(r, s),
            "credits": cr,
            "cost_per_hot": _per(cr, h),
        })
    rows.sort(key=lambda x: (-(x["reply_rate"] or 0), -x["sent"]))
    return rows


def _agents(workspace_id, start, end) -> list[dict]:
    rows = (
        AgentEvent.objects.filter(workspace_id=workspace_id, created_at__gte=start, created_at__lt=end)
        .values("agent", "kind")
        .annotate(n=Count("id"))
        .order_by("agent", "-n")
    )
    by_agent: dict[str, dict] = {a: {"agent": a, "total": 0, "kinds": []} for a, _ in AgentEvent.Agent.choices}
    for r in rows:
        entry = by_agent.setdefault(r["agent"], {"agent": r["agent"], "total": 0, "kinds": []})
        entry["total"] += r["n"]
        entry["kinds"].append({"kind": r["kind"], "count": r["n"]})
    return list(by_agent.values())


def _intents(scope: _Scope, start, end) -> list[dict]:
    rows = (
        scope.window(scope.triage, "created_at", start, end)
        .values("intent")
        .annotate(n=Count("id"))
        .order_by("-n")
    )
    return [{"intent": r["intent"], "count": r["n"]} for r in rows]


def parse_days(raw) -> int | None:
    """Return a supported window length, None if the value is invalid."""
    if raw in (None, ""):
        return DEFAULT_DAYS
    try:
        days = int(raw)
    except (TypeError, ValueError):
        return None
    return days if days in ALLOWED_DAYS else None


def build_insights(workspace_id, days: int = DEFAULT_DAYS, *, now=None) -> dict:
    end = now or timezone.now()
    start = end - timedelta(days=days)
    prev_start = start - timedelta(days=days)
    scope = _Scope(workspace_id)
    current = scope.totals(start, end)
    previous = scope.totals(prev_start, start)
    return {
        "days": days,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "totals": current,
        "previous": previous,
        "daily": _daily(scope, start, end, days),
        "segments": _segments(scope, start, end),
        "agents": _agents(workspace_id, start, end),
        "intents": _intents(scope, start, end),
    }
