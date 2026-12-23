"""Find and unlock prospects through the platform Apollo account.

- Search is free (masked rows, no emails) and drives previews and paging.
- Unlocking a person (People Match by id) costs Apollo credits; results are
  cached platform-wide so the same person is never paid for twice.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from urllib.parse import urlparse

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.billing.services.credits.context import credits_scope
from apps.integrations.services.apollo_service import ApolloService
from apps.leads.models import Lead
from apps.outbound.models import Account, ApolloPersonCache, ICP

logger = logging.getLogger(__name__)

SEARCH_KEYS = (
    "person_titles",
    "person_seniorities",
    "person_locations",
    "organization_num_employees_ranges",
    "organization_locations",
    "q_organization_keyword_tags",
)
VALID_EMAIL_STATUSES = {"verified"}
# Ask People Search only for people Apollo has a verified email for, so no
# credits go on unlocking someone the team can't email.
SEARCH_EMAIL_STATUSES = ["verified"]


class ApolloUnavailable(Exception):
    """Apollo could not answer.

    `forbidden`: the key itself is not allowed (401/403).
    `billing`: Apollo paused prospecting on the account (payment issue).
    """

    def __init__(self, message: str = "", *, status: int | None = None, billing: bool = False):
        super().__init__(message)
        self.status = status
        self.billing = billing
        self.forbidden = status in (401, 403) and not billing


def is_billing_block(status: int, code: str) -> bool:
    """Apollo refuses because of the Apollo account's billing, not this person."""
    return status == 402 or (code or "").upper().startswith("BILLING")


def search_filters(icp: ICP) -> dict:
    """ICP filters -> Apollo People Search params."""
    raw = icp.filters or {}
    params = {k: list(raw.get(k) or []) for k in SEARCH_KEYS if raw.get(k)}
    # People Search has no free-text industry filter; industries become keywords.
    industries = [i for i in (raw.get("organization_industries") or []) if i]
    if industries:
        params["q_organization_keyword_tags"] = list(
            dict.fromkeys([*params.get("q_organization_keyword_tags", []), *industries])
        )
    params["contact_email_status"] = list(SEARCH_EMAIL_STATUSES)
    return params


def has_no_email(person: dict) -> bool:
    """Search result Apollo marks as having no verified email (free to check)."""
    return person.get("has_email") is False


def _search(icp: ICP, *, page: int, per_page: int) -> dict:
    from apps.outbound.services import sandbox

    if sandbox.apollo_enabled():
        # Sandbox people all have verified emails; leave the email filter out so
        # their generated ids (derived from the filters) stay the same.
        filters = {k: v for k, v in search_filters(icp).items() if k != "contact_email_status"}
        return sandbox.search_people(filters, page=page, per_page=per_page)
    data, status = ApolloService.search_people(search_filters(icp), page=page, per_page=per_page)
    if data is None:
        if is_billing_block(status, ApolloService.last_error_code()):
            raise ApolloUnavailable(
                "Apollo has paused prospecting until a payment issue on the Apollo account is resolved.",
                status=status,
                billing=True,
            )
        raise ApolloUnavailable(f"Apollo search failed (status {status}).", status=status)
    return data


def search_page(icp: ICP, *, page: int = 1, per_page: int = 25) -> dict:
    """One page of masked search results; reads the ICP's filters only (never saves it)."""
    return _search(icp, page=page, per_page=per_page)


def preview(icp: ICP, *, sample_size: int = 5) -> dict:
    """Free count + a masked sample. Stores the count on the ICP."""
    data = _search(icp, page=1, per_page=sample_size)
    total = int(data.get("total_entries") or 0)
    icp.estimated_total = total
    icp.save(update_fields=["estimated_total", "updated_at"])
    sample = []
    for person in data.get("people") or []:
        org = person.get("organization") or {}
        sample.append({
            "first_name": person.get("first_name") or "",
            "last_name": person.get("last_name_obfuscated") or person.get("last_name") or "",
            "title": person.get("title") or "",
            "company": org.get("name") or "",
            "location": ", ".join(p for p in (person.get("city"), person.get("country")) if p),
        })
    return {"total": total, "sample": sample}


def fetch_next_page(icp: ICP, *, per_page: int = 25) -> list[dict]:
    """Next page of masked search results; advances the ICP cursor."""
    if icp.is_exhausted:
        return []
    data = _search(icp, page=icp.apollo_next_page, per_page=per_page)
    people = data.get("people") or []
    total = int(data.get("total_entries") or 0)
    icp.apollo_next_page += 1
    icp.estimated_total = total
    # Apollo stops paging after 500 pages; treat that as the end too.
    if not people or (icp.apollo_next_page - 1) * per_page >= total or icp.apollo_next_page > 500:
        icp.is_exhausted = True
    icp.save(update_fields=["apollo_next_page", "estimated_total", "is_exhausted", "updated_at"])
    return people


def _domain(value: str) -> str:
    raw = (value or "").strip().lower()
    if not raw:
        return ""
    host = urlparse(raw if "://" in raw else f"https://{raw}").hostname or ""
    return host.removeprefix("www.")


def is_excluded(icp: ICP, person: dict) -> bool:
    org = person.get("organization") or {}
    excl = icp.exclusions or {}
    domains = {_domain(d) for d in excl.get("domains") or [] if d}
    names = {str(n).strip().lower() for n in excl.get("company_names") or [] if n}
    org_domain = _domain(org.get("primary_domain") or org.get("website_url") or "")
    if org_domain and org_domain in domains:
        return True
    return bool(names) and (org.get("name") or "").strip().lower() in names


def already_known(workspace_id, apollo_id: str) -> bool:
    """True when this person is already a lead in the workspace (don't pay again)."""
    return Lead.objects.filter(workspace_id=workspace_id, apollo_person_id=apollo_id).exists()


def unlock_person(apollo_id: str, *, workspace_id=None) -> dict | None:
    """Full person record (with email) from cache or Apollo People Match."""
    days = getattr(settings, "OUTBOUND_APOLLO_CACHE_DAYS", 90)
    cached = ApolloPersonCache.objects.filter(
        apollo_id=apollo_id,
        fetched_at__gte=timezone.now() - timedelta(days=days),
    ).first()
    if cached:
        return cached.data
    from apps.outbound.services import sandbox

    if sandbox.apollo_enabled():
        return sandbox.match_person(apollo_id)
    # 'lead_enrich'' is a product-billed feature: the customer pays our flat
    # outbound rate, so the vendor-cost ledger row is skipped.
    with credits_scope(workspace_id=workspace_id, feature="lead_enrich"):
        person, status = ApolloService.match_person_params(id=apollo_id)
    if is_billing_block(status, ApolloService.last_error_code()):
        raise ApolloUnavailable(
            "Apollo has paused prospecting until a payment issue on the Apollo account is resolved.",
            status=status,
            billing=True,
        )
    if status in (401, 403, 429) or status >= 500:
        raise ApolloUnavailable(f"Apollo unlock failed (status {status}).", status=status)
    if not person:
        return None
    ApolloPersonCache.objects.update_or_create(apollo_id=apollo_id, defaults={"data": person})
    return person


def email_status(person: dict) -> str:
    if not (person.get("email") or "").strip():
        return "invalid"
    status = (person.get("email_status") or "").strip().lower()
    if status in VALID_EMAIL_STATUSES:
        return "valid"
    return "risky"


def upsert_account(workspace_id, org: dict) -> Account | None:
    name = (org.get("name") or "").strip()
    if not name:
        return None
    domain = _domain(org.get("primary_domain") or org.get("website_url") or "")
    defaults = {
        "name": name[:255],
        "apollo_organization_id": str(org.get("id") or "")[:64],
        "industry": (org.get("industry") or "")[:255],
        "employee_count": org.get("estimated_num_employees") or None,
        "city": (org.get("city") or "")[:150],
        "state": (org.get("state") or "")[:150],
        "country": (org.get("country") or "")[:150],
        "linkedin_url": (org.get("linkedin_url") or "")[:500],
        "website_url": (org.get("website_url") or "")[:500],
        "technologies": list(org.get("technology_names") or [])[:50],
        "raw": org,
    }
    if domain:
        account, _ = Account.objects.update_or_create(
            workspace_id=workspace_id, domain=domain, defaults=defaults
        )
        return account
    account = Account.objects.filter(workspace_id=workspace_id, name__iexact=name, domain="").first()
    if account:
        return account
    return Account.objects.create(workspace_id=workspace_id, domain="", **defaults)


@transaction.atomic
def upsert_lead(
    workspace_id,
    person: dict,
    *,
    account: Account | None,
    user=None,
    source: str = "autopilot",
    tags: list[dict] | None = None,
    raw_extra: dict | None = None,
    linkedin_url: str = "",
) -> Lead:
    """Create (or update) the workspace lead for an unlocked Apollo person.

    tags: lead tag entries ({tag_id, title, color}) added to new and existing leads.
    raw_extra: merged into a new lead's raw_payload (e.g. where it was found).
    linkedin_url: fallback when Apollo's record has none.
    """
    from apps.leads.services.csv_import import _merged_tags
    from apps.leads.services.lead_dedup import find_duplicate_lead
    from apps.leads.services.lead_merge import update_lead_from_incoming
    from apps.leads.services.lead_status_service import get_default_status_slug
    from apps.leads.services.person_identity import resolve_person_for_new_lead

    org = person.get("organization") or {}
    first = (person.get("first_name") or "").strip()[:150] or "Unknown"
    last = (person.get("last_name") or "").strip()[:150]
    company = (org.get("name") or "").strip()[:150]
    email = (person.get("email") or "").strip().lower() or None
    fields = {
        "first_name": first,
        "last_name": last,
        "display_name": (person.get("name") or f"{first} {last}").strip()[:300],
        "company": company,
        "job_title": (person.get("title") or "")[:150],
        "email": email,
        "linkedin_url": (person.get("linkedin_url") or linkedin_url or "")[:500],
        "profile_image_url": (person.get("photo_url") or "")[:1000],
        "city": (person.get("city") or "")[:100],
        "state": (person.get("state") or "")[:100],
        "country": (person.get("country") or "")[:100],
        "industry": (org.get("industry") or "")[:100],
        "employee_count": org.get("estimated_num_employees") or None,
        "website": (org.get("website_url") or "")[:500],
    }

    from apps.leads.services.local_timezone import resolve as resolve_timezone

    local_tz = resolve_timezone(person.get("time_zone"), person.get("country"))

    existing = Lead.objects.filter(
        workspace_id=workspace_id, apollo_person_id=str(person.get("id"))
    ).first() or find_duplicate_lead(
        workspace_id, name=fields["display_name"], company=company, email=email
    )
    if existing:
        update_lead_from_incoming(existing, fields, user=user, source="apollo")
        changed = []
        if account and not existing.account_id:
            existing.account = account
            changed.append("account")
        if not existing.apollo_person_id:
            existing.apollo_person_id = str(person.get("id") or "")
            changed.append("apollo_person_id")
        existing.email_status = email_status(person)
        changed.append("email_status")
        if local_tz and existing.local_timezone != local_tz:
            existing.local_timezone = local_tz
            changed.append("local_timezone")
        if tags:
            merged = _merged_tags(existing.tags, tags)
            if merged != (existing.tags or []):
                existing.tags = merged
                changed.append("tags")
        existing.save(update_fields=[*changed, "updated_at"])
        return existing

    person_row = resolve_person_for_new_lead(
        email=email or "",
        first_name=first,
        last_name=last,
        display_name=fields["display_name"],
        company=company,
        job_title=fields["job_title"],
    )
    return Lead.objects.create(
        workspace_id=workspace_id,
        workspace_assignment_source="explicit",
        person=person_row,
        account=account,
        apollo_person_id=str(person.get("id") or "")[:64],
        email_status=email_status(person),
        local_timezone=local_tz,
        source=source,
        captured_by=user,
        status=get_default_status_slug(workspace_id),
        location_source="contact" if fields["city"] or fields["country"] else "",
        raw_payload={"apollo": {"id": person.get("id"), "organization_id": org.get("id")}, **(raw_extra or {})},
        tags=list(tags or []),
        **fields,
    )
