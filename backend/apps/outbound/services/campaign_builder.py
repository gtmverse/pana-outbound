"""Create an autopilot campaign (with its AI-written email sequence) from an ICP."""

from __future__ import annotations

import html
from datetime import time
from decimal import Decimal

from django.db import transaction

from apps.email_campaigns.models import (
    EmailSequence,
    MailboxConnection,
    SequenceStatus,
    SequenceStep,
    SequenceTriggerType,
)
from apps.email_campaigns.services.sender_pool import sync_primary_sender_fields
from apps.outbound.models import AutopilotCampaign, CompanyProfile, ICP
from apps.outbound.services import ai, channels, credits


class CampaignBuildError(Exception):
    pass


def profile_payload(profile: CompanyProfile | None) -> dict:
    if not profile:
        return {}
    return {
        "company_name": profile.company_name,
        "summary": profile.summary,
        "offering": profile.offering,
        "value_props": profile.value_props,
        "proof_points": profile.proof_points,
        "tone": profile.tone,
    }


def icp_payload(icp: ICP) -> dict:
    return {
        "name": icp.name,
        "description": icp.description,
        "titles": (icp.filters or {}).get("person_titles", []),
        "industries": (icp.filters or {}).get("organization_industries", []),
        "persona": icp.persona,
    }


def text_to_html(text: str) -> str:
    """Plain-text email (blank-line paragraphs) -> simple HTML, placeholders kept."""
    paragraphs = [p.strip() for p in (text or "").split("\n\n") if p.strip()]
    return "".join(
        "<p>" + html.escape(p, quote=False).replace("\n", "<br>") + "</p>" for p in paragraphs
    )


def _budget_value(budget: dict, key: str):
    value = (budget or {}).get(key)
    if value in (None, ""):
        return None
    return Decimal(str(value)) if "credits" in key else value


def _suggested_from(workspace, icp: ICP) -> str:
    """The website a suggested segment came from: the one analyzed for this workspace."""
    if icp.source != ICP.Source.WEBSITE_AI:
        return ""
    site = CompanyProfile.objects.filter(workspace_id=workspace.id).values_list("website_url", flat=True).first()
    return (site or "")[:500]


def write_plan_copy(*, workspace, icp: ICP, plan: list[dict], user=None) -> list[dict]:
    """Write the words for every step of a channel plan that has none yet.

    Charged once (ACTION_SEQUENCE_WRITE). Steps that already have copy keep it.
    Returns the plan with copy on every step.
    """
    profile = profile_payload(CompanyProfile.objects.filter(workspace=workspace).first())
    target = icp_payload(icp)
    reservation = credits.reserve(workspace.id, credits.ACTION_SEQUENCE_WRITE, reference=f"icp:{icp.id}")
    try:
        emails = []
        n_emails = channels.email_count(plan)
        if any(channels.needs_copy(s) for s in plan if s["channel"] == channels.EMAIL):
            draft = ai.write_sequence(profile, target, steps=n_emails)
            if not draft.steps:
                raise CampaignBuildError("The AI did not return any emails; try again.")
            emails = draft.steps[:n_emails]
        li_copy = None
        li = [s for s in channels.linkedin_steps(plan) if channels.needs_copy(s)]
        if li:
            all_li = channels.linkedin_steps(plan)
            li_copy = ai.write_linkedin_copy(
                profile,
                target,
                invite=any(s["action"] == "invite" for s in all_li),
                messages=sum(1 for s in all_li if s["action"] == "message"),
            )
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=getattr(user, "id", None))
    return channels.fill_copy(plan, emails, li_copy)


def auto_create_campaign(
    *,
    workspace,
    icp: ICP,
    mailbox_ids: list,
    mode: str = AutopilotCampaign.Mode.REVIEW_FIRST,
    budget: dict | None = None,
    name: str = "",
    user=None,
    auto_created: bool = False,
    allow_no_mailbox: bool = False,
    steps: list[dict] | None = None,
    event_job=None,
    channel_steps: list[dict] | None = None,
    linkedin_connection_ids: list | None = None,
) -> AutopilotCampaign:
    """Write the sequence and create the campaign (status DRAFT).

    allow_no_mailbox: the autostart flow builds campaigns before a mailbox is
    connected; they draft sample prospects and start sending once one is.
    steps: emails already written and reviewed ([{delay_days, subject, body}]);
    when given, no new sequence is written (and none is charged).
    event_job: makes this an event campaign (a fixed list instead of a search).
    channel_steps: the planned email + LinkedIn sequence (see services.channels);
    None keeps the classic three-email sequence.
    linkedin_connection_ids: LinkedIn accounts that run the LinkedIn steps.
    """
    mailboxes = list(
        MailboxConnection.objects.filter(workspace=workspace, id__in=mailbox_ids or [])
    )
    if not mailboxes and not allow_no_mailbox:
        raise CampaignBuildError("Connect and select at least one mailbox to send from.")

    plan: list[dict] = []
    accounts: list = []
    if channel_steps is not None and not steps:
        try:
            plan = channels.clean_steps(channel_steps)
        except channels.ChannelPlanError as exc:
            raise CampaignBuildError(str(exc)) from exc
        if channels.is_multichannel(plan):
            accounts = channels.connected_accounts(workspace.id, linkedin_connection_ids or [])
            if not accounts:
                raise CampaignBuildError("Connect and pick a LinkedIn account to run the LinkedIn steps.")
    linkedin_copy = None

    if steps:
        draft = ai.SequenceDraft(steps=[
            ai.SequenceStepDraft(
                delay_days=int(s.get("delay_days") or 0),
                subject=str(s.get("subject") or ""),
                body=str(s.get("body") or ""),
            )
            for s in steps
        ])
    elif plan:
        # Multichannel plan: copy the user wrote or edited is used as-is; only
        # steps without copy are written (and only then is writing charged).
        if channels.missing_copy(plan):
            plan = write_plan_copy(workspace=workspace, icp=icp, plan=plan, user=user)
        draft = ai.SequenceDraft(steps=[
            ai.SequenceStepDraft(delay_days=0, subject=s.get("subject") or "", body=s.get("body") or "")
            for s in plan if s["channel"] == channels.EMAIL
        ])
    else:
        profile = CompanyProfile.objects.filter(workspace=workspace).first()
        reservation = credits.reserve(
            workspace.id, credits.ACTION_SEQUENCE_WRITE, reference=f"icp:{icp.id}"
        )
        try:
            draft = ai.write_sequence(profile_payload(profile), icp_payload(icp), steps=3)
            if not draft.steps:
                raise CampaignBuildError("The AI did not return any emails; try again.")
            draft.steps = draft.steps[:3]
        except Exception:
            credits.release(reservation)
            raise
        credits.confirm(reservation, user_id=getattr(user, "id", None))

    budget = budget or {}
    with transaction.atomic():
        sequence = EmailSequence.objects.create(
            workspace=workspace,
            name=f"Autopilot · {name or icp.name}"[:255],
            description="Generated by Outbound Autopilot.",
            status=SequenceStatus.DRAFT,
            trigger_type=SequenceTriggerType.MANUAL_ENROLLMENT,
            # Cold outbound: prospects have not opted in; every email carries
            # an unsubscribe link and unsubscribes are honoured workspace-wide.
            require_consent=False,
            send_window_start=time(9, 0),
            send_window_end=time(17, 0),
            send_weekdays=[0, 1, 2, 3, 4],
            timezone="UTC",
            # 9-5 on weekdays in each prospect's own time zone (UTC when unknown).
            use_recipient_timezone=True,
            created_by=user,
        )
        if mailboxes:
            sync_primary_sender_fields(
                sequence, [{"mailbox_id": str(m.id), "weight": 1} for m in mailboxes]
            )
        planned_delays = channels.channel_delays(plan, channels.EMAIL) if plan else []
        for order, step in enumerate(draft.steps, start=1):
            if order <= len(planned_delays):
                delay = planned_delays[order - 1]
            else:
                delay = max(0, int(step.delay_days)) if order > 1 else 0
            SequenceStep.objects.create(
                sequence=sequence,
                step_order=order,
                delay_days=delay,
                subject=step.subject[:500],
                body_html=text_to_html(step.body),
            )
        linkedin_sequence = None
        if accounts:
            linkedin_sequence = channels.build_linkedin_sequence(
                workspace=workspace, name=name or icp.name, steps=plan, copy=linkedin_copy, accounts=accounts, user=user
            )
        campaign = AutopilotCampaign.objects.create(
            workspace=workspace,
            name=(name or icp.name)[:255],
            icp=icp,
            mode=mode if mode in AutopilotCampaign.Mode.values else AutopilotCampaign.Mode.REVIEW_FIRST,
            email_sequence=sequence,
            max_total_credits=_budget_value(budget, "max_total_credits"),
            max_daily_credits=_budget_value(budget, "max_daily_credits"),
            max_leads_per_day=_budget_value(budget, "max_leads_per_day"),
            end_date=_budget_value(budget, "end_date"),
            auto_created=auto_created,
            source_website=_suggested_from(workspace, icp),
            event_job=event_job,
            linkedin_sequence=linkedin_sequence,
            channel_steps=plan,
            created_by=user,
        )
        if mailboxes:
            campaign.mailboxes.set(mailboxes)
    return campaign


def attach_mailboxes(campaign: AutopilotCampaign, mailboxes: list) -> None:
    """Add mailboxes to a campaign and its sequence's sender pool."""
    if not mailboxes:
        return
    campaign.mailboxes.add(*mailboxes)
    if campaign.email_sequence:
        sync_primary_sender_fields(
            campaign.email_sequence,
            [{"mailbox_id": str(m.id), "weight": 1} for m in campaign.mailboxes.all()],
        )
