"""Learn which segments work and move sending capacity toward them.

Every autopilot tick, each active campaign (one per segment/ICP) is scored on
the emails it has sent, the replies it got and how many of those replies were
positive (interested, wants a meeting, asked a question). Its performance label
and capacity_weight follow; mailbox capacity is split by weight (see
autopilot.mailbox_share). A segment that keeps getting nothing is paused when a
better one can take its sends.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from decimal import Decimal
from statistics import median

from django.db.models import Q

from apps.email_campaigns.models import EmailReply, EmailSendLog, SendLogStatus
from apps.outbound.models import AutopilotCampaign, CampaignLead, ReplyTriage

logger = logging.getLogger(__name__)

Performance = AutopilotCampaign.Performance

LEARNING_MIN_SENT = 40
UNDERPERFORMING_MIN_SENT = 80
PAUSE_MIN_SENT = 150
WORKING_REPLY_RATE = 0.01

WEIGHTS = {
    Performance.LEARNING: Decimal("1"),
    Performance.WORKING: Decimal("1"),
    Performance.SCALING: Decimal("2"),
    Performance.UNDERPERFORMING: Decimal("0.25"),
}

POSITIVE_INTENTS = (
    ReplyTriage.Intent.INTERESTED,
    ReplyTriage.Intent.MEETING,
    ReplyTriage.Intent.QUESTION,
)
HOT_INTENTS = (ReplyTriage.Intent.INTERESTED, ReplyTriage.Intent.MEETING)
POSITIVE_STAGES = (CampaignLead.Stage.INTERESTED, CampaignLead.Stage.MEETING)


def optimizer_pause_reason(sent: int) -> str:
    return f"Paused by optimizer: no replies after {sent} emails; budget moved to better segments"


@dataclass
class SegmentStats:
    sent: int = 0
    replies: int = 0
    positive: int = 0
    hot: int = 0

    @property
    def reply_rate(self) -> float:
        return self.replies / self.sent if self.sent else 0.0

    @property
    def positive_rate(self) -> float:
        return self.positive / self.sent if self.sent else 0.0


def _campaign_lead_ids(campaign: AutopilotCampaign) -> set:
    return set(
        campaign.campaign_leads.exclude(lead=None).values_list("lead_id", flat=True)
    )


def segment_stats(campaign: AutopilotCampaign) -> SegmentStats:
    stats = SegmentStats()
    seq_id = campaign.email_sequence_id
    if seq_id:
        stats.sent = EmailSendLog.objects.filter(
            sequence_enrollment__sequence_id=seq_id, status=SendLogStatus.SENT
        ).count()
        stats.replies = (
            EmailReply.objects.filter(sequence_enrollment__sequence_id=seq_id)
            .values("sequence_enrollment_id").distinct().count()
        )
    triage_filter = Q(campaign_lead__campaign=campaign)
    if seq_id:
        triage_filter |= Q(reply__sequence_enrollment__sequence_id=seq_id)
    triages = ReplyTriage.objects.filter(triage_filter)

    def lead_ids(intents) -> set:
        ids = set()
        for cl_lead, enr_lead in triages.filter(intent__in=intents).values_list(
            "campaign_lead__lead_id", "reply__sequence_enrollment__lead_id"
        ):
            ids.add(cl_lead or enr_lead)
        ids.discard(None)
        return ids

    staged = set(
        campaign.campaign_leads.filter(stage__in=POSITIVE_STAGES)
        .exclude(lead=None).values_list("lead_id", flat=True)
    )
    stats.positive = len(lead_ids(POSITIVE_INTENTS) | staged)
    stats.hot = len(lead_ids(HOT_INTENTS) | staged)
    return stats


def classify(stats: SegmentStats, median_positive_rate: float) -> str:
    if stats.sent < LEARNING_MIN_SENT:
        return Performance.LEARNING
    if stats.positive >= 1 and stats.positive_rate >= 2 * median_positive_rate:
        return Performance.SCALING
    if stats.positive >= 1 or stats.reply_rate >= WORKING_REPLY_RATE:
        return Performance.WORKING
    if stats.sent >= UNDERPERFORMING_MIN_SENT:
        return Performance.UNDERPERFORMING
    return Performance.LEARNING


def rebalance_workspace(workspace_id) -> dict:
    """Relabel, reweight and (if warranted) pause this workspace's active segments."""
    from apps.outbound.services.autopilot import pause

    campaigns = list(
        AutopilotCampaign.objects.filter(
            workspace_id=workspace_id, status=AutopilotCampaign.Status.ACTIVE
        )
    )
    if not campaigns:
        return {}
    from apps.outbound.services import agent_runs

    with agent_runs.track(
        workspace_id, "atlas", "Reviewing segment performance",
        detail=f"Comparing {len(campaigns)} live segment{'s' if len(campaigns) != 1 else ''}",
        total=len(campaigns),
    ) as run:
        result = _rebalance(campaigns, run)
        counts = {}
        for label in result.values():
            counts[label] = counts.get(label, 0) + 1
        run.finish(
            f"Reviewed {len(campaigns)} segment{'s' if len(campaigns) != 1 else ''}"
            + "".join(f", {n} {label}" for label, n in sorted(counts.items()))
        )
    return result


def _rebalance(campaigns: list, run) -> dict:
    from apps.outbound.services.autopilot import pause

    stats = {c.id: segment_stats(c) for c in campaigns}
    rates = [s.positive_rate for s in stats.values() if s.sent >= LEARNING_MIN_SENT]
    med = median(rates) if rates else 0.0

    labels = {c.id: classify(stats[c.id], med) for c in campaigns}
    result = {}
    for i, campaign in enumerate(campaigns):
        run.step(f'Checking "{campaign.name}"', done=i)
        st, label = stats[campaign.id], labels[campaign.id]
        others_ok = any(
            labels[o.id] != Performance.UNDERPERFORMING and o.id != campaign.id
            for o in campaigns
        )
        if (
            label == Performance.UNDERPERFORMING
            and st.sent >= PAUSE_MIN_SENT
            and st.replies == 0
            and others_ok
        ):
            campaign.performance = label
            campaign.capacity_weight = WEIGHTS[label]
            campaign.save(update_fields=["performance", "capacity_weight", "updated_at"])
            pause(campaign, optimizer_pause_reason(st.sent))
            # Later campaigns in this loop must not count it as a live sibling.
            labels[campaign.id] = Performance.UNDERPERFORMING
            result[str(campaign.id)] = "paused"
            continue
        weight = WEIGHTS[label]
        if campaign.performance != label or Decimal(campaign.capacity_weight) != weight:
            campaign.performance = label
            campaign.capacity_weight = weight
            campaign.save(update_fields=["performance", "capacity_weight", "updated_at"])
        result[str(campaign.id)] = label
    return result
