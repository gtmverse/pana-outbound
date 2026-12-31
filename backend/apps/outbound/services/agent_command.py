"""'Tell your agent': one instruction in plain language -> a reply and actions.

The model only chooses from a fixed set of actions; each is executed here with
the same services the UI uses, and validated against the workspace.
"""

from __future__ import annotations

import logging

from django.db import transaction

from apps.outbound.models import AutopilotCampaign, CompanyProfile, ICP
from apps.outbound.services import agent_events, ai, credits
from apps.outbound.services.overview import build_overview
from apps.outbound.services.website import normalize_url

logger = logging.getLogger(__name__)

ACTION_AGENT_COMMAND = credits.ACTION_AGENT_COMMAND
MAX_TEXT = 1000
REPLY_MODE_LABEL = {"auto": "Auto reply", "draft": "Draft for approval", "off": "Off"}


class CommandError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _context(workspace_id, profile: CompanyProfile | None) -> dict:
    overview = build_overview(workspace_id)
    return {
        "company": {
            "name": profile.company_name if profile else "",
            "offering": profile.offering if profile else "",
        },
        "reply_mode": profile.reply_mode if profile else "auto",
        "booking_url": profile.booking_url if profile else "",
        "counts": overview.get("counts") or {},
        "mailboxes_connected": overview.get("mailboxes_connected", 0),
        "credits_available": (overview.get("credits") or {}).get("available"),
        "blocker": overview.get("blocker") or "",
        "segments": [
            {k: seg.get(k) for k in (
                "campaign_id", "name", "description", "status", "performance",
                "prospects", "sent", "replies", "hot_leads", "reply_rate",
            )}
            for seg in overview.get("segments") or []
        ],
    }


def _result(kind: str, label: str, ok: bool = True, campaign_id=None) -> dict:
    return {"type": kind, "label": label, "ok": ok, "campaign_id": str(campaign_id) if campaign_id else None}


def _start_website(workspace, user, url: str, rules: dict) -> dict:
    """A new project: Atlas reads the site and proposes segments for your review."""
    from apps.outbound.models import AutostartJob
    from apps.outbound.services import autostart
    from apps.outbound.services.website import block_reason

    url = normalize_url((url or "").strip().rstrip(".,)")) if url else ""
    if not url:
        return _result("start_website", "Couldn't tell which website to run a campaign for", ok=False)
    reason = block_reason(url)
    if reason:
        return _result("start_website", reason, ok=False)
    if AutostartJob.objects.filter(workspace_id=workspace.id, status=AutostartJob.Status.RUNNING).exists():
        return _result("start_website", "A setup is already running; try again when it finishes", ok=False)
    autostart.start(workspace, user=user, website_url=url, review=True, audience=rules)
    label = f"Started a campaign for {autostart.site_host(url)}"
    if rules:
        from apps.outbound.services import audience

        label += f". {audience.rules_summary(rules)}"
    return _result("start_website", label)


def _add_segment(workspace, user, profile, text: str, *, mode: str = AutopilotCampaign.Mode.AUTOPILOT, rules: dict | None = None) -> dict:
    from apps.outbound.services import autostart
    from apps.outbound.services.campaign_builder import auto_create_campaign

    text = (text or "").strip()
    if not text:
        return _result("add_segment", "Couldn't tell which buyers to target", ok=False)
    summary = f"{profile.company_name}: {profile.offering}" if profile and profile.offering else ""
    try:
        draft = ai.icp_from_text(text, summary)
    except ai.AIError as exc:
        return _result("add_segment", f"Couldn't define the segment: {exc}", ok=False)
    icp = ICP.objects.create(
        workspace_id=workspace.id,
        name=draft.name[:255],
        description=draft.description,
        source=ICP.Source.USER,
        filters={k: v for k, v in draft.filters.model_dump().items() if v},
        persona=draft.persona.model_dump(),
        exclusions=draft.exclusions.model_dump(),
        fit_score=max(0, min(100, int(draft.fit_score or 0))) or None,
        created_by=user,
    )
    if rules:
        from apps.outbound.services import audience

        audience.apply(icp, rules)
    mailboxes = autostart.healthy_workspace_mailboxes(workspace.id)
    try:
        campaign = auto_create_campaign(
            workspace=workspace,
            icp=icp,
            mailbox_ids=[m.id for m in mailboxes],
            mode=mode,
            user=user,
            auto_created=True,
            allow_no_mailbox=True,
        )
    except credits.InsufficientCredits:
        return _result("add_segment", f"Saved segment {icp.name}, but there aren't enough credits to write its emails", ok=False)
    except Exception as exc:  # CampaignBuildError, AIError
        logger.warning("Agent command: campaign build failed for ICP %s: %s", icp.id, exc)
        return _result("add_segment", f"Saved segment {icp.name}, but couldn't write its emails", ok=False)

    job = autostart.latest_job(workspace.id)
    if job:
        job.campaigns.add(campaign)

    if not mailboxes:
        campaign.pause_reason = "Connect a mailbox to start sending."
        campaign.save(update_fields=["pause_reason", "updated_at"])
        return _result("add_segment", f"Added segment: {campaign.name} (starts once a mailbox is connected)", campaign_id=campaign.id)
    if credits.available_credits(workspace.id) < credits.cost_per_lead():
        campaign.pause_reason = "Add credits to find prospects."
        campaign.save(update_fields=["pause_reason", "updated_at"])
        return _result("add_segment", f"Added segment: {campaign.name} (starts once you add credits)", campaign_id=campaign.id)

    # A review-first segment drafts its first prospects, then waits for approval.
    autostart._activate(campaign)
    from apps.outbound.tasks import run_autopilot_campaign

    cid = str(campaign.id)
    transaction.on_commit(lambda: run_autopilot_campaign.delay(cid))
    return _result("add_segment", f"Added segment: {campaign.name}", campaign_id=campaign.id)


def _set_campaign_status(workspace_id, kind: str, campaign_id: str) -> dict:
    from apps.outbound.services import autopilot

    Status = AutopilotCampaign.Status
    campaign = AutopilotCampaign.objects.filter(workspace_id=workspace_id, pk=campaign_id).first() if campaign_id else None
    if campaign is None:
        return _result(kind, "Couldn't find that segment", ok=False)
    if kind == "pause_segment":
        if campaign.status != Status.ACTIVE:
            return _result(kind, f"{campaign.name} isn't running", ok=False, campaign_id=campaign.id)
        campaign.status = Status.PAUSED
        campaign.pause_reason = autopilot.PAUSE_BY_USER
        campaign.save(update_fields=["status", "pause_reason", "updated_at"])
        return _result(kind, f"Paused {campaign.name}", campaign_id=campaign.id)

    if campaign.status in (Status.COMPLETED, Status.STOPPED):
        return _result(kind, f"{campaign.name} has ended", ok=False, campaign_id=campaign.id)
    if campaign.status == Status.ACTIVE:
        return _result(kind, f"{campaign.name} is already running", campaign_id=campaign.id)
    if not autopilot.healthy_mailboxes(campaign):
        return _result(kind, f"Connect a mailbox to resume {campaign.name}", ok=False, campaign_id=campaign.id)
    if credits.available_credits(workspace_id) < credits.cost_per_lead():
        return _result(kind, f"Add credits to resume {campaign.name}", ok=False, campaign_id=campaign.id)
    campaign.status = Status.ACTIVE
    campaign.pause_reason = ""
    campaign.save(update_fields=["status", "pause_reason", "updated_at"])
    autopilot.ensure_sequence_active(campaign)
    from apps.outbound.tasks import run_autopilot_campaign

    cid = str(campaign.id)
    transaction.on_commit(lambda: run_autopilot_campaign.delay(cid))
    return _result(kind, f"Resumed {campaign.name}", campaign_id=campaign.id)


def _set_reply_mode(workspace_id, mode: str) -> dict:
    mode = (mode or "").strip().lower()
    if mode not in REPLY_MODE_LABEL:
        return _result("set_reply_mode", "Unknown reply mode", ok=False)
    profile, _ = CompanyProfile.objects.get_or_create(workspace_id=workspace_id)
    profile.reply_mode = mode
    profile.save(update_fields=["reply_mode", "updated_at"])
    return _result("set_reply_mode", f"Replies: {REPLY_MODE_LABEL[mode]}")


def _set_booking_url(workspace_id, url: str) -> dict:
    from django.core.exceptions import ValidationError
    from django.core.validators import URLValidator

    url = normalize_url((url or "").strip().rstrip(".,)")) if url else ""
    try:
        URLValidator(schemes=["http", "https"])(url)
    except ValidationError:
        return _result("set_booking_url", "That doesn't look like a valid link", ok=False)
    profile, _ = CompanyProfile.objects.get_or_create(workspace_id=workspace_id)
    profile.booking_url = url[:500]
    profile.save(update_fields=["booking_url", "updated_at"])
    return _result("set_booking_url", f"Booking link set to {url}")


def run(workspace, user, text: str) -> dict:
    text = (text or "").strip()
    if not text:
        raise CommandError("Tell the agent what to do.")
    text = text[:MAX_TEXT]
    profile = CompanyProfile.objects.filter(workspace_id=workspace.id).first()

    try:
        reservation = credits.reserve(workspace.id, ACTION_AGENT_COMMAND, reference="agent-command")
    except credits.InsufficientCredits as exc:
        raise CommandError("Not enough credits. Add credits to give the agent instructions.", 402) from exc
    try:
        plan = ai.interpret_command(_context(workspace.id, profile), text)
    except ai.AIError as exc:
        credits.release(reservation)
        raise CommandError(str(exc), 503) from exc
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=getattr(user, "id", None))

    results = []
    rules = {}
    if any(a.type in ("add_segment", "start_website") for a in plan.actions[:5]):
        from apps.outbound.services import audience

        site = next((a.url for a in plan.actions if a.type == "start_website" and a.url), "")
        rules = audience.from_prompt(text, workspace.id, current_site=site)
    for action in plan.actions[:5]:
        try:
            if action.type == "add_segment":
                results.append(_add_segment(workspace, user, profile, action.segment_text, rules=rules))
            elif action.type == "start_website":
                results.append(_start_website(workspace, user, action.url, rules))
            elif action.type in ("pause_segment", "resume_segment"):
                results.append(_set_campaign_status(workspace.id, action.type, action.campaign_id))
            elif action.type == "set_reply_mode":
                results.append(_set_reply_mode(workspace.id, action.reply_mode))
            elif action.type == "set_booking_url":
                results.append(_set_booking_url(workspace.id, action.url))
        except Exception:
            logger.exception("Agent command action %s failed", action.type)
            results.append(_result(action.type, "Something went wrong with this step", ok=False))
    for done in results:
        if done.get("ok"):
            agent_events.log(
                workspace.id,
                agent_events.ATLAS,
                "command",
                f"On your request: {done['label']}",
                campaign=done.get("campaign_id") or None,
            )
    return {"reply": plan.reply.strip(), "actions": results}
