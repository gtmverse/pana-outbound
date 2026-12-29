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


def snapshot_payload(company: dict | None) -> dict:
    """A setup run's company snapshot, shaped like profile_payload ({} if it says nothing)."""
    company = company or {}
    if not (company.get("offering") or company.get("summary")):
        return {}
    return {
        "company_name": company.get("company_name", ""),
        "summary": company.get("summary", ""),
        "offering": company.get("offering", ""),
        "value_props": company.get("value_props") or [],
        "proof_points": company.get("proof_points") or [],
        "tone": company.get("tone", ""),
    }


def seller_profile(workspace, icp: ICP | None = None) -> dict:
    """The company Quill writes as: the website this audience is emailed for
    (what its setup run learned), else the workspace's company profile."""
    site = getattr(icp, "seller_website", "") if icp else ""
    if site:
        from apps.outbound.services.autostart import latest_job

        job = latest_job(workspace.id, site=site)
        payload = snapshot_payload(job.company if job else None)
        if payload:
            return payload
        profile = CompanyProfile.objects.filter(workspace_id=workspace.id).first()
        from apps.outbound.services.autostart import site_host

        if profile and site_host(profile.website_url) == site_host(site):
            return profile_payload(profile)
    return profile_payload(CompanyProfile.objects.filter(workspace_id=workspace.id).first())


def with_tone(profile: dict, tone: str | None) -> dict:
    """The profile Quill writes from, with this segment's tone when one is set."""
    tone = (tone or "").strip()
    return {**profile, "tone": tone} if tone else profile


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
    """The website (company) a segment is for: its audience's earlier segments',
    else the company in this workspace's profile. An audience you describe or
    build yourself still sells that company, so it goes with its site too.
    A people search goes with the website you picked to email them for; event
    segments, and searches with none picked, stand on their own."""
    if icp.seller_website:
        return icp.seller_website[:500]
    if icp.source in (ICP.Source.EVENT, ICP.Source.SEARCH):
        return ""
    # A new segment on an audience used before stays with that audience's
    # website, even after another site has been read since.
    earlier = icp.campaigns.exclude(source_website="").values_list("source_website", flat=True).first()
    if earlier:
        return earlier
    from apps.outbound.models import AutostartJob

    earlier = (
        AutostartJob.objects.filter(campaigns__icp=icp).exclude(website_url="")
        .order_by("started_at").values_list("website_url", flat=True).first()
    )
    if earlier:
        return earlier[:500]
    site = CompanyProfile.objects.filter(workspace_id=workspace.id).values_list("website_url", flat=True).first()
    return (site or "")[:500]


def write_plan_copy(*, workspace, icp: ICP, plan: list[dict], user=None, tone: str = "") -> list[dict]:
    """Write the words for every step of a channel plan that has none yet.

    Charged once (ACTION_SEQUENCE_WRITE). Steps that already have copy keep it.
    Returns the plan with copy on every step.
    """
    profile = with_tone(seller_profile(workspace, icp), tone)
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
    tone: str = "",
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
    elif mode == AutopilotCampaign.Mode.MANUAL:
        # Manual: you write each person's emails, so no shared copy is written
        # (and nothing is charged). The steps only set how many and when.
        plan = plan or [
            {"channel": channels.EMAIL, "action": channels.EMAIL, "wait_days": d} for d in (0, 3, 4)
        ]
        draft = ai.SequenceDraft(steps=[
            ai.SequenceStepDraft(delay_days=0, subject=s.get("subject") or "", body=s.get("body") or "")
            for s in plan if s["channel"] == channels.EMAIL
        ])
    elif plan:
        # Multichannel plan: copy the user wrote or edited is used as-is; only
        # steps without copy are written (and only then is writing charged).
        if channels.missing_copy(plan):
            plan = write_plan_copy(workspace=workspace, icp=icp, plan=plan, user=user, tone=tone)
        draft = ai.SequenceDraft(steps=[
            ai.SequenceStepDraft(delay_days=0, subject=s.get("subject") or "", body=s.get("body") or "")
            for s in plan if s["channel"] == channels.EMAIL
        ])
    else:
        profile = seller_profile(workspace, icp)
        reservation = credits.reserve(
            workspace.id, credits.ACTION_SEQUENCE_WRITE, reference=f"icp:{icp.id}"
        )
        try:
            draft = ai.write_sequence(with_tone(profile, tone), icp_payload(icp), steps=3)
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
            tone=(tone or "").strip()[:255],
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


def has_shared_copy(campaign: AutopilotCampaign) -> bool:
    """Every email step has words: what Quill needs to write from (not manual)."""
    if not campaign.email_sequence_id:
        return False
    steps = list(campaign.email_sequence.steps.all())
    return bool(steps) and all(s.subject.strip() and s.body_html.strip() for s in steps)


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


# ------------------------------------------------------- editing a sequence


def _linkedin_part(plan: list[dict]) -> list[tuple]:
    return [(s["action"], s.get("text") or "") for s in plan if s["channel"] == channels.LINKEDIN]


def campaign_plan(campaign: AutopilotCampaign) -> list[dict]:
    """The segment's sequence as the builder edits it: every step in order,
    email steps carrying the copy that is in the sequence now."""
    from apps.outbound.services.autopilot import _html_to_text

    email_steps = list(campaign.email_sequence.steps.order_by("step_order")) if campaign.email_sequence_id else []
    plan = [dict(s) for s in (campaign.channel_steps or [])]
    if not plan:
        plan = [{"channel": channels.EMAIL, "action": channels.EMAIL, "wait_days": s.delay_days} for s in email_steps]
    e = 0
    for s in plan:
        if s["channel"] == channels.EMAIL and e < len(email_steps):
            step = email_steps[e]
            s["subject"] = step.subject
            s["body"] = _html_to_text(step.body_html)
            e += 1
    return plan


def sequence_locked(campaign: AutopilotCampaign) -> bool:
    """People are in the sequence: the words and waits can change, the steps can't."""
    from apps.email_campaigns.models import SequenceEnrollment

    return bool(campaign.email_sequence_id) and SequenceEnrollment.objects.filter(sequence_id=campaign.email_sequence_id).exists()


def update_campaign_plan(campaign: AutopilotCampaign, raw_steps: list[dict]) -> list[dict]:
    """Save the builder's steps onto the segment's email sequence.

    Copy and waits can always change; adding, removing or reordering steps
    only while nobody is in the sequence. LinkedIn steps are fixed once the
    segment exists (their sequence runs separately). People Quill already
    wrote for keep their own emails; new people get this version.
    """
    try:
        plan = channels.clean_steps(raw_steps)
    except channels.ChannelPlanError as exc:
        raise CampaignBuildError(str(exc)) from exc
    current = campaign_plan(campaign)
    if _linkedin_part(plan) != _linkedin_part(current) or [s["channel"] for s in plan if s["channel"] == channels.LINKEDIN] != [
        s["channel"] for s in current if s["channel"] == channels.LINKEDIN
    ]:
        raise CampaignBuildError("LinkedIn steps can't be changed after the segment is created.")
    email_plan = [s for s in plan if s["channel"] == channels.EMAIL]
    # Manual segments have no shared words: each person's emails are written by hand.
    if campaign.mode != AutopilotCampaign.Mode.MANUAL and any(not (s.get("subject") and s.get("body")) for s in email_plan):
        raise CampaignBuildError("Every email needs a subject and a message.")
    if not campaign.email_sequence_id:
        raise CampaignBuildError("This segment has no email sequence.")
    existing = list(campaign.email_sequence.steps.order_by("step_order"))
    if len(email_plan) != len(existing) and sequence_locked(campaign):
        raise CampaignBuildError(
            "People are already in this sequence: you can change the words and the waits, not add or remove emails."
        )
    delays = channels.channel_delays(plan, channels.EMAIL)
    with transaction.atomic():
        for order, s in enumerate(email_plan, start=1):
            fields = {"subject": (s.get("subject") or "")[:500], "body_html": text_to_html(s.get("body") or ""), "delay_days": delays[order - 1] if order > 1 else 0}
            if order <= len(existing):
                step = existing[order - 1]
                for k, v in fields.items():
                    setattr(step, k, v)
                step.save(update_fields=[*fields, "updated_at"])
            else:
                SequenceStep.objects.create(sequence=campaign.email_sequence, step_order=order, **fields)
        for step in existing[len(email_plan):]:
            step.delete()
        if campaign.channel_steps:
            campaign.channel_steps = [
                {k: v for k, v in s.items() if k not in ("subject", "body")} if s["channel"] == channels.EMAIL else s
                for s in plan
            ]
            campaign.save(update_fields=["channel_steps", "updated_at"])
    return campaign_plan(campaign)
