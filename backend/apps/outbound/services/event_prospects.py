"""Event prospecting: find the people posting about an event on LinkedIn, group
them into who to meet, then add the picked groups as prospects or email them in
an event campaign (services/event_campaign.py).

    hashtags  suggested by OpenAI from the event details, or typed by the user
    search    Apify LinkedIn post search per hashtag -> unique post authors
    group     OpenAI sorts them into 2-5 "who to meet" groups with a goal each
    -- the job is READY: the user picks groups --
    enrich    Apollo People Match by LinkedIn URL + name (email, title, company)
    save      Lead with source "event_linkedin", tagged with the event name

Searching and grouping cost one agent-command credit at most. People already in
the workspace (same LinkedIn profile) are tagged with the event and not paid for
again. Each new prospect costs the flat prospect-unlock rate, reserved before the
Apollo call and released when Apollo has no match.
"""

from __future__ import annotations

import logging
import re

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.billing.services.credits.context import credits_scope
from apps.integrations.services.apollo_service import ApolloService
from apps.leads.models import Lead
from apps.outbound.models import CompanyProfile, EventProspectJob
from apps.outbound.services import ai, apify, apollo_sourcing, credits

logger = logging.getLogger(__name__)

STEPS = [
    ("search", "Searching LinkedIn posts"),
    ("group", "Grouping who to meet"),
    ("enrich", "Finding emails with Apollo"),
    ("save", "Adding prospects"),
]
MAX_HASHTAGS = 10
Status = EventProspectJob.Status


class EventProspectError(Exception):
    pass


# ------------------------------------------------------------------ hashtags


EVENT_FIELDS = ("event_name", "event_description", "event_url", "event_date", "event_location", "event_role", "booth")


def event_details(job_or_data) -> dict:
    if isinstance(job_or_data, EventProspectJob):
        get = lambda k: getattr(job_or_data, k, "")  # noqa: E731
    else:
        get = job_or_data.get
    return {k: str(get(k) or "").strip() for k in EVENT_FIELDS if str(get(k) or "").strip()}


def suggest_hashtags(workspace_id, data: dict, *, user_id=None) -> list[str]:
    """OpenAI hashtags for the event; charges one agent-command credit. Raises
    credits.InsufficientCredits or ai.AIError."""
    reservation = credits.reserve(workspace_id, credits.ACTION_AGENT_COMMAND, reference="event_hashtags")
    try:
        tags = ai.event_hashtags(event_details(data))
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=user_id)
    return tags


def read_event(workspace_id, url: str, *, user_id=None) -> dict:
    """Reads the event's website: details + hashtags. Charges the same as reading a
    company website. Raises website.WebsiteFetchError, credits.InsufficientCredits
    or ai.AIError."""
    from apps.outbound.services.website import fetch_site_text, normalize_url

    url = normalize_url(url)
    text = fetch_site_text(url)
    reservation = credits.reserve(workspace_id, credits.ACTION_COMPANY_ANALYZE, reference=f"event:{url}"[:255])
    try:
        details = ai.read_event_page(url, text)
    except Exception:
        credits.release(reservation)
        raise
    credits.confirm(reservation, user_id=user_id)
    return details


def clean_hashtags(values: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for value in values or []:
        tag = ai.clean_hashtag(str(value))
        if tag and tag.lower() not in seen:
            seen.add(tag.lower())
            out.append(tag)
    return out[:MAX_HASHTAGS]


# --------------------------------------------------------------------- jobs


def initial_steps() -> list[dict]:
    return [{"key": k, "label": label, "status": "pending", "detail": ""} for k, label in STEPS]


def job_payload(job: EventProspectJob, *, with_people: bool = True) -> dict:
    payload = {
        "id": str(job.id),
        "status": job.status,
        "error": job.error,
        **{k: getattr(job, k) for k in EVENT_FIELDS},
        "hashtags": job.hashtags or [],
        "max_people": job.max_people,
        "posts_found": job.posts_found,
        "people_found": job.people_found,
        "prospects_added": job.prospects_added,
        "groups": job.groups or [],
        "steps": job.steps or initial_steps(),
        "campaign_ids": [str(cid) for cid in job.campaigns.values_list("id", flat=True)],
        "started_at": job.started_at.isoformat() if job.started_at else None,
        "finished_at": job.finished_at.isoformat() if job.finished_at else None,
    }
    if with_people:
        payload["people"] = job.people or []
    return payload


def start(workspace, *, user=None, data: dict, hashtags: list[str]) -> EventProspectJob:
    """Create the job and queue the LinkedIn search (after commit)."""
    cap = int(getattr(settings, "EVENT_PROSPECTS_MAX_PEOPLE", 200))
    job = EventProspectJob.objects.create(
        workspace=workspace,
        event_name=data["event_name"].strip()[:255],
        event_description=(data.get("event_description") or "").strip(),
        event_url=(data.get("event_url") or "").strip()[:500],
        event_date=(data.get("event_date") or "").strip()[:100],
        event_location=(data.get("event_location") or "").strip()[:255],
        event_role=data.get("event_role") or EventProspectJob.Role.ATTENDING,
        booth=(data.get("booth") or "").strip()[:100],
        hashtags=hashtags,
        max_people=min(int(data.get("max_people") or cap), cap),
        steps=initial_steps(),
        created_by=user if getattr(user, "pk", None) else None,
    )
    job_id = str(job.id)
    transaction.on_commit(lambda: dispatch("search", job_id))
    return job


def selected_people(job: EventProspectJob, group_ids: list[str]) -> list[dict]:
    wanted = set(group_ids or [])
    return [p for p in job.people or [] if p.get("group") and p["group"] in wanted]


def add_prospects(job: EventProspectJob, group_ids: list[str]) -> EventProspectJob:
    """Queue the Apollo lookup for the people in the picked groups."""
    picked = set(group_ids)
    for person in job.people or []:
        if person.get("group") in picked and person["status"] in ("pending", "no_credits", "failed"):
            person["status"] = "queued"
    job.status = Status.ADDING
    job.error = ""
    job.finished_at = None
    job.save(update_fields=["people", "status", "error", "finished_at"])
    job_id = str(job.id)
    transaction.on_commit(lambda: dispatch("add", job_id))
    return job


def dispatch(phase: str, job_id: str) -> None:
    from apps.outbound.tasks import run_event_add_prospects, run_event_search

    task = run_event_search if phase == "search" else run_event_add_prospects
    if not getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False):
        task.delay(job_id)
        return
    # Local dev without Redis runs tasks in-process; a run takes minutes, so
    # keep it off the request thread or the request would hang until done.
    import threading

    from django.db import connection

    target_fn = run_search if phase == "search" else run_add_prospects

    def target():
        try:
            target_fn(job_id)
        finally:
            connection.close()

    threading.Thread(target=target, name=f"event-{phase}-{job_id}", daemon=True).start()


def _set_step(job: EventProspectJob, key: str, status: str, detail: str | None = None) -> None:
    steps = job.steps or initial_steps()
    for step in steps:
        if step["key"] == key:
            step["status"] = status
            if detail is not None:
                step["detail"] = detail[:300]
    job.steps = steps
    job.save(update_fields=["steps"])


def _finish(job: EventProspectJob, status: str, *, error: str = "") -> EventProspectJob:
    job.status = status
    job.error = error[:1000]
    if status in (Status.DONE, Status.FAILED):
        job.finished_at = timezone.now()
    job.save(update_fields=["status", "error", "finished_at", "people", "groups", "prospects_added"])
    return job


def _guarded(job_id: str, expected: str, body) -> EventProspectJob | None:
    """Run one phase; never leave a job stuck in a working status."""
    job = EventProspectJob.objects.filter(pk=job_id).first()
    if job is None or job.status != expected:
        return job
    try:
        return body(job)
    except Exception as exc:
        logger.exception("Event prospect job %s failed", job_id)
        job.refresh_from_db()
        if job.status == expected:
            for step in job.steps or []:
                if step["status"] == "running":
                    step["status"] = "failed"
            for person in job.people or []:
                if person.get("status") == "queued":
                    person["status"] = "failed"
            job.save(update_fields=["steps", "people"])
            message = str(exc) if isinstance(exc, EventProspectError) else "Something went wrong. Try again."
            # A failed lookup pass keeps the search, so the user can retry it.
            return _finish(job, Status.READY if expected == Status.ADDING else Status.FAILED, error=message)
        return job


# ------------------------------------------------------- phase 1: search


_COMPANY_SPLIT = re.compile(r"\s(?:at|@)\s", re.IGNORECASE)


def company_from_headline(headline: str) -> str:
    """'VP Marketing at Acme | Speaker' -> 'Acme' (best effort, for counts and display)."""
    parts = _COMPANY_SPLIT.split(headline or "")
    if len(parts) < 2:
        return ""
    return re.split(r"[|,·•\-–—]", parts[-1])[0].strip()[:150]


def collect_people(posts_by_tag: dict[str, list[dict]], limit: int) -> list[dict]:
    """Unique post authors, most engaged first, capped at `limit`."""
    from apps.leads.services.person_identity import normalize_linkedin_profile_url

    people: dict[str, dict] = {}
    for tag, posts in posts_by_tag.items():
        for post in posts:
            key = normalize_linkedin_profile_url(post["profile_url"])
            if not key:
                continue
            current = people.get(key)
            if current is None or post["engagement"] > current["engagement"]:
                people[key] = {
                    "name": post["name"],
                    "headline": post["headline"],
                    "company_guess": company_from_headline(post["headline"]),
                    "profile_url": post["profile_url"],
                    "handle": post["handle"],
                    "post_url": post["post_url"],
                    "post_text": post["text"][:500],
                    "hashtag": tag,
                    "engagement": post["engagement"],
                    "group": "",
                    "status": "pending",
                }
    ranked = sorted(people.values(), key=lambda p: p["engagement"], reverse=True)[:limit]
    for index, person in enumerate(ranked):
        person["id"] = index
    return ranked


def _group_summary(job: EventProspectJob, groups: list[dict]) -> list[dict]:
    for group in groups:
        members = [p for p in job.people if p.get("group") == group["id"]]
        group["people"] = len(members)
        group["companies"] = len({p["company_guess"].lower() for p in members if p.get("company_guess")})
    return groups


def group_people(job: EventProspectJob) -> list[dict]:
    """AI groups (one agent-command credit). Falls back to one group of everyone
    when AI or credits are unavailable, so the search is never wasted."""
    profile = CompanyProfile.objects.filter(workspace_id=job.workspace_id).first()
    from apps.outbound.services.campaign_builder import profile_payload

    groups: list[dict] = []
    try:
        reservation = credits.reserve(job.workspace_id, credits.ACTION_AGENT_COMMAND, reference=f"event_groups:{job.id}")
    except credits.InsufficientCredits:
        reservation = None
    if reservation is not None:
        try:
            drafts = ai.group_event_people(
                event_details(job),
                profile_payload(profile),
                [{"id": p["id"], "name": p["name"], "headline": p["headline"]} for p in job.people],
            )
            credits.confirm(reservation, user_id=job.created_by_id)
        except Exception:
            credits.release(reservation)
            logger.warning("Event grouping failed for job %s; using one group", job.id, exc_info=True)
            drafts = []
        by_id = {p["id"]: p for p in job.people}
        for index, draft in enumerate(drafts, start=1):
            gid = f"g{index}"
            for member in draft.member_ids:
                by_id[member]["group"] = gid
            groups.append({
                "id": gid,
                "name": draft.name[:200],
                "description": draft.description[:400],
                "who": draft.who[:200],
                "goal": draft.goal[:120],
            })
    if not groups:
        for person in job.people:
            person["group"] = "all"
        groups = [{
            "id": "all",
            "name": f"Everyone posting about {job.event_name}"[:200],
            "description": "People who posted with the event's hashtags.",
            "who": "",
            "goal": "Meet at the event",
        }]
    return _group_summary(job, groups)


def run_search(job_id: str) -> EventProspectJob | None:
    return _guarded(job_id, Status.SEARCHING, _run_search)


def _run_search(job: EventProspectJob) -> EventProspectJob:
    _set_step(job, "search", "running", f"{len(job.hashtags)} hashtags")
    posts_by_tag: dict[str, list[dict]] = {}
    errors: list[str] = []
    with credits_scope(workspace_id=job.workspace_id, feature="lead_enrich"):
        for tag in job.hashtags:
            try:
                posts_by_tag[tag] = apify.scrape_linkedin_hashtag(tag)
            except apify.ApifyError as exc:
                logger.warning("Apify search for #%s failed: %s", tag, exc)
                errors.append(str(exc))
            job.posts_found = sum(len(p) for p in posts_by_tag.values())
            job.save(update_fields=["posts_found"])
    if not posts_by_tag:
        _set_step(job, "search", "failed", errors[0] if errors else "No results")
        raise EventProspectError(errors[0] if errors else "The LinkedIn search returned nothing.")

    job.people = collect_people(posts_by_tag, job.max_people)
    job.people_found = len(job.people)
    job.save(update_fields=["people", "people_found"])
    _set_step(
        job,
        "search",
        "done",
        f"{job.posts_found} posts, {job.people_found} people" + (f" ({len(errors)} hashtags failed)" if errors else ""),
    )
    if not job.people:
        _set_step(job, "group", "done", "Nobody posted with these hashtags yet")
        return _finish(job, Status.READY)

    _set_step(job, "group", "running", f"{job.people_found} people")
    job.groups = group_people(job)
    grouped = sum(g["people"] for g in job.groups)
    _set_step(
        job,
        "group",
        "done",
        f"{len(job.groups)} group{'s' if len(job.groups) != 1 else ''}, {grouped} people"
        + (f" ({job.people_found - grouped} left out)" if grouped < job.people_found else ""),
    )
    return _finish(job, Status.READY)


# -------------------------------------------------- phase 2: add prospects


def event_tag(job: EventProspectJob) -> dict:
    """Workspace tag named after the event, shared by every prospect it finds."""
    from apps.leads.services.csv_import_fields import TAG_COLORS
    from apps.tags.models import Tag

    title = f"Event: {job.event_name}"[:255]
    tag = Tag.objects.filter(workspace_id=job.workspace_id, title__iexact=title).first()
    if tag is None:
        tag = Tag.objects.create(
            workspace_id=job.workspace_id,
            title=title,
            color=TAG_COLORS[sum(map(ord, title.lower())) % len(TAG_COLORS)],
            created_by=job.created_by,
        )
    return {"tag_id": str(tag.tag_id), "title": tag.title, "color": tag.color}


def existing_lead(workspace_id, person: dict) -> Lead | None:
    handle = (person.get("handle") or "").strip()
    if not handle:
        return None
    return (
        Lead.objects.filter(workspace_id=workspace_id, linkedin_url__icontains=f"/in/{handle}")
        .order_by("captured_at")
        .first()
    )


def _split_name(name: str) -> tuple[str, str]:
    parts = (name or "").strip().split()
    if not parts:
        return "", ""
    return parts[0], " ".join(parts[1:])


def apollo_match(workspace_id, person: dict) -> dict | None:
    """People Match by LinkedIn URL (+ name). Raises ApolloUnavailable.

    person: {name, profile_url} (an event person or a campaign lead preview).
    """
    first, last = _split_name(person.get("name") or "")
    params = {"linkedin_url": person.get("profile_url") or person.get("linkedin_url")}
    if first:
        params["first_name"] = first
    if last:
        params["last_name"] = last
    # Product-billed feature: the flat prospect rate is charged, not vendor cost.
    with credits_scope(workspace_id=workspace_id, feature="lead_enrich"):
        match, status = ApolloService.match_person_params(**params)
    if apollo_sourcing.is_billing_block(status, ApolloService.last_error_code()):
        raise apollo_sourcing.ApolloUnavailable(
            "Apollo has paused prospecting until a payment issue on the Apollo account is resolved.",
            status=status,
            billing=True,
        )
    if status in (401, 403, 429) or status >= 500:
        raise apollo_sourcing.ApolloUnavailable(f"Apollo lookup failed (status {status}).", status=status)
    return match or None


def add_tag(lead: Lead, tag: dict) -> None:
    from apps.leads.services.csv_import import _merged_tags

    merged = _merged_tags(lead.tags, [tag])
    if merged != (lead.tags or []):
        lead.tags = merged
        lead.save(update_fields=["tags", "updated_at"])


def _record(person: dict, *, status: str, lead: Lead | None = None) -> None:
    person["status"] = status
    if lead is not None:
        person["lead_id"] = str(lead.id)
        person["email"] = lead.email or ""
        person["title"] = lead.job_title or ""
        person["company"] = lead.company or ""


def run_add_prospects(job_id: str) -> EventProspectJob | None:
    return _guarded(job_id, Status.ADDING, _run_add)


def _run_add(job: EventProspectJob) -> EventProspectJob:
    workspace_id = job.workspace_id
    queue = [p for p in job.people if p.get("status") == "queued"]
    total = len(queue)
    tag = event_tag(job)
    found_via = {"event_prospect_job_id": str(job.id), "event_name": job.event_name}
    _set_step(job, "enrich", "running", f"0 of {total}")
    _set_step(job, "save", "running", f"{job.prospects_added} added")

    out_of_credits = False
    for index, person in enumerate(queue, start=1):
        existing = existing_lead(workspace_id, person)
        if existing is not None:
            add_tag(existing, tag)
            _record(person, status="existing", lead=existing)
        elif out_of_credits:
            _record(person, status="no_credits")
        else:
            try:
                reservation = credits.reserve(
                    workspace_id, credits.ACTION_PROSPECT_UNLOCK, reference=person["profile_url"][:200]
                )
            except credits.InsufficientCredits:
                out_of_credits = True
                reservation = None
                _record(person, status="no_credits")
            if reservation is not None:
                try:
                    match = apollo_match(workspace_id, person)
                except apollo_sourcing.ApolloUnavailable as exc:
                    credits.release(reservation)
                    _set_step(job, "enrich", "failed", str(exc))
                    _set_step(job, "save", "failed", f"{job.prospects_added} added before Apollo stopped")
                    raise EventProspectError(str(exc)) from exc
                if not match:
                    credits.release(reservation)
                    _record(person, status="not_found")
                else:
                    account = apollo_sourcing.upsert_account(workspace_id, match.get("organization") or {})
                    lead = apollo_sourcing.upsert_lead(
                        workspace_id,
                        match,
                        account=account,
                        user=job.created_by,
                        source="event_linkedin",
                        tags=[tag],
                        raw_extra={"event_linkedin": {**found_via, "hashtag": person["hashtag"], "post_url": person["post_url"]}},
                        linkedin_url=person["profile_url"],
                    )
                    credits.confirm(reservation, user_id=job.created_by_id)
                    job.prospects_added += 1
                    _record(person, status="added", lead=lead)
        job.save(update_fields=["people", "prospects_added"])
        _set_step(job, "enrich", "running", f"{index} of {total}")
        _set_step(job, "save", "running", f"{job.prospects_added} added")

    counts = {s: sum(1 for p in queue if p["status"] == s) for s in ("added", "existing", "not_found", "no_credits")}
    _set_step(
        job,
        "enrich",
        "done",
        ", ".join(
            part
            for part in (
                f"{counts['added']} matched",
                f"{counts['existing']} already prospects" if counts["existing"] else "",
                f"{counts['not_found']} not in Apollo" if counts["not_found"] else "",
                f"{counts['no_credits']} skipped, out of credits" if counts["no_credits"] else "",
            )
            if part
        ),
    )
    _set_step(job, "save", "done", f"{job.prospects_added} prospects from this event")
    return _finish(job, Status.DONE)
