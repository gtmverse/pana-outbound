"""Multichannel sequences for autopilot segments: email + LinkedIn.

The user plans one ordered sequence, e.g.

    LinkedIn view profile (day 0) -> email (day 1) -> LinkedIn invite (day 3)
    -> email (day 5) -> LinkedIn message (day 8)

Each channel runs on its own engine, with timing taken from the plan:

- Email steps become the campaign's EmailSequence; the first email waits until
  its day in the plan, the rest wait the gap to the previous email.
- LinkedIn steps become a LinkedInSequence (Unipile engine), linked in order.
  A message needs an accepted connection, so a declined or unanswered invite
  skips the messages after it.

When a prospect replies on either channel, the other channel stops for them
(see stop_other_channel, run from every autopilot tick).
"""

from __future__ import annotations

import logging
from datetime import time

from django.utils import timezone

logger = logging.getLogger(__name__)

EMAIL = "email"
LINKEDIN = "linkedin"
LINKEDIN_ACTIONS = ("view_profile", "invite", "message")
MAX_STEPS = 10
MAX_WAIT_DAYS = 30
INVITE_NOTE_MAX = 280
SUBJECT_MAX = 300
BODY_MAX = 5000
MESSAGE_MAX = 2000

# Engine action names (apps.linkedin_campaigns send orchestrator).
ENGINE_ACTION = {"view_profile": "view_profile", "invite": "connection_request", "message": "message"}

DEFAULT_STEPS = [
    {"channel": EMAIL, "action": EMAIL, "wait_days": 0},
    {"channel": EMAIL, "action": EMAIL, "wait_days": 3},
    {"channel": EMAIL, "action": EMAIL, "wait_days": 4},
]


class ChannelPlanError(ValueError):
    pass


def clean_steps(raw) -> list[dict]:
    """Validate a planned sequence. Raises ChannelPlanError with a plain message."""
    if not raw:
        return [dict(s) for s in DEFAULT_STEPS]
    if not isinstance(raw, list):
        raise ChannelPlanError("The sequence must be a list of steps.")
    steps: list[dict] = []
    for i, item in enumerate(raw):
        item = item if isinstance(item, dict) else {}
        channel = str(item.get("channel") or "").lower()
        action = str(item.get("action") or "").lower()
        if channel == EMAIL:
            action = EMAIL
        elif channel != LINKEDIN or action not in LINKEDIN_ACTIONS:
            raise ChannelPlanError(f"Step {i + 1} isn't an email or a LinkedIn step the team can run.")
        try:
            wait = int(item.get("wait_days") or 0)
        except (TypeError, ValueError):
            wait = 0
        step = {"channel": channel, "action": action, "wait_days": max(0, min(MAX_WAIT_DAYS, wait))}
        # Copy the user wrote or edited (optional; missing copy is written by AI).
        if action == EMAIL:
            if item.get("subject") is not None:
                step["subject"] = str(item.get("subject") or "").strip()[:SUBJECT_MAX]
            if item.get("body") is not None:
                step["body"] = str(item.get("body") or "").strip()[:BODY_MAX]
        elif action in ("invite", "message") and item.get("text") is not None:
            limit = INVITE_NOTE_MAX if action == "invite" else MESSAGE_MAX
            step["text"] = str(item.get("text") or "").strip()[:limit]
        steps.append(step)
    if len(steps) > MAX_STEPS:
        raise ChannelPlanError(f"Keep the sequence to {MAX_STEPS} steps or fewer.")
    if not any(s["channel"] == EMAIL for s in steps):
        raise ChannelPlanError("Add at least one email step.")
    invites = [i for i, s in enumerate(steps) if s["action"] == "invite"]
    if len(invites) > 1:
        raise ChannelPlanError("Send one LinkedIn connection request per sequence.")
    for i, s in enumerate(steps):
        if s["action"] == "message" and not any(j < i for j in invites):
            raise ChannelPlanError("A LinkedIn message needs a connection request before it.")
    return steps


def needs_copy(step: dict) -> bool:
    """True when a step still needs words written for it."""
    if step["action"] == EMAIL:
        return not (step.get("subject") and step.get("body"))
    if step["action"] == "message":
        return not step.get("text")
    if step["action"] == "invite":
        return "text" not in step  # "" = send the invite without a note
    return False


def missing_copy(steps: list[dict]) -> bool:
    return any(needs_copy(s) for s in steps)


def fill_copy(steps: list[dict], emails, linkedin) -> list[dict]:
    """Fill the steps that have no copy yet, in order, from AI drafts.

    emails: SequenceStepDraft list (one per email step); linkedin: LinkedInCopy or None.
    Steps that already have copy keep it.
    """
    emails = list(emails or [])
    messages = list(getattr(linkedin, "messages", []) or [])
    note = (getattr(linkedin, "invite_note", "") or "")[:INVITE_NOTE_MAX]
    out, e, m = [], 0, 0
    for s in steps:
        s = dict(s)
        if s["action"] == EMAIL:
            draft = emails[e] if e < len(emails) else None
            e += 1
            if draft is not None:
                if not s.get("subject"):
                    s["subject"] = draft.subject.strip()[:SUBJECT_MAX]
                if not s.get("body"):
                    s["body"] = draft.body.strip()[:BODY_MAX]
        elif s["action"] == "message":
            text = messages[m] if m < len(messages) else ""
            m += 1
            if not s.get("text"):
                s["text"] = (text or "Hi {first_name}, thanks for connecting.").strip()[:MESSAGE_MAX]
        elif s["action"] == "invite" and "text" not in s:
            s["text"] = note
        out.append(s)
    return out


def with_days(steps: list[dict]) -> list[dict]:
    """Each step with `day`: days after the prospect is enrolled."""
    day = 0
    out = []
    for s in steps:
        day += int(s.get("wait_days") or 0)
        out.append({**s, "day": day})
    return out


def channel_delays(steps: list[dict], channel: str) -> list[int]:
    """Delay before each step of one channel, relative to that channel's previous step
    (the first one relative to enrollment)."""
    delays, last = [], 0
    for s in with_days(steps):
        if s["channel"] == channel:
            delays.append(s["day"] - last)
            last = s["day"]
    return delays


def email_count(steps: list[dict]) -> int:
    return sum(1 for s in steps if s["channel"] == EMAIL)


def linkedin_steps(steps: list[dict]) -> list[dict]:
    return [s for s in steps if s["channel"] == LINKEDIN]


def is_multichannel(steps: list[dict]) -> bool:
    return bool(linkedin_steps(steps))


# ------------------------------------------------------------- LinkedIn side


def connected_accounts(workspace_id, connection_ids: list) -> list:
    from apps.linkedin_campaigns.models import LinkedInConnection
    from apps.linkedin_campaigns.models.connection import LinkedInConnectionStatus

    return list(
        LinkedInConnection.objects.filter(
            workspace_id=workspace_id,
            id__in=connection_ids or [],
            status=LinkedInConnectionStatus.CONNECTED,
        )
    )


def build_linkedin_sequence(*, workspace, name: str, steps: list[dict], copy, accounts: list, user=None):
    """Create the LinkedIn half of a multichannel sequence (status DRAFT).

    copy: ai.LinkedInCopy (invite note + one text per message step).
    """
    from apps.linkedin_campaigns.models import LinkedInSequence, LinkedInSequenceStep
    from apps.linkedin_campaigns.models.sequence import LinkedInSequenceStatus, LinkedInSequenceTriggerType

    plan = linkedin_steps(steps)
    delays = channel_delays(steps, LINKEDIN)
    sequence = LinkedInSequence.objects.create(
        workspace=workspace,
        name=f"Autopilot · {name}"[:255],
        description="LinkedIn steps of an Outbound Autopilot segment.",
        status=LinkedInSequenceStatus.DRAFT,
        sender_connection=accounts[0] if accounts else None,
        sender_pool=[{"connection_id": str(a.id), "weight": 1} for a in accounts],
        trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
        send_window_start=time(9, 0),
        send_window_end=time(17, 0),
        send_weekdays=[0, 1, 2, 3, 4],
        timezone="UTC",
        daily_limit=25 * max(1, len(accounts)),
        stop_on_reply=True,
        created_by=user,
    )
    messages = list(getattr(copy, "messages", []) or [])
    rows = []
    # Copy written on the steps wins over the AI copy object.
    for order, (s, delay) in enumerate(zip(plan, delays), start=1):
        text, send_note = "", False
        if s["action"] == "invite":
            text = s["text"] if "text" in s else (getattr(copy, "invite_note", "") or "")
            text = text[:INVITE_NOTE_MAX]
            send_note = bool(text)
        elif s["action"] == "message":
            fallback = messages.pop(0) if messages else "Hi {first_name}, thanks for connecting."
            text = s.get("text") or fallback
        rows.append(LinkedInSequenceStep.objects.create(
            sequence=sequence,
            node_id=f"autopilot-{order}",
            step_order=order,
            step_type=LinkedInSequenceStep.StepType.ACTION,
            action_type=ENGINE_ACTION[s["action"]],
            delay_days=delay,
            message_text=text,
            send_note=send_note,
        ))
    # Link in order. After an invite: accepted -> next step; not accepted -> the
    # next step that doesn't need a connection (messages do).
    for i, step in enumerate(rows):
        step.next_step_yes = rows[i + 1] if i + 1 < len(rows) else None
        if plan[i]["action"] == "invite":
            step.next_step_no = next((r for r, p in zip(rows[i + 1:], plan[i + 1:]) if p["action"] != "message"), None)
        step.save(update_fields=["next_step_yes", "next_step_no", "updated_at"])
    return sequence


def ensure_linkedin_active(campaign) -> None:
    from apps.linkedin_campaigns.models.sequence import LinkedInSequenceStatus

    seq = campaign.linkedin_sequence
    if seq and seq.status != LinkedInSequenceStatus.ACTIVE:
        seq.status = LinkedInSequenceStatus.ACTIVE
        seq.save(update_fields=["status", "updated_at"])


def enroll_linkedin(campaign, lead) -> str:
    """Start the LinkedIn steps for a prospect. Returns "" or why it was skipped."""
    from apps.linkedin_campaigns.services.enrollment import enroll_lead_in_sequence

    seq = campaign.linkedin_sequence
    if not seq:
        return ""
    if not (lead.linkedin_url or "").strip():
        return "No LinkedIn profile; email steps only."
    ensure_linkedin_active(campaign)
    try:
        enrollment = enroll_lead_in_sequence(seq, lead, force=True)
    except Exception:
        logger.exception("LinkedIn enrollment failed for campaign %s lead %s", campaign.id, lead.id)
        return "LinkedIn steps couldn't start; email steps only."
    return "" if enrollment else "LinkedIn steps skipped (unsubscribed on LinkedIn); email steps only."


def stop_other_channel(campaign) -> int:
    """A reply on one channel ends the other channel for that prospect.

    Email replied -> LinkedIn enrollment stopped. LinkedIn replied -> email
    enrollment marked replied (it stops sending) and the prospect moves to
    Replied. Returns how many enrollments were stopped.
    """
    from apps.email_campaigns.models import EnrollmentStatus, SequenceEnrollment
    from apps.linkedin_campaigns.models import LinkedInSequenceEnrollment
    from apps.linkedin_campaigns.models.sequence import LinkedInEnrollmentStatus
    from apps.outbound.models import CampaignLead

    seq, li = campaign.email_sequence, campaign.linkedin_sequence
    if not seq or not li:
        return 0
    now = timezone.now()
    stopped = 0
    email_replied = SequenceEnrollment.objects.filter(sequence=seq, status=EnrollmentStatus.REPLIED).values("lead_id")
    stopped += LinkedInSequenceEnrollment.objects.filter(
        sequence=li,
        lead_id__in=email_replied,
        status__in=[s for s in LinkedInEnrollmentStatus.values if s not in (
            LinkedInEnrollmentStatus.REPLIED, LinkedInEnrollmentStatus.STOPPED, LinkedInEnrollmentStatus.COMPLETED,
            LinkedInEnrollmentStatus.UNSUBSCRIBED, LinkedInEnrollmentStatus.FAILED, LinkedInEnrollmentStatus.REMOVED,
            LinkedInEnrollmentStatus.SKIPPED,
        )],
    ).update(status=LinkedInEnrollmentStatus.STOPPED, next_send_at=None, error_message="Replied by email.")

    li_replied = LinkedInSequenceEnrollment.objects.filter(
        sequence=li, status=LinkedInEnrollmentStatus.REPLIED
    ).values("lead_id")
    stopped += SequenceEnrollment.objects.filter(
        sequence=seq, lead_id__in=li_replied, status__in=[EnrollmentStatus.ACTIVE, EnrollmentStatus.PAUSED]
    ).update(status=EnrollmentStatus.REPLIED, next_send_at=None)
    campaign.campaign_leads.filter(stage=CampaignLead.Stage.ENROLLED, lead_id__in=li_replied).update(
        stage=CampaignLead.Stage.REPLIED, updated_at=now
    )
    return stopped
