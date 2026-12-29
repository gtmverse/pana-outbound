"""Rebuild the team activity log from existing outbound rows.

    python manage.py backfill_agent_events [--workspace <id>]

Safe to re-run: every event is keyed by its source row, so nothing is logged twice.
"""

from __future__ import annotations

from collections import Counter
from datetime import timedelta

from django.core.management.base import BaseCommand

from apps.email_campaigns.models import EmailReply, EmailSendLog, SendLogStatus
from apps.outbound.models import AutopilotCampaign, CampaignLead, ReplyTriage
from apps.outbound.services import agent_events as ev

Stage = CampaignLead.Stage
Action = ReplyTriage.Action
AFTER_ENROLL = {Stage.ENROLLED, Stage.REPLIED, Stage.INTERESTED, Stage.MEETING, Stage.NOT_INTERESTED,
                Stage.BOUNCED, Stage.FINISHED, Stage.UNSUBSCRIBED}


class Command(BaseCommand):
    help = "Backfill AgentEvent rows (team activity log) from existing campaigns, leads, sends and replies."

    def add_arguments(self, parser):
        parser.add_argument("--workspace", help="Only this workspace id.")

    def handle(self, *args, **opts):
        counts: Counter = Counter()

        def log(ws, agent, kind, text, **kw):
            if ev.log(ws, agent, kind, text, **kw):
                counts[(str(ws), agent)] += 1

        campaigns = AutopilotCampaign.objects.select_related("icp", "email_sequence")
        if opts.get("workspace"):
            campaigns = campaigns.filter(workspace_id=opts["workspace"])
        by_sequence = {}
        for c in campaigns:
            ws = c.workspace_id
            log(ws, ev.ATLAS, "segment_created", ev.opened_text(c), campaign=c, ref=str(c.pk), at=c.created_at)
            if c.email_sequence_id:
                by_sequence[c.email_sequence_id] = c
                seq = c.email_sequence
                log(ws, ev.QUILL, "wrote_sequence", ev.sequence_text(c, seq.steps.count()), campaign=c,
                    ref=str(seq.pk), at=max(seq.created_at, c.created_at) + timedelta(seconds=1))
            if c.status == AutopilotCampaign.Status.PAUSED:
                reason = (c.pause_reason or "").removeprefix("Paused by optimizer: ").rstrip(".")
                log(ws, ev.ATLAS, "segment_paused", f'Paused "{c.name}"' + (f": {reason}" if reason else ""),
                    campaign=c, ref=f"{c.pk}:paused", at=c.updated_at)
            if c.performance == AutopilotCampaign.Performance.SCALING:
                log(ws, ev.ATLAS, "segment_scaling", f'Scaling "{c.name}": it gets the best replies', campaign=c,
                    ref=f"{c.pk}:scaling", at=c.updated_at)

            for cl in CampaignLead.objects.filter(campaign=c).select_related("lead", "campaign"):
                ref = str(cl.pk)
                if cl.lead_id:
                    log(ws, ev.SCOUT, "found_prospect", ev.found_text(cl), campaign=c, lead=cl.lead_id, ref=ref,
                        at=cl.created_at)
                elif cl.stage == Stage.LOCKED:
                    log(ws, ev.SCOUT, "locked_prospect", ev.locked_text(cl), campaign=c, ref=ref, at=cl.created_at)
                name = ev.lead_name(cl.lead, cl.preview)
                if cl.stage == Stage.DRAFTED or (cl.stage in AFTER_ENROLL and cl.enrolled_at):
                    # Between finding and queuing, so the three steps read in order.
                    end = cl.enrolled_at or cl.updated_at
                    wrote_at = cl.created_at + (end - cl.created_at) / 2 if end > cl.created_at else cl.created_at
                    log(ws, ev.QUILL, "wrote_email", f"Wrote a personalised email for {name}{ev.at_company(cl)}",
                        campaign=c, lead=cl.lead_id, ref=ref, at=wrote_at)
                if cl.stage in AFTER_ENROLL and cl.enrolled_at:
                    log(ws, ev.RELAY, "queued_email", f"Queued email to {name}{ev.at_company(cl)}", campaign=c,
                        lead=cl.lead_id, ref=ref, at=cl.enrolled_at)

        sends = EmailSendLog.objects.filter(
            status=SendLogStatus.SENT, sequence_enrollment__sequence_id__in=list(by_sequence)
        ).select_related("lead", "sequence_step", "sequence_enrollment")
        for log_row in sends:
            c = by_sequence[log_row.sequence_enrollment.sequence_id]
            step = log_row.sequence_step.step_order if log_row.sequence_step_id else None
            name = ev.lead_name(log_row.lead, fallback=log_row.recipient_email)
            log(c.workspace_id, ev.RELAY, "emailed", f"Emailed {name}" + (f" (step {step})" if step and step > 1 else ""),
                campaign=c, lead=log_row.lead_id, ref=str(log_row.pk), at=log_row.sent_at or log_row.created_at)

        replies = EmailReply.objects.filter(
            sequence_enrollment__sequence_id__in=list(by_sequence)
        ).select_related("sequence_enrollment__lead")
        for r in replies:
            c = by_sequence[r.sequence_enrollment.sequence_id]
            lead = r.sequence_enrollment.lead
            log(c.workspace_id, ev.ECHO, "reply_received",
                f"{ev.lead_name(lead, fallback=r.from_name or r.from_email)} replied",
                campaign=c, lead=lead, ref=str(r.pk), at=r.received_at or r.detected_at)
            t = ReplyTriage.objects.filter(reply=r).first()
            if not t:
                continue
            name = ev.lead_name(lead, fallback=r.from_name or r.from_email)
            if t.action == Action.DRAFT_READY:
                log(t.workspace_id, ev.ECHO, "drafted_reply", f"Drafted a reply to {name} for your approval",
                    campaign=c, lead=lead, ref=str(t.pk), at=t.created_at)
            elif t.action in (Action.AUTO_REPLIED, Action.SENT):
                log(t.workspace_id, ev.ECHO, "answered_reply", f"Answered {name}", campaign=c, lead=lead,
                    ref=str(t.pk), at=t.handled_at or t.created_at)

        if not counts:
            self.stdout.write("Nothing to backfill.")
        for (ws, agent), n in sorted(counts.items()):
            self.stdout.write(f"{ws} {agent}: {n}")
