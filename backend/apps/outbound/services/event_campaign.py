"""Event campaigns: email the people found posting about an event.

The wizard (Who to meet -> Event sequence -> Launch) picks groups from a READY
EventProspectJob, has the event sequence written, and creates an autopilot
campaign whose prospects are those people, queued as SOURCED campaign leads
with apollo_person_id "li:<handle>". The engine then looks each one up in
Apollo by LinkedIn URL (paid), writes their emails and sends, exactly like a
search-based campaign (services/autopilot.py, _source_event).
"""

from __future__ import annotations

from django.db import transaction

from apps.outbound.models import AutopilotCampaign, CampaignLead, CompanyProfile, EventProspectJob, ICP
from apps.outbound.services import ai, credits, event_prospects
from apps.outbound.services.campaign_builder import auto_create_campaign, profile_payload

LINKEDIN_PREFIX = "li:"


class EventCampaignError(Exception):
    pass


def _groups(job: EventProspectJob, group_ids: list[str]) -> list[dict]:
    wanted = set(group_ids or [])
    picked = [g for g in job.groups or [] if g["id"] in wanted]
    if not picked:
        raise EventCampaignError("Pick at least one group of people to meet.")
    return picked


def draft_sequence(job: EventProspectJob, group_ids: list[str], *, user_id=None) -> list[dict]:
    """Event email sequence for the picked groups ([{delay_days, subject, body}]).

    Charges one sequence-write. Raises credits.InsufficientCredits, ai.AIError,
    EventCampaignError.
    """
    groups = [
        {k: g.get(k, "") for k in ("name", "description", "who", "goal")} for g in _groups(job, group_ids)
    ]
    profile = profile_payload(CompanyProfile.objects.filter(workspace_id=job.workspace_id).first())
    reservation = credits.reserve(job.workspace_id, credits.ACTION_SEQUENCE_WRITE, reference=f"event:{job.id}")
    try:
        draft = ai.write_event_sequence(profile, event_prospects.event_details(job), groups)
        if not draft.steps:
            raise EventCampaignError("The AI did not return any emails; try again.")
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=user_id)
    return [
        {"delay_days": 0 if i == 0 else max(0, int(s.delay_days)), "subject": s.subject, "body": s.body}
        for i, s in enumerate(draft.steps)
    ]


def queue_key(person: dict) -> str:
    return f"{LINKEDIN_PREFIX}{person.get('handle') or person['profile_url']}"[:64]


def create_campaign(
    job: EventProspectJob,
    *,
    group_ids: list[str],
    steps: list[dict],
    mailbox_ids: list,
    mode: str,
    budget: dict | None = None,
    name: str = "",
    user=None,
) -> AutopilotCampaign:
    """Create the event campaign (status DRAFT) with the picked people queued."""
    groups = _groups(job, group_ids)
    people = event_prospects.selected_people(job, group_ids)
    if not people:
        raise EventCampaignError("The picked groups have nobody in them.")
    if not [s for s in steps or [] if (s.get("subject") or "").strip() and (s.get("body") or "").strip()]:
        raise EventCampaignError("The sequence needs at least one email with a subject and a body.")

    titles = []
    for g in groups:
        titles += [t.strip() for t in (g.get("who") or "").split(",") if t.strip()]
    with transaction.atomic():
        icp = ICP.objects.create(
            workspace_id=job.workspace_id,
            name=f"{job.event_name}: {', '.join(g['name'] for g in groups)}"[:255],
            description=" ".join(g.get("description") or "" for g in groups)[:2000],
            source=ICP.Source.EVENT,
            filters={"person_titles": titles[:10]},
            persona={"pains": [], "angle": "; ".join(g.get("goal") or "" for g in groups)[:500]},
            # Nothing to search: the people are queued below.
            is_exhausted=False,
            estimated_total=len(people),
            created_by=user,
        )
        campaign = auto_create_campaign(
            workspace=job.workspace,
            icp=icp,
            mailbox_ids=mailbox_ids,
            mode=mode,
            budget=budget,
            name=name or job.event_name,
            user=user,
            steps=steps,
            event_job=job,
        )
        group_names = {g["id"]: g["name"] for g in groups}
        CampaignLead.objects.bulk_create(
            [
                CampaignLead(
                    campaign=campaign,
                    apollo_person_id=queue_key(p),
                    preview={
                        "first_name": (p.get("name") or "").split(" ")[0],
                        "name": p.get("name") or "",
                        "title": p.get("headline") or "",
                        "company": p.get("company_guess") or "",
                        "linkedin_url": p["profile_url"],
                        "event_group": group_names.get(p.get("group"), ""),
                        "hashtag": p.get("hashtag") or "",
                        "post_url": p.get("post_url") or "",
                    },
                )
                for p in people
            ],
            ignore_conflicts=True,
        )
    return campaign
