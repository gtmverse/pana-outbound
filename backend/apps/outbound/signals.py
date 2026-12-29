"""Unblock autopilot automatically when the user fixes what it was waiting on."""

from __future__ import annotations

import logging

from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.billing.models import WorkspaceCreditBalance
from apps.email_campaigns.models import EmailUnsubscribe, MailboxConnection

logger = logging.getLogger(__name__)


def _mailbox_needed(mailbox: MailboxConnection) -> bool:
    """Cheap check so routine mailbox saves (token refresh) do nothing."""
    from apps.outbound.models import AutopilotCampaign, AutostartJob

    campaigns = AutopilotCampaign.objects.filter(
        workspace_id=mailbox.workspace_id, auto_created=True
    ).exclude(status__in=(AutopilotCampaign.Status.STOPPED, AutopilotCampaign.Status.COMPLETED))
    return (
        campaigns.exclude(mailboxes=mailbox).exists()
        or campaigns.filter(status=AutopilotCampaign.Status.DRAFT).exists()
        or AutostartJob.objects.filter(
            workspace_id=mailbox.workspace_id,
            status=AutostartJob.Status.WAITING,
            blocker=AutostartJob.Blocker.MAILBOX,
        ).exists()
    )


@receiver(post_save, sender=MailboxConnection, dispatch_uid="outbound_mailbox_ready")
def mailbox_ready(sender, instance: MailboxConnection, **kwargs):
    if kwargs.get("raw") or not instance.can_send:
        return
    if not _mailbox_needed(instance):
        return
    mailbox_id = instance.pk

    def run():
        from apps.outbound.services.autostart import on_mailbox_ready
        from apps.outbound.tasks import run_autopilot_campaign

        mailbox = MailboxConnection.objects.filter(pk=mailbox_id).first()
        if not mailbox or not mailbox.can_send:
            return
        try:
            for campaign_id in on_mailbox_ready(mailbox):
                run_autopilot_campaign.delay(str(campaign_id))
        except Exception:
            logger.exception("Activating autopilot for mailbox %s failed", mailbox_id)

    transaction.on_commit(run)


@receiver(post_save, sender=WorkspaceCreditBalance, dispatch_uid="outbound_credits_added")
def credits_added(sender, instance: WorkspaceCreditBalance, **kwargs):
    if kwargs.get("raw"):
        return
    from apps.outbound.models import AutopilotCampaign, AutostartJob
    from apps.outbound.services.autopilot import PAUSE_OUT_OF_CREDITS

    workspace_id = instance.workspace_id
    waiting = (
        AutopilotCampaign.objects.filter(
            workspace_id=workspace_id,
            status=AutopilotCampaign.Status.PAUSED,
            pause_reason=PAUSE_OUT_OF_CREDITS,
        ).exists()
        or AutostartJob.objects.filter(
            workspace_id=workspace_id,
            status=AutostartJob.Status.WAITING,
            blocker=AutostartJob.Blocker.CREDITS,
        ).exists()
    )
    if not waiting:
        return

    def run():
        from apps.outbound.services.autostart import on_credits_added
        from apps.outbound.tasks import run_autopilot_campaign

        try:
            for campaign_id in on_credits_added(workspace_id):
                run_autopilot_campaign.delay(str(campaign_id))
        except Exception:
            logger.exception("Resuming autopilot after top-up failed for %s", workspace_id)

    transaction.on_commit(run)


@receiver(post_save, sender=EmailUnsubscribe, dispatch_uid="outbound_prospect_unsubscribed")
def prospect_unsubscribed(sender, instance: EmailUnsubscribe, created: bool, **kwargs):
    """Unsubscribed (link, reply, or added by hand): show it on the prospect
    in every segment. Sending already stopped in the email app."""
    if kwargs.get("raw") or not created:
        return
    from apps.outbound.services.exclusions import on_unsubscribed

    try:
        on_unsubscribed(instance.workspace_id, instance.email)
    except Exception:
        logger.exception("Marking prospects unsubscribed failed for %s", instance.pk)
