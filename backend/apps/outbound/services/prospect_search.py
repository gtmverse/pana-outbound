"""Free-text prospect search: describe who you want, see who matches.

1. plan(): AI turns the words into Apollo filters, website checks and notes
   (what could not be applied exactly).
2. search(): one page of the free Apollo People Search (masked, no emails).
3. check_domain() / check_sites(): read a company's website and answer the
   website checks. Answers are cached per domain + checks, so a segment made
   from the search reuses them when Scout sources the same companies.
"""

from __future__ import annotations

import hashlib
import json
import logging
from concurrent.futures import ThreadPoolExecutor

import requests
from django.core.cache import cache

from apps.outbound.models import ICP, CompanyProfile
from apps.outbound.services import ai, apollo_sourcing

logger = logging.getLogger(__name__)

MAX_TEXT = 1000
MAX_SITE_CHECKS = 3
MAX_CHECK_LEN = 200
MAX_DOMAINS_PER_BATCH = 10
SITE_CHARS = 12000
SITE_CACHE_SECONDS = 60 * 60 * 24 * 14
# An unreadable site may only be down for a while; try it again sooner.
UNREADABLE_CACHE_SECONDS = 60 * 60 * 6

FILTER_KEYS = (*apollo_sourcing.SEARCH_KEYS, "organization_industries", "technologies")

MATCH, NO_MATCH, UNKNOWN = "match", "no_match", "unknown"


# ------------------------------------------------------------------ plan


def _str_list(value, *, limit: int = 25, max_len: int = 200) -> list[str]:
    if not isinstance(value, list):
        return []
    out: list[str] = []
    for item in value:
        text = str(item or "").strip()[:max_len]
        if text and text not in out:
            out.append(text)
    return out[:limit]


def clean_plan(raw: dict) -> dict:
    """A plan sent back by the client (possibly edited), reduced to known fields."""
    raw = raw if isinstance(raw, dict) else {}
    filters = raw.get("filters") if isinstance(raw.get("filters"), dict) else {}
    persona = raw.get("persona") if isinstance(raw.get("persona"), dict) else {}
    exclusions = raw.get("exclusions") if isinstance(raw.get("exclusions"), dict) else {}
    try:
        fit = max(0, min(100, int(raw.get("fit_score") or 0)))
    except (TypeError, ValueError):
        fit = 0
    return {
        "name": str(raw.get("name") or "").strip()[:255],
        "description": str(raw.get("description") or "").strip()[:1000],
        "filters": {k: _str_list(filters.get(k)) for k in FILTER_KEYS if filters.get(k)},
        "persona": {
            "pains": _str_list(persona.get("pains"), limit=10, max_len=300),
            "angle": str(persona.get("angle") or "")[:500],
        },
        "exclusions": {
            "domains": _str_list(exclusions.get("domains"), limit=200),
            "company_names": _str_list(exclusions.get("company_names"), limit=200),
        },
        "fit_score": fit,
        "site_checks": _str_list(raw.get("site_checks"), limit=MAX_SITE_CHECKS, max_len=MAX_CHECK_LEN),
        "notes": _str_list(raw.get("notes"), limit=6, max_len=300),
    }


def plan(workspace_id, text: str) -> dict:
    """AI plan for a free-text request. Raises ai.AIError."""
    profile = CompanyProfile.objects.filter(workspace_id=workspace_id).first()
    summary = f"{profile.company_name}: {profile.offering}" if profile and profile.offering else ""
    draft = ai.plan_prospect_search(text.strip()[:MAX_TEXT], summary)
    result = clean_plan(draft.model_dump())
    if profile and profile.website_url:
        own = apollo_sourcing._domain(profile.website_url)
        if own and own not in result["exclusions"]["domains"]:
            result["exclusions"]["domains"].append(own)
    return result


# ---------------------------------------------------------------- search


def _row(person: dict) -> dict:
    org = person.get("organization") or {}
    return {
        "id": str(person.get("id") or ""),
        "first_name": person.get("first_name") or "",
        "last_name": person.get("last_name_obfuscated") or person.get("last_name") or "",
        "title": person.get("title") or "",
        "seniority": person.get("seniority") or "",
        "company": org.get("name") or "",
        "domain": apollo_sourcing._domain(org.get("primary_domain") or org.get("website_url") or ""),
        "industry": org.get("industry") or "",
        "employees": org.get("estimated_num_employees") or None,
        "location": ", ".join(p for p in (person.get("city"), person.get("state"), person.get("country")) if p),
    }


def search(workspace_id, search_plan: dict, *, page: int = 1, per_page: int = 25) -> dict:
    """One page of matching people (free). Raises apollo_sourcing.ApolloUnavailable."""
    # Unsaved: the search reads the filters only and never writes this row.
    icp = ICP(workspace_id=workspace_id, filters=search_plan["filters"], exclusions=search_plan["exclusions"])
    data = apollo_sourcing.search_page(icp, page=page, per_page=per_page)
    total = int(data.get("total_entries") or 0)
    people = [
        _row(p) for p in data.get("people") or []
        if p.get("id") and not apollo_sourcing.is_excluded(icp, p)
    ]
    return {
        "total": total,
        "page": page,
        "per_page": per_page,
        "has_more": page * per_page < total and page < 500,
        "people": people,
    }


# ----------------------------------------------------------- site checks


def site_checks_of(icp: ICP | None) -> list[str]:
    if icp is None:
        return []
    return _str_list((icp.filters or {}).get("site_checks"), limit=MAX_SITE_CHECKS, max_len=MAX_CHECK_LEN)


def _cache_key(domain: str, checks: list[str]) -> str:
    digest = hashlib.sha1(json.dumps([domain, checks]).encode()).hexdigest()
    return f"outbound:sitecheck:{digest}"


def cached_check(domain: str, checks: list[str]) -> dict | None:
    return cache.get(_cache_key(domain, checks))


def site_text(domain: str) -> str:
    """Homepage plus up to two key pages (pricing, product...), as plain text."""
    from apps.outbound.services import sandbox, website

    if sandbox.apollo_enabled() and domain.endswith(".test"):
        # Sandbox companies have no real website; give the fake checker a page.
        return f"[Page] https://{domain}\n{domain} homepage (sandbox)."

    start = website.normalize_url(domain)
    if website.block_reason(start):
        return ""
    try:
        home = website._get(start)
    except requests.RequestException:
        return ""
    if not home:
        return ""
    sections = [f"[Page] {start}\n{website.html_to_text(home)[:6000]}"]
    for link in website._same_site_links(home, start)[:2]:
        try:
            html = website._get(link)
        except requests.RequestException:
            continue
        if html:
            sections.append(f"[Page] {link}\n{website.html_to_text(html)[:3000]}")
    return "\n\n".join(sections)[:SITE_CHARS]


def _verdict(results: list[dict]) -> str:
    answers = [r["answer"] for r in results]
    if answers and all(a == "yes" for a in answers):
        return MATCH
    if any(a == "no" for a in answers):
        return NO_MATCH
    return UNKNOWN


def check_domain(domain: str, checks: list[str]) -> tuple[dict, bool]:
    """(result, fresh). fresh is True only when the site was read and checked
    just now (what a site check is charged for); False for a cached answer or
    a site that couldn't be read.

    result: {"domain", "status": match|no_match|unknown, "results": [...], "reason"}.
    """
    domain = apollo_sourcing._domain(domain)
    if not domain or not checks:
        return {"domain": domain, "status": UNKNOWN, "results": [], "reason": "No website on record."}, False
    hit = cached_check(domain, checks)
    if hit is not None:
        return hit, False
    text = site_text(domain)
    if not text:
        result = {"domain": domain, "status": UNKNOWN, "results": [], "reason": "Couldn't read their website."}
        cache.set(_cache_key(domain, checks), result, UNREADABLE_CACHE_SECONDS)
        return result, False
    try:
        answers = [r.model_dump() for r in ai.check_site(domain, text, checks)]
    except ai.AIError as exc:
        # Not cached and not charged: a later try may work.
        return {"domain": domain, "status": UNKNOWN, "results": [], "reason": str(exc)}, False
    result = {"domain": domain, "status": _verdict(answers), "results": answers, "reason": ""}
    cache.set(_cache_key(domain, checks), result, SITE_CACHE_SECONDS)
    return result, True


def check_sites(domains: list[str], checks: list[str]) -> tuple[list[dict], int]:
    """Check up to MAX_DOMAINS_PER_BATCH sites in parallel. Returns (results, fresh_count)."""
    unique: list[str] = []
    for d in domains:
        host = apollo_sourcing._domain(d)
        if host and host not in unique:
            unique.append(host)
    unique = unique[:MAX_DOMAINS_PER_BATCH]
    if not unique:
        return [], 0
    with ThreadPoolExecutor(max_workers=5) as pool:
        pairs = list(pool.map(lambda d: check_domain(d, checks), unique))
    return [r for r, _ in pairs], sum(1 for _, fresh in pairs if fresh)


def failed_reason(result: dict) -> str:
    """Why a prospect is skipped by the website checks, for the segment's list."""
    if result.get("status") == NO_MATCH:
        failed = next((r["check"] for r in result.get("results") or [] if r.get("answer") == "no"), "")
        return f"Website check failed: {failed}"[:500] if failed else "Website check failed."
    return f"Website check unclear: {result.get('reason') or 'couldn’t confirm on their website.'}"[:500]
