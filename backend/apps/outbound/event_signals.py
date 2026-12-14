"""Record what the outbound agents do as AgentEvents.

Most events are keyed by the source row (`ref`), so repeated saves never log
twice and the backfill can safely re-run. Campaign status/performance changes
are transitions, so they compare against the value before the save.
"""

from __future__ import annotations

from decimal import Decimal

from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from apps.email_campaigns.models import EmailReply, EmailSendLog, SendLogStatus
from apps.outbound.models import AutopilotCampaign, CampaignLead, ReplyTriage
from apps.outbound.services import agent_events as ev

Stage = CampaignLead.Stage
Action = ReplyTriage.Action


# ------------------------------------------------------------------ campaigns


@receiver(pre_save, sender=AutopilotCampaign, dispatch_uid="agent_events_campaign_before")
def _campaign_before(sender, instance: AutopilotCampaign, raw=False, **kwargs):
    instance._ev_before = None
    if raw or instance._state.adding:
        return
    instance._ev_before = (
        AutopilotCampaign.objects.filter(pk=instance.pk)
        .values("status", "performance", "capacity_weight", "email_sequence_id")
        .first()
    )


@receiver(post_save, sender=AutopilotCampaign, dispatch_uid="agent_events_campaign_after")
def _campaign_after(sender, instance: AutopilotCampaign, created=False, raw=False, **kwargs):
    if raw:
        return
    c, ws = instance, instance.workspace_id
    if created:
        ev.log(ws, ev.ATLAS, "segment_created", ev.opened_text(c), campaign=c, ref=str(c.pk), at=c.created_at)
    before = getattr(instance, "_ev_before", None) or {}
    if c.email_sequence_id and (created or not before.get("email_sequence_id")):
        steps = c.email_sequence.steps.count()
        ev.log(ws, ev.QUILL, "wrote_sequence", ev.sequence_text(c, steps), campaign=c, ref=str(c.email_sequence_id))
    if created or not before:
        return

    old_status, status = before.get("status"), c.status
    if old_status != status:
        if status == AutopilotCampaign.Status.PAUSED:
            reason = (c.pause_reason or "").removeprefix("Paused by optimizer: ").rstrip(".")
            ev.log(ws, ev.ATLAS, "segment_paused", f'Paused "{c.name}"' + (f": {reason}" if reason else ""), campaign=c)
        elif status == AutopilotCampaign.Status.ACTIVE:
            verb = "Launched" if old_status == AutopilotCampaign.Status.DRAFT else "Resumed"
            ev.log(ws, ev.ATLAS, "segment_resumed", f'{verb} "{c.name}"', campaign=c)
        elif status == AutopilotCampaign.Status.COMPLETED:
            ev.log(ws, ev.ATLAS, "segment_completed", f'Wrapped up "{c.name}"', campaign=c)

    if before.get("performance") != c.performance and c.performance == AutopilotCampaign.Performance.SCALING:
        ev.log(ws, ev.ATLAS, "segment_scaling", f'Scaling "{c.name}": it gets the best replies', campaign=c)
    elif status == AutopilotCampaign.Status.ACTIVE and before.get("capacity_weight") is not None:
        old_w, new_w = Decimal(before["capacity_weight"]), Decimal(c.capacity_weight)
        if new_w > old_w:
            ev.log(ws, ev.ATLAS, "capacity_shifted", f'Moved sending capacity toward "{c.name}"', campaign=c)
        elif new_w < old_w:
            ev.log(ws, ev.ATLAS, "capacity_shifted", f'Moved sending capacity away from "{c.name}": few replies so far', campaign=c)


# --------------------------------------------------------------- prospects


@receiver(post_save, sender=CampaignLead, dispatch_uid="agent_events_campaign_lead")
def _campaign_lead(sender, instance: CampaignLead, created=False, raw=False, **kwargs):
    if raw:
        return
    cl = instance
    ws = cl.campaign.workspace_id
    ref = str(cl.pk)
    # "Found" once the person is unlocked (has a lead); "locked" while
    # Apollo blocks the unlock. Each is stored once per prospect.
    if cl.lead_id:
        ev.log(ws, ev.SCOUT, "found_prospect", ev.found_text(cl), campaign=cl.campaign_id, lead=cl.lead_id, ref=ref)
    elif cl.stage == Stage.LOCKED:
        ev.log(ws, ev.SCOUT, "locked_prospect", ev.locked_text(cl), campaign=cl.campaign_id, ref=ref)
    if cl.stage == Stage.DRAFTED:
        ev.log(ws, ev.QUILL, "wrote_email", f"Wrote a personalised email for {ev.lead_name(cl.lead, cl.preview)}{ev.at_company(cl)}",
               campaign=cl.campaign_id, lead=cl.lead_id, ref=ref)
    elif cl.stage == Stage.ENROLLED:
        ev.log(ws, ev.RELAY, "queued_email", f"Queued email to {ev.lead_name(cl.lead, cl.preview)}{ev.at_company(cl)}",
               campaign=cl.campaign_id, lead=cl.lead_id, ref=ref, at=cl.enrolled_at)


# -------------------------------------------------------------------- sends


@receiver(post_save, sender=EmailSendLog, dispatch_uid="agent_events_send_log")
def _send_log(sender, instance: EmailSendLog, raw=False, **kwargs):
    if raw or instance.status != SendLogStatus.SENT or not instance.sequence_enrollment_id:
        return
    campaign = ev.campaign_for_enrollment(instance.sequence_enrollment)
    if campaign is None:
        return
    step = instance.sequence_step.step_order if instance.sequence_step_id else None
    name = ev.lead_name(instance.lead, fallback=instance.recipient_email)
    text = f"Emailed {name}" + (f" (step {step})" if step and step > 1 else "")
    ev.log(campaign.workspace_id, ev.RELAY, "emailed", text, campaign=campaign, lead=instance.lead_id,
           ref=str(instance.pk), at=instance.sent_at)


# ------------------------------------------------------------------ replies


@receiver(post_save, sender=EmailReply, dispatch_uid="agent_events_reply")
def _reply(sender, instance: EmailReply, created=False, raw=False, **kwargs):
    if raw or not created or not instance.sequence_enrollment_id:
        return
    enrollment = instance.sequence_enrollment
    campaign = ev.campaign_for_enrollment(enrollment)
    if campaign is None:
        return
    name = ev.lead_name(enrollment.lead, fallback=instance.from_name or instance.from_email)
    ev.log(campaign.workspace_id, ev.ECHO, "reply_received", f"{name} replied", campaign=campaign,
           lead=enrollment.lead_id, ref=str(instance.pk), at=instance.received_at or instance.detected_at)


@receiver(post_save, sender=ReplyTriage, dispatch_uid="agent_events_triage")
def _triage(sender, instance: ReplyTriage, raw=False, **kwargs):
    if raw or instance.action not in (Action.AUTO_REPLIED, Action.SENT, Action.DRAFT_READY):
        return
    t = instance
    reply = t.reply
    enrollment = reply.sequence_enrollment
    lead = enrollment.lead if enrollment else None
    name = ev.lead_name(lead, fallback=reply.from_name or reply.from_email)
    campaign = t.campaign_lead.campaign_id if t.campaign_lead_id else ev.campaign_for_enrollment(enrollment)
    if t.action == Action.DRAFT_READY:
        ev.log(t.workspace_id, ev.ECHO, "drafted_reply", f"Drafted a reply to {name} for your approval",
               campaign=campaign, lead=lead, ref=str(t.pk))
    else:
        # One "answered" per reply, whether the agent sent it or the user approved the draft.
        ev.log(t.workspace_id, ev.ECHO, "answered_reply", f"Answered {name}", campaign=campaign, lead=lead,
               ref=str(t.pk), at=t.handled_at)
