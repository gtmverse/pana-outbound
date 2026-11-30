"""
Nearby ICP prospect suggestions: Apollo people search on the event's ICP profile
and location, unlocked one by one through Apollo People Match.

Search uses no Apollo credits and returns no contact details. Unlocking a
suggestion is a normal People Match (credits apply), and only an unlocked
suggestion can be saved as a lead.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.events.services.event_icp import EffectiveICP, resolve_effective_icp
from apps.integrations.services.apollo_mapping import (
    build_person_enrichment_fields,
    parse_employee_count,
)
from apps.integrations.services.apollo_service import ApolloService
from apps.leads.models import Lead
from apps.leads.services.enrichment import apollo_reveal_params_for_workspace
from apps.pre_event_signals.models import ProspectSuggestion

logger = logging.getLogger(__name__)

DEFAULT_MAX_RESULTS = 50
MAX_RESULTS_LIMIT = 100
# Below this many city matches, the search widens to the event's country.
MIN_CITY_RESULTS = 10
# Apollo rejects more than 100 titles (included + excluded) in one search.
MAX_SEARCH_TITLES = 99

# ICP profile seniority options → Apollo person_seniorities values.
SENIORITY_TO_APOLLO = {
    "owner": ["owner"],
    "founder": ["founder"],
    "c-level": ["c_suite"],
    "svp": ["vp"],
    "vp": ["vp"],
    "director": ["director", "head"],
    "manager": ["manager"],
    "individual contributor": ["senior", "entry"],
}

# ICP profile industry options → Apollo industry names (lowercase). Other values
# are passed through lowercased; a search that finds nothing drops the filter.
INDUSTRY_TO_APOLLO = {
    "managed it services": ["information technology & services"],
    "cybersecurity": ["computer & network security"],
    "b2b software": ["computer software"],
    "manufacturing": ["machinery", "industrial automation", "electrical/electronic manufacturing"],
    "financial services": ["financial services"],
    "healthcare": ["hospital & health care"],
    "retail": ["retail"],
    "logistics": ["logistics & supply chain"],
    "education": ["education management"],
    "professional services": ["management consulting"],
}

# Filters dropped, in order, when a search returns nobody.
RELAXABLE_FILTERS = (
    "currently_using_any_of_technology_uids",
    "organization_industries",
    "revenue_range",
    "organization_num_employees_ranges",
)


class SuggestionError(Exception):
    """A request the user can fix (missing ICP, missing location, Apollo down)."""

    def __init__(self, message: str, *, code: str = "invalid", status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


@dataclass
class SearchPlan:
    filters: dict[str, Any]
    city_location: str = ""
    country_location: str = ""
    relaxed: list[str] = field(default_factory=list)


def _location(*parts: str) -> str:
    return ", ".join(p.strip() for p in parts if p and p.strip()).lower()


def _seniorities(effective: EffectiveICP) -> list[str]:
    out: list[str] = []
    for level in effective.target_seniority or []:
        for value in SENIORITY_TO_APOLLO.get(str(level).strip().lower(), []):
            if value not in out:
                out.append(value)
    return out


def _industries(effective: EffectiveICP) -> list[str]:
    values = list(effective.target_industry_verticals or [])
    if effective.primary_industry:
        values.append(effective.primary_industry)
    out: list[str] = []
    for value in values:
        key = str(value).strip().lower()
        if not key:
            continue
        for name in INDUSTRY_TO_APOLLO.get(key, [key]):
            if name not in out:
                out.append(name)
    return out


def _employee_range(effective: EffectiveICP) -> list[str]:
    size = effective.company_size_range or {}
    lo, hi = size.get("min"), size.get("max")
    if lo is None and hi is None:
        return []
    return [f"{int(lo or 1)},{int(hi) if hi is not None else ''}"]


def _revenue_range(effective: EffectiveICP) -> dict[str, int]:
    revenue = effective.revenue_range_musd or {}
    out = {}
    if revenue.get("min") is not None:
        out["min"] = int(float(revenue["min"]) * 1_000_000)
    if revenue.get("max") is not None:
        out["max"] = int(float(revenue["max"]) * 1_000_000)
    return out


def _technologies(effective: EffectiveICP) -> list[str]:
    return [
        str(t).strip().lower().replace(" ", "_")
        for t in effective.target_technologies or []
        if str(t).strip()
    ]


def build_search_plan(event, workspace) -> SearchPlan:
    """Apollo filters for the event's ICP, located at the event."""
    effective = resolve_effective_icp(workspace, event)
    titles = list(effective.target_job_titles or [])[:MAX_SEARCH_TITLES]
    seniorities = _seniorities(effective)
    if not titles and not seniorities:
        raise SuggestionError(
            "Add job titles or seniority levels to the event's ICP profile first.",
            code="icp_missing",
        )

    city = (event.city or "").strip()
    country = (event.country or "").strip()
    if not city and not country:
        raise SuggestionError(
            "Add the event's city or country to find people near it.",
            code="location_missing",
        )

    filters: dict[str, Any] = {
        "person_titles": titles,
        "include_similar_titles": bool(titles),
        "person_seniorities": seniorities,
        "organization_industries": _industries(effective),
        "organization_num_employees_ranges": _employee_range(effective),
        "revenue_range": _revenue_range(effective),
        "currently_using_any_of_technology_uids": _technologies(effective),
    }
    return SearchPlan(
        filters={k: v for k, v in filters.items() if v not in (None, "", [], {})},
        city_location=_location(city, event.state or "", country) if city else "",
        country_location=_location(country) if country else "",
    )


def _search(filters: dict[str, Any], location: str, per_page: int) -> tuple[list[dict], int]:
    data, status = ApolloService.search_people(
        {**filters, "person_locations": [location]},
        per_page=per_page,
    )
    if data is None:
        if status == 401:
            raise SuggestionError(
                "Nearby ICP search is not available right now.",
                code="apollo_unavailable",
                status=503,
            )
        if status == 403:
            raise SuggestionError(
                "Nearby ICP search is not enabled for this account yet.",
                code="apollo_forbidden",
                status=503,
            )
        if status == 429:
            raise SuggestionError(
                "Too many searches right now. Try again in a few minutes.",
                code="apollo_rate_limited",
                status=503,
            )
        raise SuggestionError(
            "Nearby ICP search failed. Try again later.",
            code="apollo_error",
            status=502,
        )
    return data["people"], int(data.get("total_entries") or 0)


def _search_with_relaxing(
    plan: SearchPlan, location: str, per_page: int
) -> tuple[list[dict], int]:
    people, total = _search(plan.filters, location, per_page)
    for key in RELAXABLE_FILTERS:
        if people:
            break
        if key not in plan.filters:
            continue
        plan.filters.pop(key)
        plan.relaxed.append(key)
        people, total = _search(plan.filters, location, per_page)
    return people, total


def _suggestion_fields(person: dict, scope: str) -> dict[str, Any]:
    org = person.get("organization") or {}
    return {
        "search_scope": scope,
        "first_name": (person.get("first_name") or "")[:150],
        "last_name_hint": (person.get("last_name_obfuscated") or "")[:150],
        "title": (person.get("title") or "")[:255],
        "company": (org.get("name") or "")[:255],
        "has_email": bool(person.get("has_email")),
        "has_direct_phone": str(person.get("has_direct_phone") or "")[:32],
        "raw": person,
    }


def refresh_nearby_suggestions(
    event, workspace, user=None, *, max_results: int = DEFAULT_MAX_RESULTS
) -> dict[str, Any]:
    """
    Search Apollo for ICP people near the event and store new suggestions.
    Existing suggestions keep their status; dismissed ones are not re-added.
    """
    per_page = max(1, min(int(max_results), MAX_RESULTS_LIMIT))
    plan = build_search_plan(event, workspace)

    scope = ""
    people: list[dict] = []
    total = 0
    if plan.city_location:
        people, total = _search_with_relaxing(plan, plan.city_location, per_page)
        scope = ProspectSuggestion.SearchScope.CITY
    if len(people) < MIN_CITY_RESULTS and plan.country_location:
        country_people, country_total = _search_with_relaxing(
            plan, plan.country_location, per_page
        )
        if len(country_people) > len(people):
            people, total = country_people, country_total
            scope = ProspectSuggestion.SearchScope.COUNTRY

    existing = {
        s.apollo_person_id: s
        for s in ProspectSuggestion.objects.filter(
            event=event,
            apollo_person_id__in=[str(p.get("id")) for p in people if p.get("id")],
        )
    }
    created = updated = 0
    with transaction.atomic():
        for person in people:
            apollo_id = str(person.get("id") or "").strip()
            if not apollo_id:
                continue
            fields = _suggestion_fields(person, scope)
            current = existing.get(apollo_id)
            if current is None:
                suggestion = ProspectSuggestion(
                    event=event,
                    workspace=workspace,
                    apollo_person_id=apollo_id,
                    created_by=user if getattr(user, "is_authenticated", False) else None,
                    **fields,
                )
                score_suggestion(suggestion, event, workspace)
                suggestion.save()
                created += 1
            elif current.status == ProspectSuggestion.Status.SUGGESTED:
                for key, value in fields.items():
                    setattr(current, key, value)
                score_suggestion(current, event, workspace)
                current.save(
                    update_fields=[*fields.keys(), "icp_score", "icp_score_breakdown", "updated_at"]
                )
                updated += 1

    return {
        "created": created,
        "updated": updated,
        "found": len(people),
        "total_available": total,
        "search_scope": scope,
        "location": plan.city_location if scope == "city" else plan.country_location,
        "relaxed_filters": plan.relaxed,
    }


def _scoring_context(suggestion: ProspectSuggestion, workspace, event=None):
    from apps.leads.services.lead_scoring import ScoringContext

    data = suggestion.enrichment_data or {}
    # The search was filtered to the event's city or country, so before unlock
    # that is the person's known location.
    searched_city = ""
    searched_country = ""
    if event is not None and not suggestion.city and not suggestion.country:
        searched_country = event.country or ""
        if suggestion.search_scope == ProspectSuggestion.SearchScope.CITY:
            searched_city = event.city or ""
    preferred_regions: list[str] = []
    try:
        preferred_regions = list(workspace.icp_config.preferred_regions or [])
    except Exception:
        preferred_regions = []
    return ScoringContext(
        job_title=data.get("job_title") or suggestion.title,
        headline=suggestion.title,
        company=data.get("company") or suggestion.company,
        industry=data.get("industry") or "",
        employee_count=parse_employee_count(data.get("employee_count")),
        company_size=data.get("company_size") or None,
        annual_revenue=data.get("annual_revenue") or None,
        city=data.get("city") or suggestion.city or searched_city,
        country=data.get("country") or suggestion.country or searched_country,
        tech_stack=", ".join(data.get("technologies") or [])
        if isinstance(data.get("technologies"), list)
        else str(data.get("technologies") or ""),
        preferred_regions=preferred_regions,
    )


def score_suggestion(suggestion: ProspectSuggestion, event, workspace) -> None:
    from apps.leads.services.lead_scoring import compute_icp_match_score

    score, breakdown = compute_icp_match_score(
        _scoring_context(suggestion, workspace, event), workspace=workspace, event=event
    )
    # Search results only carry a title and company name; until the person is
    # unlocked, show the estimate so they can be compared with each other.
    estimated = breakdown.get("estimated")
    unknown = (breakdown.get("coverage") or {}).get("unknown")
    if suggestion.status == ProspectSuggestion.Status.SUGGESTED and estimated is not None and unknown:
        score = estimated
        breakdown["score_basis"] = "estimate"
    else:
        breakdown["score_basis"] = "full"
    suggestion.icp_score = score
    suggestion.icp_score_breakdown = breakdown


def rescore_event_suggestions(event) -> int:
    """Rescore an event's suggestions, e.g. after its ICP changed. Returns the count."""
    count = 0
    qs = ProspectSuggestion.objects.filter(event=event).exclude(
        status=ProspectSuggestion.Status.DISMISSED
    ).select_related("workspace")
    for suggestion in qs.iterator(chunk_size=200):
        score_suggestion(suggestion, event, suggestion.workspace)
        suggestion.save(update_fields=["icp_score", "icp_score_breakdown", "updated_at"])
        count += 1
    return count


def _existing_event_lead(event, workspace, *, email: str, linkedin_url: str):
    qs = Lead.objects.filter(event=event, workspace=workspace)
    if email:
        lead = qs.filter(email__iexact=email).first()
        if lead:
            return lead
    if linkedin_url:
        return qs.filter(linkedin_url=linkedin_url).first()
    return None


def unlock_suggestion(suggestion: ProspectSuggestion, event, workspace) -> ProspectSuggestion:
    """Reveal the person through Apollo People Match by Apollo id (uses credits)."""
    if suggestion.status == ProspectSuggestion.Status.DISMISSED:
        raise SuggestionError("Dismissed suggestions cannot be unlocked.")
    if suggestion.status in (
        ProspectSuggestion.Status.UNLOCKED,
        ProspectSuggestion.Status.LEAD,
    ):
        return suggestion

    from apps.billing.services.credits.context import credits_scope
    from apps.pre_event_signals.services.signal_enrichment import (
        _needs_org_enrich,
        _supplement_with_org_enrich,
    )

    reveal = apollo_reveal_params_for_workspace(workspace, include_phone=False)
    with credits_scope(
        workspace_id=workspace.id,
        feature="prospect_suggestion_enrich",
        reference_type="prospect_suggestion",
        reference_id=str(suggestion.id),
    ):
        person_data, status = ApolloService.match_person_params(
            id=suggestion.apollo_person_id,
            reveal_personal_emails=reveal.get("reveal_personal_emails"),
        )
        if not person_data:
            suggestion.enrichment_data = {
                "status": "failed",
                "reason": "person_not_found",
                "apollo_status": status,
                "at": timezone.now().isoformat(),
            }
            suggestion.save(update_fields=["enrichment_data", "updated_at"])
            raise SuggestionError(
                "We could not unlock this person.",
                code="unlock_failed",
                status=502,
            )
        fields = build_person_enrichment_fields(person_data)
        if _needs_org_enrich(fields):
            fields = _supplement_with_org_enrich(fields)

    full_name = (
        (person_data.get("name") or "").strip()
        or f"{person_data.get('first_name') or ''} {person_data.get('last_name') or ''}".strip()
    )
    suggestion.full_name = full_name[:255]
    suggestion.title = (fields.get("job_title") or suggestion.title)[:255]
    suggestion.company = (fields.get("company") or suggestion.company)[:255]
    suggestion.email = (fields.get("email") or "")[:254]
    suggestion.phone = (fields.get("phone") or "")[:50]
    suggestion.linkedin_url = (fields.get("linkedin_url") or "")[:1000]
    suggestion.photo_url = (fields.get("photo_url") or "")[:1000]
    suggestion.city = (fields.get("city") or "")[:100]
    suggestion.country = (fields.get("country") or "")[:100]
    suggestion.enrichment_data = {
        "status": "completed",
        "apollo_status": status,
        "at": timezone.now().isoformat(),
        **fields,
    }
    suggestion.status = ProspectSuggestion.Status.UNLOCKED
    score_suggestion(suggestion, event, workspace)

    existing = _existing_event_lead(
        event, workspace, email=suggestion.email, linkedin_url=suggestion.linkedin_url
    )
    if existing is not None:
        suggestion.lead = existing
        suggestion.person_id = existing.person_id
        suggestion.status = ProspectSuggestion.Status.LEAD
    suggestion.save()
    return suggestion


def _split_name(full_name: str) -> tuple[str, str]:
    parts = (full_name or "").strip().split(" ", 1)
    return (parts[0] if parts else "Unknown"), (parts[1] if len(parts) > 1 else "")


def convert_suggestion_to_lead(
    suggestion: ProspectSuggestion, event, workspace, user
) -> tuple[Lead, bool]:
    """Create the event lead for an unlocked suggestion. Returns (lead, created)."""
    if suggestion.lead_id:
        return suggestion.lead, False
    if suggestion.status != ProspectSuggestion.Status.UNLOCKED:
        raise SuggestionError("Unlock the suggestion before saving it as a lead.")

    from apps.leads.services.lead_scoring import recompute_and_persist_lead_scores
    from apps.leads.services.person_identity import (
        resolve_person_by_linkedin_url,
        resolve_person_for_new_lead,
        sync_person_linkedin_url,
    )

    existing = _existing_event_lead(
        event, workspace, email=suggestion.email, linkedin_url=suggestion.linkedin_url
    )
    if existing is not None:
        suggestion.lead = existing
        suggestion.person_id = existing.person_id
        suggestion.status = ProspectSuggestion.Status.LEAD
        suggestion.save(update_fields=["lead", "person", "status", "updated_at"])
        return existing, False

    data = suggestion.enrichment_data or {}
    name = suggestion.full_name or suggestion.display_name
    first_name, last_name = _split_name(name)

    person = None
    if suggestion.linkedin_url:
        person = resolve_person_by_linkedin_url(suggestion.linkedin_url, workspace=workspace)
    if person is None:
        person = resolve_person_for_new_lead(
            email=suggestion.email,
            first_name=first_name,
            last_name=last_name,
            display_name=name,
            company=suggestion.company,
            job_title=suggestion.title,
            phone=suggestion.phone,
        )

    with transaction.atomic():
        lead = Lead.objects.create(
            workspace=workspace,
            event=event,
            person=person,
            event_name=event.name,
            event_date=event.start_date,
            first_name=first_name,
            last_name=last_name,
            display_name=name,
            job_title=suggestion.title[:150],
            email=suggestion.email or None,
            phone=suggestion.phone or None,
            company=suggestion.company,
            website=(data.get("website") or "")[:255],
            industry=(data.get("industry") or "")[:100],
            city=suggestion.city,
            country=suggestion.country,
            company_size=data.get("company_size") or None,
            annual_revenue=data.get("annual_revenue") or None,
            employee_count=parse_employee_count(data.get("employee_count")),
            linkedin_url=suggestion.linkedin_url,
            # Own source so reports can count these separately. Like pre-event
            # signal leads it is not attendance evidence, gets no customer email
            # and stays a Contact in the lifecycle.
            source="nearby_icp",
            captured_by=user,
            workspace_assignment_source="explicit",
            event_interest_level="cold",
            notes=(
                "Suggested as an ICP match near the event "
                f"({suggestion.get_search_scope_display() or 'event location'}). "
                "No signal shows they are attending."
            ),
            raw_payload={
                "prospect_suggestion_id": str(suggestion.id),
                "prospect_suggestion_source": suggestion.source,
                "apollo_person_id": suggestion.apollo_person_id,
                "enrichment": data,
            },
        )
        if lead.linkedin_url:
            sync_person_linkedin_url(person, lead.linkedin_url)
        suggestion.lead = lead
        suggestion.person = person
        suggestion.status = ProspectSuggestion.Status.LEAD
        suggestion.save(update_fields=["lead", "person", "status", "updated_at"])

    recompute_and_persist_lead_scores(lead, workspace=workspace, event=event)
    return lead, True


def dismiss_suggestion(suggestion: ProspectSuggestion) -> ProspectSuggestion:
    if suggestion.status == ProspectSuggestion.Status.LEAD:
        raise SuggestionError("This suggestion is already a lead.")
    suggestion.status = ProspectSuggestion.Status.DISMISSED
    suggestion.save(update_fields=["status", "updated_at"])
    return suggestion
