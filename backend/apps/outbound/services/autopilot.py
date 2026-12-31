"""The autopilot engine: one tick of one campaign.

Each tick (Celery beat, every 15 minutes):
  1. Stop/pause checks: end date, budget, credits, mailboxes, bounce rate.
  2. Work out how many new prospects this tick may take (the capacity formula).
  3. Page through Apollo search (free), skip known/excluded people, unlock the
     rest (paid, reserved first), write a personalized opener (paid), and
     enroll them in the campaign's email sequence.
  4. Sync campaign-lead stages from sequence enrollments (replied, bounced...).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from decimal import Decimal

from django.conf import settings
from django.db.models import Count, Sum
from django.utils import timezone

from apps.email_campaigns.models import (
    EmailReply,
    EmailSendLog,
    EnrollmentStatus,
    SendLogStatus,
    SequenceEnrollment,
    SequenceStatus,
)
from apps.outbound.models import AutopilotCampaign, CampaignLead, CompanyProfile
from apps.outbound.services import agent_runs, ai, apollo_sourcing, audience, company_research, credits, event_prospects
from apps.outbound.services.campaign_builder import profile_payload, with_tone

logger = logging.getLogger(__name__)

Stage = CampaignLead.Stage
MAX_PAGES_PER_TICK = 4
SEARCH_PAGE_SIZE = 25
BOUNCE_PAUSE_RATE = 0.05
BOUNCE_MIN_SENDS = 20

PAUSE_OUT_OF_CREDITS = "Out of credits — top up to resume."
PAUSE_BUDGET = "Campaign budget reached."
PAUSE_NO_MAILBOX = "No healthy mailbox to send from."
PAUSE_BOUNCES = "Bounce rate too high — check your list and mailbox health."
PAUSE_APOLLO = "Prospect search is temporarily unavailable."
PAUSE_APOLLO_KEY = "Prospect search is not enabled for the platform Apollo API key."
PAUSE_APOLLO_BILLING = "Apollo has paused prospecting until a payment issue on the Apollo account is resolved."
WAITING_MAILBOX = "Connect a mailbox to start sending."
PAUSE_BY_USER = "Paused by user."
PAUSE_BY_TEAM = "Paused by you: whole team paused"
# Pauses the user made. Nothing automatic (autostart, a top-up, a new mailbox)
# may undo them; only the user's resume does.
USER_PAUSE_REASONS = (PAUSE_BY_USER, PAUSE_BY_TEAM)

# Without a mailbox, a campaign drafts at most this many prospects per segment
# so the user can see who will be emailed and what they will get, then waits.
DRAFT_ONLY_CAP = 20
# A segment never takes more than this many prospects in total, mailbox or not.
MAX_PROSPECTS_PER_SEGMENT = 20
PROSPECT_LIMIT_REACHED = f"Reached the {MAX_PROSPECTS_PER_SEGMENT}-prospect limit for this segment."
# People who never became prospects don't count toward the limit.
NOT_COUNTED_STAGES = ("skipped", "excluded", "failed", "locked")


@dataclass
class TickResult:
    processed: int = 0
    enrolled: int = 0
    skipped: int = 0
    stopped: str = ""


# ------------------------------------------------------------------ helpers


def _today_start():
    now = timezone.now()
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def healthy_mailboxes(campaign: AutopilotCampaign):
    return [m for m in campaign.mailboxes.all() if m.can_send]


def step_count(campaign: AutopilotCampaign) -> int:
    seq = campaign.email_sequence
    if not seq:
        return 1
    return max(1, seq.steps.filter(is_enabled=True).count())


def mailbox_share(campaign: AutopilotCampaign, mailbox) -> Decimal:
    """This campaign's share of one mailbox's daily sends.

    A mailbox used by several active campaigns is split between them in
    proportion to capacity_weight (set by the optimizer), so together they
    never plan more sends than the mailbox allows.
    """
    weight = Decimal(campaign.capacity_weight or 0)
    if weight <= 0:
        return Decimal("0")
    others = (
        AutopilotCampaign.objects.filter(
            mailboxes=mailbox, status=AutopilotCampaign.Status.ACTIVE
        )
        .exclude(pk=campaign.pk)
        .aggregate(total=Sum("capacity_weight"))["total"]
    )
    total = weight + Decimal(others or 0)
    return Decimal(mailbox.effective_daily_limit) * weight / total


def daily_new_lead_capacity(campaign: AutopilotCampaign) -> int:
    """New prospects per day the mailboxes can carry, leaving room for follow-ups."""
    total_limit = sum(mailbox_share(campaign, m) for m in healthy_mailboxes(campaign))
    return int(total_limit) // step_count(campaign)


def credits_spent_since(campaign: AutopilotCampaign, since) -> Decimal:
    spent = campaign.credit_reservations.filter(
        status="confirmed", settled_at__gte=since
    ).aggregate(total=Sum("amount"))["total"]
    return Decimal(spent or 0)


def prospects_left(campaign: AutopilotCampaign) -> int:
    """How many more prospects this segment may take before its hard limit."""
    taken = campaign.campaign_leads.exclude(stage__in=NOT_COUNTED_STAGES).count()
    return max(0, MAX_PROSPECTS_PER_SEGMENT - taken)


def remaining_quota(campaign: AutopilotCampaign, *, ignore_capacity: bool = False) -> tuple[int, str]:
    """How many new prospects this tick may take, and why it is zero if so."""
    cpl = credits.cost_per_lead() or Decimal("1")
    today = _today_start()
    enrolled_today = campaign.campaign_leads.filter(created_at__gte=today).exclude(
        stage=Stage.SKIPPED
    ).count()

    limits = [int(getattr(settings, "OUTBOUND_MAX_LEADS_PER_TICK", 25))]
    reason = ""

    left = prospects_left(campaign)
    limits.append(left)
    if left <= 0:
        reason = PROSPECT_LIMIT_REACHED

    if not ignore_capacity:
        capacity = daily_new_lead_capacity(campaign) - enrolled_today
        limits.append(capacity)
        if capacity <= 0:
            reason = "Daily sending capacity used."

    if campaign.max_leads_per_day:
        left = campaign.max_leads_per_day - enrolled_today
        limits.append(left)
        if left <= 0:
            reason = "Daily lead limit reached."

    if campaign.max_daily_credits is not None:
        left = int((campaign.max_daily_credits - credits_spent_since(campaign, today)) // cpl)
        limits.append(left)
        if left <= 0:
            reason = "Daily credit budget used."

    if campaign.max_total_credits is not None:
        left = int((campaign.max_total_credits - campaign.credits_spent) // cpl)
        limits.append(left)
        if left <= 0:
            reason = PAUSE_BUDGET

    available = credits.available_credits(campaign.workspace_id)
    if available != Decimal("Infinity"):
        left = int(available // cpl)
        limits.append(left)
        if left <= 0:
            reason = PAUSE_OUT_OF_CREDITS

    return max(0, min(limits)), reason


def bounce_rate(campaign: AutopilotCampaign) -> tuple[float, int]:
    seq = campaign.email_sequence
    if not seq:
        return 0.0, 0
    sent = EmailSendLog.objects.filter(
        sequence_enrollment__sequence=seq, status=SendLogStatus.SENT
    ).count()
    if not sent:
        return 0.0, 0
    bounced = SequenceEnrollment.objects.filter(
        sequence=seq, status=EnrollmentStatus.BOUNCED
    ).count()
    return bounced / sent, sent


def pause(campaign: AutopilotCampaign, reason: str) -> None:
    campaign.status = AutopilotCampaign.Status.PAUSED
    campaign.pause_reason = reason[:255]
    campaign.save(update_fields=["status", "pause_reason", "updated_at"])
    if campaign.email_sequence_id and campaign.email_sequence.status == SequenceStatus.ACTIVE:
        # Already-enrolled prospects keep receiving their sequence unless the
        # problem is deliverability, where every send should stop.
        if reason in (PAUSE_BOUNCES, PAUSE_NO_MAILBOX):
            campaign.email_sequence.status = SequenceStatus.PAUSED
            campaign.email_sequence.save(update_fields=["status", "updated_at"])
    _notify(campaign, "autopilot.paused", reason)


def user_paused(campaign: AutopilotCampaign) -> bool:
    return campaign.status == AutopilotCampaign.Status.PAUSED and campaign.pause_reason in USER_PAUSE_REASONS


def refresh_status(campaign: AutopilotCampaign) -> None:
    """Load the status saved now: the user may have paused since we read it."""
    row = AutopilotCampaign.objects.filter(pk=campaign.pk).values("status", "pause_reason").first()
    if row:
        campaign.status, campaign.pause_reason = row["status"], row["pause_reason"]


def _halted(campaign: AutopilotCampaign, result: TickResult) -> bool:
    """True when the campaign was paused, stopped or completed during this
    tick. Checked before each paid step so a pause stops the spending."""
    started = getattr(campaign, "_tick_status", AutopilotCampaign.Status.ACTIVE)
    refresh_status(campaign)
    Status = AutopilotCampaign.Status
    if user_paused(campaign) or campaign.status in (Status.STOPPED, Status.COMPLETED) or (
        campaign.status == Status.PAUSED and started != Status.PAUSED
    ):
        result.stopped = "paused"
        return True
    return False


AI_BUDGET_STOP = "ai_budget"


def _ai_budget_spent(campaign: AutopilotCampaign, result: TickResult) -> bool:
    """True when today's AI spending limit is used up. Checked before each
    person so Apollo isn't paid to unlock people whose emails can't be
    written today; they wait for tomorrow instead of getting template emails.
    Manual segments write no AI emails, so they keep going."""
    if is_manual(campaign):
        return False
    try:
        ai.check_budget()
    except ai.AIBudgetExceeded:
        result.stopped = AI_BUDGET_STOP
        return True
    return False


def complete(campaign: AutopilotCampaign, reason: str) -> None:
    campaign.status = AutopilotCampaign.Status.COMPLETED
    campaign.pause_reason = reason[:255]
    campaign.save(update_fields=["status", "pause_reason", "updated_at"])
    _notify(campaign, "autopilot.completed", reason)


def _notify(campaign: AutopilotCampaign, event_type: str, reason: str) -> None:
    logger.info("Autopilot %s %s: %s", campaign.id, event_type, reason)
    try:
        from apps.notifications.emitters import emit_notification_event

        emit_notification_event(
            workspace_id=campaign.workspace_id,
            event_type=event_type,
            payload={
                "campaign_id": str(campaign.id),
                "display_name": campaign.name,
                "reason": reason,
                "target_url": f"/w/{campaign.workspace_id}/autopilot/{campaign.id}",
            },
            idempotency_key=f"{event_type}:{campaign.id}:{reason}:{timezone.now().date()}",
        )
    except Exception:
        logger.exception("Failed to emit autopilot notification")


def ensure_sequence_active(campaign: AutopilotCampaign) -> None:
    seq = campaign.email_sequence
    if seq and seq.status != SequenceStatus.ACTIVE:
        seq.status = SequenceStatus.ACTIVE
        seq.save(update_fields=["status", "updated_at"])


def review_gate_closed(campaign: AutopilotCampaign) -> bool:
    """review_first campaigns hold drafted leads until the user approves."""
    return campaign.mode == AutopilotCampaign.Mode.REVIEW_FIRST and not campaign.review_approved


def is_manual(campaign: AutopilotCampaign) -> bool:
    """Manual: Scout finds people; you write and send each person's emails."""
    return campaign.mode == AutopilotCampaign.Mode.MANUAL


def holds_for_you(campaign: AutopilotCampaign) -> bool:
    """Found people wait (not enrolled) until you approve or send them."""
    return review_gate_closed(campaign) or is_manual(campaign)


def _add_spend(campaign: AutopilotCampaign, cl: CampaignLead, amount: Decimal) -> None:
    if not amount:
        return
    AutopilotCampaign.objects.filter(pk=campaign.pk).update(
        credits_spent=campaign.credits_spent + amount
    )
    campaign.credits_spent += amount
    cl.credits_spent += amount


# ------------------------------------------------------------- per prospect


def enroll(campaign: AutopilotCampaign, cl: CampaignLead, *, queue_index: int = 0) -> bool:
    from apps.email_campaigns.services.enrollment import enroll_lead_in_sequence

    ensure_sequence_active(campaign)
    enrollment = enroll_lead_in_sequence(
        campaign.email_sequence, cl.lead, force=True, queue_index=queue_index
    )
    if not enrollment:
        _skip_unreachable(campaign, cl)
        return False
    cl.stage = Stage.ENROLLED
    cl.enrolled_at = timezone.now()
    fields = ["stage", "enrolled_at", "updated_at"]
    if campaign.linkedin_sequence_id:
        from apps.outbound.services import channels

        note = channels.enroll_linkedin(campaign, cl.lead)
        cl.preview = {**(cl.preview or {}), "linkedin": note or "started"}
        fields.append("preview")
    cl.save(update_fields=fields)
    return True


def _skip_unreachable(campaign: AutopilotCampaign, cl: CampaignLead) -> None:
    """Enrollment refused this prospect: record why."""
    from apps.email_campaigns.services.unsubscribe import suppression_reason
    from apps.outbound.services.exclusions import EXCLUDED_NOTE

    reason = suppression_reason(campaign.workspace_id, cl.lead.email if cl.lead else "")
    if reason == "excluded":
        cl.stage, cl.error = Stage.EXCLUDED, EXCLUDED_NOTE
    elif reason == "unsubscribed":
        cl.stage, cl.error = Stage.SKIPPED, "Unsubscribed earlier, so we won't email them."
    else:
        cl.stage, cl.error = Stage.SKIPPED, "Could not enroll (missing email)."
    cl.save(update_fields=["stage", "error", "updated_at"])


def process_person(campaign: AutopilotCampaign, person: dict, profile: dict) -> CampaignLead | None:
    """Unlock, verify, personalize one search result. Raises InsufficientCredits."""
    apollo_id = str(person.get("id") or "")
    if not apollo_id:
        return None
    cl, created = CampaignLead.objects.get_or_create(
        campaign=campaign,
        apollo_person_id=apollo_id,
        defaults={"preview": {
            "first_name": person.get("first_name") or "",
            "title": person.get("title") or "",
            "company": (person.get("organization") or {}).get("name") or "",
        }},
    )
    if not created:
        return None

    if apollo_sourcing.is_excluded(campaign.icp, person):
        cl.stage, cl.error = Stage.SKIPPED, "Excluded by ICP."
        cl.save(update_fields=["stage", "error", "updated_at"])
        return cl
    left_out = audience.blocked_person(campaign, person)
    if left_out:
        # Checked before the paid unlock: excluded countries, projects and lists.
        cl.stage, cl.error = Stage.SKIPPED, left_out
        cl.save(update_fields=["stage", "error", "updated_at"])
        return cl
    if _on_do_not_contact(campaign, person):
        # Checked before the paid unlock, so it costs nothing.
        from apps.outbound.services.exclusions import EXCLUDED_NOTE

        cl.stage, cl.error = Stage.EXCLUDED, EXCLUDED_NOTE
        cl.save(update_fields=["stage", "error", "updated_at"])
        return cl
    if apollo_sourcing.has_no_email(person):
        # Checked before the paid unlock, so it costs nothing.
        cl.stage, cl.error = Stage.SKIPPED, "No verified email."
        cl.save(update_fields=["stage", "error", "updated_at"])
        return cl
    if apollo_sourcing.already_known(campaign.workspace_id, apollo_id):
        cl.stage, cl.error = Stage.SKIPPED, "Already a prospect in this workspace."
        cl.save(update_fields=["stage", "error", "updated_at"])
        return cl
    org = person.get("organization") or {}
    domain = org.get("primary_domain") or org.get("website_url") or ""
    if domain and not _passes_site_checks(campaign, cl, domain):
        # Checked before the paid unlock, so a miss costs no Apollo credit.
        return cl
    return unlock_and_draft(campaign, cl, profile, new=True)


def _on_do_not_contact(campaign: AutopilotCampaign, person: dict) -> bool:
    """The search row's company domain (or email, when Apollo shows it) is on
    the workspace's do-not-contact list."""
    from apps.email_campaigns.services.unsubscribe import is_excluded, is_unsubscribed
    from apps.outbound.services.exclusions import normalize_domain

    org = person.get("organization") or {}
    domain = normalize_domain(org.get("primary_domain") or org.get("website_url") or "")
    email = (person.get("email") or "").strip()
    if email and is_unsubscribed(campaign.workspace_id, email):
        return True
    return is_excluded(campaign.workspace_id, email, domain=domain)


def _passes_site_checks(campaign: AutopilotCampaign, cl: CampaignLead, domain: str) -> bool:
    """Website checks from a free-text search ("has a free trial button").

    Records the outcome on the prospect's preview; skips the prospect unless
    every check is a clear yes. True when the segment has no checks.
    """
    from apps.outbound.services import prospect_search

    checks = prospect_search.site_checks_of(campaign.icp)
    if not checks:
        return True
    result, _ = prospect_search.check_domain(domain, checks)
    cl.preview = {**(cl.preview or {}), "site_check": result.get("status")}
    if result.get("status") == prospect_search.MATCH:
        cl.save(update_fields=["preview", "updated_at"])
        return True
    cl.stage, cl.error = Stage.SKIPPED, prospect_search.failed_reason(result)
    cl.save(update_fields=["preview", "stage", "error", "updated_at"])
    return False


def _sequence_brief(campaign: AutopilotCampaign) -> list:
    """The segment's emails as plain text, in order: Quill's brief per prospect."""
    import re
    from html import unescape

    if not campaign.email_sequence_id:
        return []
    brief = []
    for step in campaign.email_sequence.steps.order_by("step_order"):
        text = re.sub(r"</p>\s*<p[^>]*>", "\n\n", step.body_html or "")
        text = unescape(re.sub(r"<[^>]+>", "", text.replace("<br>", "\n")))
        text = text.replace("{personalized_line}", "").strip()
        brief.append({"step": step.step_order, "subject": step.subject, "body": text})
    return brief


def _months_since(date_str: str | None) -> int | None:
    from datetime import date

    try:
        start = date.fromisoformat((date_str or "")[:10])
    except ValueError:
        return None
    today = timezone.now().date()
    months = (today.year - start.year) * 12 + today.month - start.month
    return months if months >= 0 else None


def _roles(full: dict) -> tuple[dict | None, dict | None]:
    """(current role at this company, the role before it) from Apollo's history."""
    org_id = full.get("organization_id") or (full.get("organization") or {}).get("id")
    history = [h for h in (full.get("employment_history") or []) if isinstance(h, dict)]
    current = next(
        (h for h in history if h.get("current") and org_id and h.get("organization_id") == org_id),
        None,
    ) or next((h for h in history if h.get("current")), None)
    earlier = [
        h for h in history
        if h is not current and not h.get("current") and h.get("organization_name")
        and h.get("organization_name") != (current or {}).get("organization_name")
    ]
    earlier.sort(key=lambda h: h.get("end_date") or h.get("start_date") or "", reverse=True)
    return current, (earlier[0] if earlier else None)


def prospect_facts(full: dict) -> dict:
    """What Quill knows about a person (an unlocked Apollo record). Empty
    values are left out so the prompt only carries real facts."""
    org = full.get("organization") or {}
    current, previous = _roles(full)
    months = _months_since((current or {}).get("start_date"))
    growth = org.get("organization_headcount_twelve_month_growth")
    facts = {
        "name": full.get("name") or " ".join(x for x in (full.get("first_name"), full.get("last_name")) if x),
        "title": full.get("title"),
        "seniority": full.get("seniority"),
        "departments": [d.replace("_", " ") for d in (full.get("departments") or [])][:3],
        "headline": full.get("headline"),
        "months_in_current_role": months,
        "previous_role": (
            f"{previous.get('title') or 'worked'} at {previous.get('organization_name')}"[:160] if previous else None
        ),
        "location": ", ".join(p for p in (full.get("city"), full.get("state"), full.get("country")) if p),
        "country": full.get("country"),
        "company": org.get("name"),
        "company_industry": org.get("industry"),
        "company_size": org.get("estimated_num_employees"),
        "company_founded": org.get("founded_year"),
        "company_headcount_growth_12m": f"{round(growth * 100)}%" if isinstance(growth, (int, float)) else None,
        "company_hq": ", ".join(p for p in (org.get("city"), org.get("country")) if p),
        "company_description": (org.get("short_description") or "")[:800],
        "company_keywords": (org.get("keywords") or [])[:15],
        "company_tech": (org.get("technology_names") or [])[:10],
    }
    return {k: v for k, v in facts.items() if v not in (None, "", [], {})}


def with_research(
    prospect: dict, account, profile: dict, *, org: dict | None = None, campaign=None, lead=None
) -> dict:
    """prospect facts plus what Quill's research agent found (company and person).

    Person facts are kept on the lead so the Emails tab can show what was used.
    """
    from apps.outbound.services import quill_agent

    workspace_id = (
        getattr(campaign, "workspace_id", None) or getattr(lead, "workspace_id", None)
        or getattr(account, "workspace_id", None)
    )
    notes = quill_agent.research(
        workspace_id=workspace_id, account=account, prospect=prospect, profile=profile,
        campaign=campaign, org=org,
    )
    if lead is not None:
        payload = dict(lead.raw_payload or {})
        outbound_data = dict(payload.get("outbound") or {})
        outbound_data["person_research"] = notes.get("person_notes") or []
        payload["outbound"] = outbound_data
        lead.raw_payload = payload
        lead.save(update_fields=["raw_payload", "updated_at"])
    return {**prospect, **quill_agent.for_prompt(notes)}


def _write_emails(
    campaign: AutopilotCampaign, profile: dict, prospect: dict, sent: list[dict] | None = None
) -> tuple[str, dict]:
    """(opener, per-step emails for this prospect). Falls back to the opener
    alone when there's no sequence to follow. `sent`: emails already received
    (in order); only the later steps are written."""
    from apps.outbound.services.campaign_builder import text_to_html

    brief = _sequence_brief(campaign)
    if not brief:
        return ai.write_opener(profile=profile, prospect=prospect), {}
    sent = list(sent or [])
    draft = ai.write_prospect_emails(profile=profile, prospect=prospect, brief=brief, sent=sent)
    steps = {
        str(b["step"]): {"subject": e.subject.strip()[:500], "body_html": text_to_html(e.body)}
        for b, e in zip(brief[len(sent):], draft.emails)
    }
    return draft.opener.strip(), {"sequence_id": str(campaign.email_sequence_id), "steps": steps}


def is_event_lead(cl: CampaignLead) -> bool:
    return cl.apollo_person_id.startswith("li:")


def _event_lead_fields(campaign: AutopilotCampaign, cl: CampaignLead) -> dict:
    """upsert_lead extras for people found at an event: source, event tag, where found.
    A LinkedIn profile from an uploaded list gets the list's tag."""
    if not campaign.event_job_id:
        preview = cl.preview or {}
        if is_event_lead(cl) and preview.get("list_tag"):
            from apps.outbound.services.prospect_lists import list_tag

            return {"source": "csv", "tags": [list_tag(campaign.workspace_id, preview["list_tag"])],
                    "linkedin_url": preview.get("linkedin_url") or ""}
        return {}
    from apps.outbound.services.event_prospects import event_tag

    job = campaign.event_job
    preview = cl.preview or {}
    return {
        "source": "event_linkedin",
        "tags": [event_tag(job)],
        "raw_extra": {"event_linkedin": {
            "event_prospect_job_id": str(job.id),
            "event_name": job.event_name,
            "hashtag": preview.get("hashtag") or "",
            "post_url": preview.get("post_url") or "",
        }},
        "linkedin_url": preview.get("linkedin_url") or "",
    }


def unlock_and_draft(campaign: AutopilotCampaign, cl: CampaignLead, profile: dict, *, new: bool = False) -> CampaignLead:
    """Unlock a found person (paid), verify the email and write the opener.

    When Apollo blocks the unlock (billing hold), the person stays LOCKED and
    is retried on a later run. Raises InsufficientCredits / ApolloUnavailable.
    """
    apollo_id = cl.apollo_person_id

    # Unlock (paid).
    try:
        reservation = credits.reserve(
            campaign.workspace_id, credits.ACTION_PROSPECT_UNLOCK, campaign=campaign, reference=apollo_id
        )
    except credits.InsufficientCredits:
        if new:
            cl.delete()  # not processed; may be picked up after a top-up
        raise
    try:
        if is_event_lead(cl):
            # Event people are known by LinkedIn profile, not by an Apollo id.
            full = event_prospects.apollo_match(campaign.workspace_id, cl.preview or {})
        else:
            full = apollo_sourcing.unlock_person(apollo_id, workspace_id=campaign.workspace_id)
    except apollo_sourcing.ApolloUnavailable as exc:
        credits.release(reservation)
        if exc.billing:
            cl.stage, cl.error = Stage.LOCKED, PAUSE_APOLLO_BILLING
            cl.save(update_fields=["stage", "error", "updated_at"])
        elif new:
            cl.delete()
        raise
    except Exception:
        credits.release(reservation)
        if new:
            cl.delete()
        raise
    if not full:
        credits.release(reservation)
        cl.stage, cl.error = Stage.FAILED, "Apollo returned no record."
        cl.save(update_fields=["stage", "error", "updated_at"])
        return cl
    _add_spend(campaign, cl, credits.confirm(reservation))

    if apollo_sourcing.email_status(full) != "valid":
        cl.stage, cl.error = Stage.SKIPPED, "No verified email."
        cl.save(update_fields=["stage", "error", "credits_spent", "updated_at"])
        return cl

    # Now the email is known: never write for someone we may not email.
    from apps.email_campaigns.services.unsubscribe import suppression_reason
    from apps.outbound.services.exclusions import EXCLUDED_NOTE, normalize_domain

    org_domain = normalize_domain((full.get("organization") or {}).get("primary_domain") or "")
    reason = suppression_reason(campaign.workspace_id, full.get("email") or "")
    if not reason and org_domain:
        from apps.email_campaigns.services.unsubscribe import is_excluded

        reason = "excluded" if is_excluded(campaign.workspace_id, domain=org_domain) else ""
    if reason:
        cl.stage = Stage.EXCLUDED if reason == "excluded" else Stage.SKIPPED
        cl.error = EXCLUDED_NOTE if reason == "excluded" else "Unsubscribed earlier, so we won't email them."
        cl.save(update_fields=["stage", "error", "credits_spent", "updated_at"])
        return cl

    if not is_event_lead(cl) and campaign.icp_id and not (cl.preview or {}).get("site_check") and (
        (campaign.icp.filters or {}).get("site_checks")
    ):
        # The search result had no website, so the checks run on the full record.
        org = full.get("organization") or {}
        domain = org.get("primary_domain") or org.get("website_url") or ""
        cl.save(update_fields=["credits_spent", "updated_at"])
        if not _passes_site_checks(campaign, cl, domain):
            return cl

    account = apollo_sourcing.upsert_account(campaign.workspace_id, full.get("organization") or {})
    lead = apollo_sourcing.upsert_lead(
        campaign.workspace_id, full, account=account, user=campaign.created_by, **_event_lead_fields(campaign, cl)
    )
    cl.lead = lead
    left_out = audience.blocked_lead(campaign, lead)
    if left_out:
        # The full record shows what the search row did not (e.g. the company's country).
        cl.stage, cl.error = Stage.SKIPPED, left_out
        cl.save(update_fields=["lead", "stage", "error", "credits_spent", "updated_at"])
        return cl
    cl.stage = Stage.VERIFIED
    cl.error = ""
    cl.save(update_fields=["lead", "stage", "error", "credits_spent", "updated_at"])
    return draft_for_lead(campaign, cl, lead, profile, prospect_facts(full))


def lead_facts(lead) -> dict:
    """What Quill knows about a person already in the workspace (no Apollo record)."""
    return {
        "name": lead.display_name or " ".join(x for x in (lead.first_name, lead.last_name) if x),
        "title": lead.job_title,
        "company": lead.company,
        "company_industry": lead.industry,
        "company_size": lead.employee_count,
        "location": ", ".join(p for p in (lead.city, lead.country) if p),
    }


def draft_for_lead(campaign: AutopilotCampaign, cl: CampaignLead, lead, profile: dict, prospect: dict) -> CampaignLead:
    """Quill writes the whole sequence for this person (paid). A failure here
    still sends the segment's shared emails, just without the personal touch."""
    if (cl.preview or {}).get("post_url"):
        # Event people: the opener can mention what they posted about the event.
        prospect = {**prospect, "posted_about_event": True, "event_hashtag": cl.preview.get("hashtag") or ""}
    opener = ""
    written: dict = {}
    res = None
    if not is_manual(campaign):
        ai.check_budget()  # used up: the person stays VERIFIED and is written tomorrow
    try:
        if not is_manual(campaign):  # manual: you write the emails, nothing is charged
            res = credits.reserve(
                campaign.workspace_id, credits.ACTION_AI_PERSONALIZE, campaign=campaign, reference=str(lead.id)
            )
    except credits.InsufficientCredits:
        res = None
    if res:
        who = prospect.get("name") or "a prospect"
        company = prospect.get("company")
        at = f" at {company}" if company else ""
        quill = agent_runs.start(
            campaign.workspace_id, "quill", "Writing emails",
            detail=(f"Reading {company}'s website, then writing emails for {who}" if company
                    else f"Writing emails for {who}"),
            total=1, campaign=campaign,
        )
        try:
            prospect = with_research(prospect, getattr(lead, "account", None), profile, campaign=campaign, lead=lead)
            opener, written = _write_emails(campaign, profile, prospect)
            _add_spend(campaign, cl, credits.confirm(res))
            used_site = " from their website" if prospect.get("company_research") else ""
            agent_runs.close(
                quill,
                result=(f"Wrote {who}'s emails{used_site}" if written else f"Wrote an opener for {who}{at}"),
            )
        except ai.AIBudgetExceeded:
            credits.release(res)
            agent_runs.close(quill, status="failed", result="Waiting: today's AI spending limit is reached")
            raise
        except Exception:
            credits.release(res)
            agent_runs.close(quill, status="failed", result="Couldn't write the emails; sending the segment's emails")
            logger.exception("Email writing failed for lead %s", lead.id)
    payload = dict(lead.raw_payload or {})
    outbound_data = {**(payload.get("outbound") or {}), "opener": opener, "campaign_id": str(campaign.id)}
    if written:
        outbound_data["emails"] = written
    else:
        outbound_data.pop("emails", None)
    payload["outbound"] = outbound_data
    lead.raw_payload = payload
    lead.save(update_fields=["raw_payload", "updated_at"])
    cl.personalization = {"opener": opener, **({"emails": written} if written else {})}
    cl.stage = Stage.DRAFTED
    cl.save(update_fields=["personalization", "stage", "credits_spent", "updated_at"])
    return cl


# ------------------------------------------------------------------- ticks


def sync_stages(campaign: AutopilotCampaign) -> None:
    """Mirror sequence outcomes onto campaign leads."""
    seq = campaign.email_sequence
    if not seq:
        return
    status_to_stage = {
        EnrollmentStatus.REPLIED: Stage.REPLIED,
        EnrollmentStatus.BOUNCED: Stage.BOUNCED,
        EnrollmentStatus.COMPLETED: Stage.FINISHED,
        EnrollmentStatus.UNSUBSCRIBED: Stage.UNSUBSCRIBED,
    }
    for status, stage in status_to_stage.items():
        lead_ids = SequenceEnrollment.objects.filter(sequence=seq, status=status).values("lead_id")
        from_stages = [Stage.ENROLLED, Stage.FINISHED] if stage == Stage.UNSUBSCRIBED else [Stage.ENROLLED]
        campaign.campaign_leads.filter(stage__in=from_stages, lead_id__in=lead_ids).update(
            stage=stage, updated_at=timezone.now()
        )
    if campaign.linkedin_sequence_id:
        from apps.outbound.services import channels

        # A reply on either channel ends the other one for that prospect.
        channels.stop_other_channel(campaign)


def approve_review(campaign: AutopilotCampaign) -> int:
    """User approved the first batch: enroll drafted leads and open the gate."""
    campaign.review_approved = True
    campaign.save(update_fields=["review_approved", "updated_at"])
    count = 0
    for idx, cl in enumerate(campaign.campaign_leads.filter(stage=Stage.DRAFTED).select_related("lead")):
        if cl.lead and enroll(campaign, cl, queue_index=idx):
            count += 1
    return count


def sample_cap(campaign: AutopilotCampaign) -> int:
    """People to find and draft before a mailbox is connected."""
    return min(campaign.sample_size or DRAFT_ONLY_CAP, DRAFT_ONLY_CAP)


def filling_sample(campaign: AutopilotCampaign) -> bool:
    """An autostart segment with no mailbox yet that still has people to find."""
    if campaign.status != AutopilotCampaign.Status.DRAFT or not campaign.auto_created:
        return False
    if not is_draft_only(campaign) or campaign.icp.is_exhausted or not prospects_left(campaign):
        return False
    return campaign.campaign_leads.filter(stage=Stage.DRAFTED).count() < sample_cap(campaign)


def is_draft_only(campaign: AutopilotCampaign) -> bool:
    """No mailbox attached at all: source and draft samples, never enroll."""
    return not campaign.mailboxes.exists()


def run_campaign(campaign: AutopilotCampaign, *, force: bool = False) -> TickResult:
    """One tick. force=True runs a campaign that is not ACTIVE yet (autostart's
    first pass over a freshly built campaign)."""
    result = TickResult()
    refresh_status(campaign)
    if user_paused(campaign):
        result.stopped = "paused"
        return result
    if campaign.status != AutopilotCampaign.Status.ACTIVE and not force:
        result.stopped = "not active"
        return result
    if campaign.status in (AutopilotCampaign.Status.STOPPED, AutopilotCampaign.Status.COMPLETED):
        result.stopped = "ended"
        return result

    campaign._tick_status = campaign.status
    sync_stages(campaign)
    now = timezone.now()
    campaign.last_run_at = now
    campaign.save(update_fields=["last_run_at", "updated_at"])

    if campaign.end_date and now.date() > campaign.end_date:
        complete(campaign, "End date reached.")
        result.stopped = "end_date"
        return result

    # A forced run of a campaign that is not live yet only drafts samples.
    draft_only = is_draft_only(campaign) or campaign.status != AutopilotCampaign.Status.ACTIVE
    if not draft_only and not healthy_mailboxes(campaign):
        pause(campaign, PAUSE_NO_MAILBOX)
        result.stopped = "no_mailbox"
        return result
    rate, sent = bounce_rate(campaign)
    if sent >= BOUNCE_MIN_SENDS and rate > BOUNCE_PAUSE_RATE:
        pause(campaign, PAUSE_BOUNCES)
        result.stopped = "bounces"
        return result

    # Drafted leads wait (not enrolled) under review_first or without a mailbox.
    hold = draft_only or holds_for_you(campaign)
    hold_cap = sample_cap(campaign) if draft_only else campaign.review_batch_size
    if draft_only and holds_for_you(campaign):
        hold_cap = min(hold_cap, campaign.review_batch_size)
    if hold:
        drafted = campaign.campaign_leads.filter(stage=Stage.DRAFTED).count()
        if drafted >= hold_cap:
            result.stopped = "waiting_for_mailbox" if draft_only else "awaiting_review"
            return result

    quota, reason = remaining_quota(campaign, ignore_capacity=draft_only)
    if hold:
        quota = min(quota, hold_cap - campaign.campaign_leads.filter(stage=Stage.DRAFTED).count())
    if quota <= 0:
        if reason in (PAUSE_OUT_OF_CREDITS, PAUSE_BUDGET) and campaign.status == AutopilotCampaign.Status.ACTIVE:
            pause(campaign, reason)
        result.stopped = reason or "no quota"
        return result

    profile = with_tone(campaign_profile(campaign), campaign.tone)
    icp = campaign.icp
    with agent_runs.track(
        campaign.workspace_id, "scout", "Finding prospects",
        detail=f'for "{campaign.name}"', total=quota, campaign=campaign,
    ) as scout:
        if campaign.event_job_id:
            _source_event(campaign, profile, quota, hold, result, scout)
        else:
            # Included people (other projects, uploaded lists) first, then the search.
            audience.queue_includes(campaign)
            _source_included(campaign, profile, quota, hold, result, scout)
            if result.processed < quota and not result.stopped:
                _source(campaign, icp, profile, quota, hold, result, scout)
        scout.finish(
            f"Found {result.processed} prospect{'s' if result.processed != 1 else ''}"
            + (f", skipped {result.skipped}" if result.skipped else "")
        )
    if result.stopped in ("out_of_credits", "paused", AI_BUDGET_STOP):
        return result

    if icp.is_exhausted:
        handle_exhausted(campaign)
    return result


def _source(campaign, icp, profile, quota, hold, result: TickResult, scout) -> None:
    """Search Apollo page by page and process each person (Scout's pass).

    People left LOCKED by an earlier Apollo billing hold are retried first.
    """
    if not _retry_verified(campaign, profile, quota, hold, result, scout):
        return
    if not _retry_locked(campaign, profile, quota, hold, result, scout):
        return
    pages = 0
    while result.processed < quota and pages < MAX_PAGES_PER_TICK and not icp.is_exhausted:
        pages += 1
        if _halted(campaign, result):
            return
        try:
            people = apollo_sourcing.fetch_next_page(icp, per_page=SEARCH_PAGE_SIZE)
        except apollo_sourcing.ApolloUnavailable as exc:
            if exc.billing:
                logger.warning("Apollo billing hold; prospecting paused for campaign %s", campaign.id)
                result.stopped = PAUSE_APOLLO_BILLING
            elif exc.forbidden:
                logger.error("Apollo key not authorized for people search (status %s)", exc.status)
                result.stopped = PAUSE_APOLLO_KEY
            else:
                logger.warning("Apollo unavailable for campaign %s", campaign.id)
                result.stopped = PAUSE_APOLLO
            break
        for person in people:
            if result.processed >= quota:
                break
            if _halted(campaign, result) or _ai_budget_spent(campaign, result):
                return
            org = (person.get("organization") or {}).get("name") or ""
            scout.step(
                f"Checking {person.get('first_name') or 'a prospect'}" + (f" at {org}" if org else ""),
                done=result.processed,
            )
            try:
                cl = process_person(campaign, person, profile)
            except credits.InsufficientCredits:
                if campaign.status == AutopilotCampaign.Status.ACTIVE:
                    pause(campaign, PAUSE_OUT_OF_CREDITS)
                result.stopped = "out_of_credits"
                return
            except ai.AIBudgetExceeded:
                result.stopped = AI_BUDGET_STOP
                return
            except apollo_sourcing.ApolloUnavailable as exc:
                result.stopped = PAUSE_APOLLO_BILLING if exc.billing else PAUSE_APOLLO
                break
            if cl is None:
                continue
            _after_unlock(campaign, cl, hold, result)
        if result.stopped:
            break


def _source_event(campaign, profile, quota, hold, result: TickResult, scout) -> None:
    """Event campaigns: work through the queued people (Scout's pass).

    Each one is matched in Apollo by LinkedIn URL (paid), then drafted and
    enrolled like a search result. When the queue is empty the ICP is marked
    exhausted, which completes the campaign once everyone has been emailed.
    """
    if not _retry_verified(campaign, profile, quota, hold, result, scout):
        return
    if not _retry_locked(campaign, profile, quota, hold, result, scout):
        return
    for cl in campaign.campaign_leads.filter(stage=Stage.SOURCED).order_by("created_at"):
        if result.processed >= quota or _halted(campaign, result) or _ai_budget_spent(campaign, result):
            return
        preview = cl.preview or {}
        scout.step(f"Looking up {preview.get('name') or 'a prospect'}", done=result.processed)
        try:
            known = event_prospects.existing_lead(campaign.workspace_id, {"handle": cl.apollo_person_id[3:]})
            if known is not None and known.email:
                # Picked for this event and already a prospect (e.g. added from the
                # Events page): email them without paying Apollo again.
                event_prospects.add_tag(known, event_prospects.event_tag(campaign.event_job))
                cl.lead, cl.stage, cl.error = known, Stage.VERIFIED, ""
                cl.save(update_fields=["lead", "stage", "error", "updated_at"])
                draft_for_lead(campaign, cl, known, profile, lead_facts(known))
            else:
                unlock_and_draft(campaign, cl, profile)
        except credits.InsufficientCredits:
            if campaign.status == AutopilotCampaign.Status.ACTIVE:
                pause(campaign, PAUSE_OUT_OF_CREDITS)
            result.stopped = "out_of_credits"
            return
        except ai.AIBudgetExceeded:
            result.stopped = AI_BUDGET_STOP
            return
        except apollo_sourcing.ApolloUnavailable as exc:
            result.stopped = PAUSE_APOLLO_BILLING if exc.billing else PAUSE_APOLLO
            return
        if cl.stage == Stage.FAILED:
            cl.error = "Apollo has no record for this LinkedIn profile."
            cl.save(update_fields=["error", "updated_at"])
        _after_unlock(campaign, cl, hold, result)
    if not campaign.campaign_leads.filter(stage__in=(Stage.SOURCED, Stage.LOCKED)).exists():
        campaign.icp.is_exhausted = True
        campaign.icp.save(update_fields=["is_exhausted", "updated_at"])


def _source_included(campaign, profile, quota, hold, result: TickResult, scout) -> None:
    """Work through the people this segment includes (Scout's pass).

    Prospects we already have are drafted without paying Apollo; a list's
    LinkedIn-only rows are looked up like event people (paid).
    """
    from django.db.models import Q

    from apps.email_campaigns.services.unsubscribe import is_excluded, suppression_reason
    from apps.outbound.services.exclusions import EXCLUDED_NOTE, normalize_domain

    queued = campaign.campaign_leads.filter(
        Q(apollo_person_id__startswith=audience.LEAD_PREFIX) | Q(apollo_person_id__startswith=audience.LINKEDIN_PREFIX),
        stage=Stage.SOURCED,
    ).select_related("lead", "lead__account").order_by("created_at")
    for cl in queued:
        if result.processed >= quota or _halted(campaign, result):
            return
        preview = cl.preview or {}
        scout.step(f"Adding {preview.get('first_name') or preview.get('name') or 'a prospect'}", done=result.processed)
        try:
            if cl.apollo_person_id.startswith(audience.LINKEDIN_PREFIX):
                known = event_prospects.existing_lead(campaign.workspace_id, {"handle": cl.apollo_person_id[3:]})
                if known is not None and known.email:
                    cl.lead = known
                else:
                    unlock_and_draft(campaign, cl, profile)
                    if cl.stage == Stage.FAILED:
                        cl.error = "Apollo has no record for this LinkedIn profile."
                        cl.save(update_fields=["error", "updated_at"])
                    _after_unlock(campaign, cl, hold, result)
                    continue
            lead = cl.lead
            email = (lead.email or "").strip() if lead else ""
            left_out = audience.blocked_lead(campaign, lead)
            reason = suppression_reason(campaign.workspace_id, email) if email else ""
            if not reason and email:
                reason = "excluded" if is_excluded(campaign.workspace_id, email, domain=normalize_domain(email.split("@")[-1])) else ""
            if lead is None or not email:
                cl.stage, cl.error = Stage.SKIPPED, "No email address."
            elif left_out:
                cl.stage, cl.error = Stage.SKIPPED, left_out
            elif reason:
                cl.stage = Stage.EXCLUDED if reason == "excluded" else Stage.SKIPPED
                cl.error = EXCLUDED_NOTE if reason == "excluded" else "Unsubscribed earlier, so we won't email them."
            else:
                cl.stage, cl.error = Stage.VERIFIED, ""
            cl.save(update_fields=["lead", "stage", "error", "updated_at"])
            if cl.stage == Stage.VERIFIED:
                draft_for_lead(campaign, cl, lead, profile, lead_facts(lead))
        except credits.InsufficientCredits:
            if campaign.status == AutopilotCampaign.Status.ACTIVE:
                pause(campaign, PAUSE_OUT_OF_CREDITS)
            result.stopped = "out_of_credits"
            return
        except apollo_sourcing.ApolloUnavailable as exc:
            result.stopped = PAUSE_APOLLO_BILLING if exc.billing else PAUSE_APOLLO
            return
        _after_unlock(campaign, cl, hold, result)


def _after_unlock(campaign, cl, hold, result: TickResult) -> None:
    """Count one processed person and enroll it when sending is open."""
    if cl.stage in (Stage.SKIPPED, Stage.FAILED, Stage.LOCKED):
        result.skipped += 1
        return
    result.processed += 1
    if cl.stage == Stage.DRAFTED and not hold:
        if enroll(campaign, cl, queue_index=result.enrolled):
            result.enrolled += 1


def _retry_verified(campaign, profile, quota, hold, result: TickResult, scout) -> bool:
    """Write emails for people left VERIFIED when the AI budget ran out (their
    unlock is already paid). False = stop this run."""
    for cl in campaign.campaign_leads.filter(stage=Stage.VERIFIED, lead__isnull=False).select_related("lead").order_by("created_at"):
        if result.processed >= quota or _halted(campaign, result) or _ai_budget_spent(campaign, result):
            return False
        scout.step(f"Writing for {cl.lead.first_name or 'a prospect'}", done=result.processed)
        try:
            draft_for_lead(campaign, cl, cl.lead, profile, lead_facts(cl.lead))
        except ai.AIBudgetExceeded:
            result.stopped = AI_BUDGET_STOP
            return False
        _after_unlock(campaign, cl, hold, result)
    return True


def _retry_locked(campaign, profile, quota, hold, result: TickResult, scout) -> bool:
    """Unlock people an Apollo billing hold left LOCKED. False = stop this run."""
    for cl in campaign.campaign_leads.filter(stage=Stage.LOCKED).order_by("created_at"):
        if result.processed >= quota or _halted(campaign, result) or _ai_budget_spent(campaign, result):
            return False
        scout.step(f"Unlocking {(cl.preview or {}).get('first_name') or 'a prospect'}", done=result.processed)
        try:
            unlock_and_draft(campaign, cl, profile)
        except credits.InsufficientCredits:
            if campaign.status == AutopilotCampaign.Status.ACTIVE:
                pause(campaign, PAUSE_OUT_OF_CREDITS)
            result.stopped = "out_of_credits"
            return False
        except ai.AIBudgetExceeded:
            result.stopped = AI_BUDGET_STOP
            return False
        except apollo_sourcing.ApolloUnavailable as exc:
            result.stopped = PAUSE_APOLLO_BILLING if exc.billing else PAUSE_APOLLO
            return False
        _after_unlock(campaign, cl, hold, result)
    return True


def handle_exhausted(campaign: AutopilotCampaign) -> None:
    """The ICP has no more new people. Autostart campaigns grow into a
    lookalike segment so autopilot keeps going while credits last."""
    expanded = None
    if campaign.auto_created and campaign.status == AutopilotCampaign.Status.ACTIVE:
        from apps.outbound.services.autostart import expand_campaign

        try:
            expanded = expand_campaign(campaign)
        except Exception:
            logger.exception("ICP expansion failed for campaign %s", campaign.id)
    pending = campaign.campaign_leads.filter(stage__in=(Stage.ENROLLED, Stage.DRAFTED)).exists() or audience.has_queue(campaign)
    if expanded:
        reason = f"No more prospects match this ICP; continuing with lookalike segment \"{expanded.name}\"."
        if pending:
            _notify(campaign, "autopilot.icp_exhausted", reason)
        else:
            complete(campaign, reason)
    elif not pending:
        complete(campaign, "No more prospects match this ICP.")
    else:
        _notify(campaign, "autopilot.icp_exhausted", "No more new prospects match this ICP.")


def run_campaign_locked(campaign_id, *, force: bool = False) -> TickResult | None:
    """Run one tick unless another worker is already running this campaign."""
    from django.core.cache import cache

    key = f"outbound:autopilot-lock:{campaign_id}"
    if not cache.add(key, "1", timeout=900):
        return None
    try:
        campaign = (
            AutopilotCampaign.objects.select_related("icp", "email_sequence", "workspace", "created_by")
            .filter(pk=campaign_id)
            .first()
        )
        return run_campaign(campaign, force=force) if campaign else None
    finally:
        cache.delete(key)


def resume_credit_paused(workspace_id=None) -> list:
    """Resume campaigns paused for credits once the workspace can pay again."""
    qs = AutopilotCampaign.objects.filter(
        status=AutopilotCampaign.Status.PAUSED, pause_reason=PAUSE_OUT_OF_CREDITS
    )
    if workspace_id:
        qs = qs.filter(workspace_id=workspace_id)
    resumed = []
    cpl = credits.cost_per_lead() or Decimal("1")
    for campaign in qs:
        if credits.available_credits(campaign.workspace_id) < cpl:
            continue
        campaign.status = AutopilotCampaign.Status.ACTIVE
        campaign.pause_reason = ""
        campaign.save(update_fields=["status", "pause_reason", "updated_at"])
        ensure_sequence_active(campaign)
        resumed.append(campaign.id)
    return resumed


def _queue_atlas_review(workspace_id) -> None:
    """Atlas's daily review runs in the background so it never slows the tick."""
    from apps.outbound.services import atlas_agent

    try:
        if atlas_agent.review_due(workspace_id):
            from apps.outbound.tasks import run_atlas_review

            run_atlas_review.delay(str(workspace_id))
    except Exception:
        logger.exception("Couldn't queue Atlas's review for workspace %s", workspace_id)


def run_active_campaigns() -> dict:
    from apps.outbound.services.optimizer import rebalance_workspace

    credits.release_stale_reservations()
    resume_credit_paused()
    workspace_ids = set(
        AutopilotCampaign.objects.filter(status=AutopilotCampaign.Status.ACTIVE)
        .values_list("workspace_id", flat=True)
    )
    for workspace_id in workspace_ids:
        try:
            rebalance_workspace(workspace_id)
        except Exception:
            logger.exception("Optimizer failed for workspace %s", workspace_id)
        _queue_atlas_review(workspace_id)
    summary = {}
    for campaign_id in AutopilotCampaign.objects.filter(
        status=AutopilotCampaign.Status.ACTIVE
    ).values_list("id", flat=True):
        try:
            res = run_campaign_locked(campaign_id)
            if res is not None:
                summary[str(campaign_id)] = res.__dict__
        except Exception:
            logger.exception("Autopilot tick failed for campaign %s", campaign_id)
    # Segments waiting for a mailbox keep finding people up to the number you set.
    drafts = AutopilotCampaign.objects.filter(
        status=AutopilotCampaign.Status.DRAFT, auto_created=True, mailboxes__isnull=True
    ).select_related("icp")
    for campaign in drafts:
        if not filling_sample(campaign):
            continue
        try:
            res = run_campaign_locked(campaign.id, force=True)
            if res is not None:
                summary[str(campaign.id)] = res.__dict__
        except Exception:
            logger.exception("Sample tick failed for campaign %s", campaign.id)
    return summary


# --------------------------------------------------------------- reporting


def campaign_stats(campaign: AutopilotCampaign) -> dict:
    counts = dict(
        campaign.campaign_leads.values_list("stage").annotate(n=Count("id")).values_list("stage", "n")
    )
    sourced = sum(counts.values())
    enrolled_like = sum(counts.get(s, 0) for s in (
        Stage.ENROLLED, Stage.REPLIED, Stage.INTERESTED, Stage.MEETING, Stage.NOT_INTERESTED,
        Stage.BOUNCED, Stage.FINISHED, Stage.UNSUBSCRIBED,
    ))
    sent = replied = positive = meetings = 0
    seq = campaign.email_sequence
    if seq:
        sent = EmailSendLog.objects.filter(
            sequence_enrollment__sequence=seq, status=SendLogStatus.SENT
        ).count()
        replied = (
            EmailReply.objects.filter(sequence_enrollment__sequence=seq)
            .values("sequence_enrollment_id").distinct().count()
        )
    lead_ids = campaign.campaign_leads.exclude(lead=None).values("lead_id")
    from apps.leads.models import DemoBooking

    from apps.outbound.services.optimizer import segment_stats

    meetings = max(
        DemoBooking.objects.filter(lead_id__in=lead_ids).count(),
        counts.get(Stage.MEETING, 0),
    )
    positive = max(segment_stats(campaign).positive, meetings)
    return {
        "sourced": sourced,
        "enriched": sourced - counts.get(Stage.SKIPPED, 0) - counts.get(Stage.FAILED, 0) - counts.get(Stage.SOURCED, 0),
        "enrolled": enrolled_like,
        "sent": sent,
        "replied": replied,
        "positive": positive,
        "meetings": meetings,
        "waiting": counts.get(Stage.DRAFTED, 0),
        "unsubscribed": counts.get(Stage.UNSUBSCRIBED, 0),
        "excluded": counts.get(Stage.EXCLUDED, 0),
        "credits_spent": str(campaign.credits_spent),
    }


def campaign_estimate(campaign: AutopilotCampaign) -> dict:
    cpl = credits.cost_per_lead()
    available = credits.available_credits(campaign.workspace_id)
    unlimited = available == Decimal("Infinity")
    estimated = None if unlimited or not cpl else int(available // cpl)
    if campaign.max_total_credits is not None and cpl:
        cap = int(max(Decimal("0"), campaign.max_total_credits - campaign.credits_spent) // cpl)
        estimated = cap if estimated is None else min(estimated, cap)
    return {
        "cost_per_lead": str(cpl),
        "credits_available": None if unlimited else str(available),
        "estimated_leads": estimated,
        "daily_capacity": daily_new_lead_capacity(campaign),
    }


# ------------------------------------------------------------ manual mode


def _html_to_text(body_html: str) -> str:
    import re
    from html import unescape

    text = re.sub(r"</p>\s*<p[^>]*>", "\n\n", body_html or "")
    return unescape(re.sub(r"<[^>]+>", "", text.replace("<br>", "\n"))).strip()


def mask_email(email: str) -> str:
    """ "tom.farah@silverworks.io" -> "t•••••••@s••••••••.io": enough to tell
    people apart, not enough to copy into another tool."""
    email = (email or "").strip()
    if "@" not in email:
        return ""
    local, domain = email.split("@", 1)
    name, _, tld = domain.rpartition(".")
    dot = "•"
    return f"{local[:1]}{dot * max(3, len(local) - 1)}@{name[:1]}{dot * max(3, len(name) - 1)}.{tld}" if name else f"{local[:1]}{dot * 3}@{domain}"


def send_cost() -> Decimal:
    """Credits "Send now" takes for one person."""
    return credits.action_cost(credits.ACTION_EMAIL_SEND)


def send_now(campaign: AutopilotCampaign, cl: CampaignLead, *, user_id=None) -> SequenceEnrollment:
    """Send this person's next email now instead of waiting for the schedule.
    A person still waiting (drafted) joins the sequence first. Raises
    ValueError (nothing to send) or credits.InsufficientCredits."""
    from django.db import transaction

    if cl.lead is None or not campaign.email_sequence_id:
        raise ValueError("This person has no emails to send.")
    if cl.stage not in (Stage.DRAFTED, Stage.ENROLLED):
        raise ValueError("This person can't be emailed now.")
    if not healthy_mailboxes(campaign):
        raise NoMailboxError("Connect a mailbox before sending.")

    reservation = credits.reserve(campaign.workspace_id, credits.ACTION_EMAIL_SEND, campaign=campaign, reference=str(cl.id)) if send_cost() > 0 else None
    try:
        if cl.stage == Stage.DRAFTED and not enroll(campaign, cl):
            raise ValueError("This person can't be emailed (unsubscribed, excluded or no email).")
        enrollment = (
            SequenceEnrollment.objects.filter(
                sequence_id=campaign.email_sequence_id, lead=cl.lead, status=EnrollmentStatus.ACTIVE
            ).order_by("-enrolled_at").first()
        )
        if not enrollment:
            raise ValueError("Every email to this person has gone out.")
    except Exception:
        if reservation:
            credits.release(reservation)
        raise
    if reservation:
        credits.confirm(reservation, user_id=user_id)
    ensure_sequence_active(campaign)
    enrollment.next_send_at = timezone.now()
    enrollment.save(update_fields=["next_send_at"])
    from apps.email_campaigns.tasks import send_sequence_step_task

    eid = str(enrollment.id)
    transaction.on_commit(lambda: send_sequence_step_task.delay(eid))
    return enrollment


class NoMailboxError(ValueError):
    pass


def sent_steps(campaign: AutopilotCampaign, lead_ids) -> dict[str, set[int]]:
    """lead id -> the sequence steps already sent (or on their way) to them."""
    if not campaign.email_sequence_id:
        return {}
    rows = EmailSendLog.objects.filter(
        sequence_enrollment__sequence_id=campaign.email_sequence_id,
        lead_id__in=list(lead_ids),
        status__in=[SendLogStatus.SENT, SendLogStatus.QUEUED],
    ).values_list("lead_id", "sequence_step__step_order")
    out: dict[str, set[int]] = {}
    for lead_id, order in rows:
        if order is not None:
            out.setdefault(str(lead_id), set()).add(order)
    return out


def campaign_profile(campaign: AutopilotCampaign) -> dict:
    """The company Quill writes this segment's emails for: the one its setup
    run learned (so each website's segments pitch that website), else the
    workspace profile."""
    job = campaign.autostart_jobs.exclude(company={}).order_by("-started_at").first()
    if job and (job.company.get("offering") or job.company.get("summary")):
        keys = ("company_name", "summary", "offering", "value_props", "proof_points", "tone")
        return {k: job.company.get(k, [] if k in ("value_props", "proof_points") else "") for k in keys}
    # A segment made by hand or from a search: the company of the website it's for.
    from apps.outbound.services.campaign_builder import seller_profile

    if campaign.icp_id and campaign.icp.seller_website:
        return seller_profile(campaign.workspace, campaign.icp)
    return profile_payload(CompanyProfile.objects.filter(workspace_id=campaign.workspace_id).first())


def waiting_drafts(campaign: AutopilotCampaign, *, live: bool = False) -> list[dict]:
    """People found for this segment who wait for you (manual: to write and
    send; review first: to approve), with each step's current email as plain
    text. Placeholders ({lead_first_name}, {sender_name}...) are kept: they are
    filled in when the email is sent.

    With live, people already in the sequence are listed too, and each email
    says whether it was sent: the ones still to come can be edited."""
    from apps.email_campaigns.services.template_render import step_content_for_lead

    steps = list(campaign.email_sequence.steps.order_by("step_order")) if campaign.email_sequence_id else []
    out = []
    stages = [Stage.DRAFTED, Stage.ENROLLED] if live else [Stage.DRAFTED]
    rows = list(
        campaign.campaign_leads.filter(stage__in=stages).exclude(lead=None).select_related("lead").order_by("created_at")
    )
    sent = sent_steps(campaign, [cl.lead_id for cl in rows]) if live else {}
    for cl in rows:
        lead = cl.lead
        done = sent.get(str(lead.id), set())
        emails = []
        for step in steps:
            subject, body_html = step_content_for_lead(step, lead)
            emails.append({
                "step": step.step_order,
                "delay_days": step.delay_days,
                "subject": subject,
                "body": _html_to_text(body_html.replace("{personalized_line}", "")),
                "sent": step.step_order in done,
            })
        out.append({
            "id": str(cl.id),
            "stage": cl.stage,
            "lead_id": str(lead.id),
            "name": lead.display_name or " ".join(x for x in (lead.first_name, lead.last_name) if x),
            "title": lead.job_title,
            "company": lead.company,
            # Hidden: the team sends from here, the address isn't for copying out.
            "email": mask_email(lead.email or ""),
            "opener": (cl.personalization or {}).get("opener") or "",
            "written_by": (cl.personalization or {}).get("written_by") or "",
            "emails": emails,
        })
    return out


def save_manual_emails(campaign: AutopilotCampaign, cl: CampaignLead, emails: list[dict], *, send: bool) -> CampaignLead:
    """Store the emails you wrote for one person; with send, enroll them so
    the sequence sends exactly these. emails: [{step, subject, body}]."""
    from apps.outbound.services.campaign_builder import text_to_html

    if cl.lead is None or not campaign.email_sequence_id:
        raise ValueError("This person isn't waiting for emails.")
    live = cl.stage == Stage.ENROLLED
    if cl.stage != Stage.DRAFTED and not (live and not send):
        raise ValueError("This person isn't waiting for emails.")
    orders = set(campaign.email_sequence.steps.values_list("step_order", flat=True))
    done = sent_steps(campaign, [cl.lead_id]).get(str(cl.lead_id), set()) if live else set()
    steps = {}
    for e in emails:
        order = int(e.get("step") or 0)
        subject, body = str(e.get("subject") or "").strip(), str(e.get("body") or "").strip()
        if order not in orders:
            continue
        if order in done:
            raise ValueError(f"Email {order} was already sent, so it can't be changed.")
        if not subject or not body:
            raise ValueError(f"Email {order} needs a subject and a message.")
        steps[str(order)] = {"subject": subject[:500], "body_html": text_to_html(body)}
    if send and set(steps) != {str(o) for o in orders}:
        raise ValueError("Write every email in the sequence before sending.")
    lead = cl.lead
    payload = dict(lead.raw_payload or {})
    outbound_data = dict(payload.get("outbound") or {})
    current = outbound_data.get("emails") or {}
    if current.get("sequence_id") == str(campaign.email_sequence_id):
        steps = {**(current.get("steps") or {}), **steps}
    outbound_data.update(
        campaign_id=str(campaign.id),
        emails={"sequence_id": str(campaign.email_sequence_id), "steps": steps},
    )
    payload["outbound"] = outbound_data
    lead.raw_payload = payload
    lead.save(update_fields=["raw_payload", "updated_at"])
    cl.personalization = {**(cl.personalization or {}), "emails": outbound_data["emails"], "written_by": "you"}
    cl.save(update_fields=["personalization", "updated_at"])
    if send:
        enroll(campaign, cl)
    return cl
