"""ICP Match and AI Lead scoring for leads and pre-event signals."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from apps.events.services.event_icp import EffectiveICP, resolve_effective_icp
from apps.integrations.services.apollo_mapping import parse_employee_count

ICP_WEIGHTS = {
    "industry": 20,
    "company_size": 15,
    "geography": 10,
    "department": 15,
    "job_title": 20,
    "decision_role": 10,
    "revenue": 5,
    "tech_stack": 5,
}

AI_WEIGHTS = {
    "icp_match": 0.30,
    "lead_temperature": 0.15,
    "interested_in": 0.10,
    "timeline": 0.10,
    "budget": 0.10,
    "meeting_intent": 0.05,
    "notes_sentiment": 0.05,
    "event_engagement": 0.05,
    "crm_history": 0.05,
    "customer_status": 0.05,
}

SENIORITY_KEYWORDS = [
    "vp",
    "vice president",
    "director",
    "head of",
    "chief",
    "cto",
    "ceo",
    "cmo",
    "coo",
    "founder",
    "owner",
    "president",
    "partner",
    "principal",
]

SIZE_BANDS = {
    "1-10": (1, 10),
    "11-50": (11, 50),
    "51-200": (51, 200),
    "201-500": (201, 500),
    "501-1000": (501, 1000),
    "1001+": (1001, 999999),
}

# ICP profile seniority options → title keywords. Custom values match as typed.
SENIORITY_LEVEL_KEYWORDS = {
    "owner": ["owner"],
    "founder": ["founder"],
    "c-level": ["chief", "ceo", "cto", "cfo", "cmo", "coo", "cio", "ciso", "cro"],
    "svp": ["svp", "senior vice president"],
    "vp": ["vp", "vice president"],
    "director": ["director", "head of"],
    "manager": ["manager"],
}

# Lead.annual_revenue bands in USD millions (upper bound None = open-ended).
REVENUE_BANDS_MUSD = {
    "under_1m": (0, 1),
    "1m_10m": (1, 10),
    "10m_50m": (10, 50),
    "50m_plus": (50, None),
}

COMPANY_SIZE_TO_EMPLOYEES = {
    "startup": (1, 10),
    "smb": (11, 50),
    "mid_market": (51, 500),
    "enterprise": (501, 999999),
}

TEMPERATURE_SCORES = {"hot": 100, "warm": 60, "cold": 25}

SCORING_RECOMPUTE_FIELDS = frozenset(
    {
        "job_title",
        "company",
        "industry",
        "employee_count",
        "company_size",
        "annual_revenue",
        "city",
        "state",
        "country",
        "ip_country",
        "department",
        "tech_stack",
        "decision_maker",
        "decision_role",
        "event_interest_level",
        "interested_in",
        "purchase_timeline",
        "deal_budget_range",
        "meeting_intent",
        "customer_type",
        "notes",
        "event",
        "status",
        "matched_crm_id",
        "source",
        "demo_booking_id",
    }
)

INTERESTED_IN_SCORES = {
    "product_demo": 100,
    "pricing": 90,
    "integration": 75,
    "partnership": 60,
    "more_product_details": 55,
    "hiring": 30,
    "investment": 30,
    "other": 40,
}

TIMELINE_SCORES = {
    "immediate": 100,
    "0_30_days": 90,
    "1_3_months": 70,
    "3_6_months": 45,
    "6_plus_months": 25,
    "future": 25,
    "unknown": 30,
}

DECISION_ROLE_FACTORS = {
    "decision_maker": 1.0,
    "influencer": 0.75,
    "evaluator": 0.45,
    "end_user": 0.15,
}

DEAL_BUDGET_SCORES = {
    "100k_plus": 100,
    "50k_100k": 90,
    "20k_50k": 75,
    "5k_20k": 55,
    "under_5k": 30,
    "unknown": 35,
}

MEETING_INTENT_SCORES = {"yes": 100, "no": 0, "unknown": 35}

CUSTOMER_TYPE_SCORES = {
    "prospect": 70,
    "customer": 40,
    "partner": 55,
    "champion": 90,
    "unknown": 50,
}

DEPARTMENT_HINTS = [
    "engineering",
    "sales",
    "marketing",
    "product",
    "operations",
    "finance",
    "hr",
    "human resources",
    "legal",
    "it",
    "support",
    "customer success",
]


@dataclass
class ScoringContext:
    job_title: str = ""
    headline: str = ""
    company: str = ""
    industry: str = ""
    employee_count: int | None = None
    company_size: str | None = None
    annual_revenue: str | None = None
    city: str = ""
    country: str = ""
    department: str = ""
    tech_stack: str = ""
    decision_maker: bool = False
    decision_role: str = ""
    event_interest_level: str | None = None
    interested_in: list[str] | str | None = None
    purchase_timeline: str | None = None
    deal_budget_range: str | None = None
    meeting_intent: str | None = None
    customer_type: str | None = None
    notes: str = ""
    notes_sentiment_score: int | None = None
    notes_sentiment_source: str = ""
    signal_score: int | None = None
    has_event_checkin: bool = False
    matched_crm_id: str = ""
    source: str = ""
    demo_booking_id: str = ""
    status: str = ""
    preferred_regions: list[str] = field(default_factory=list)


def _haystack(ctx: ScoringContext) -> str:
    return " ".join(
        part
        for part in [
            ctx.job_title,
            ctx.headline,
            ctx.company,
            ctx.industry,
            ctx.department,
            ctx.tech_stack,
        ]
        if part
    ).lower()


def _employee_count(ctx: ScoringContext) -> int | None:
    if ctx.employee_count is not None:
        return parse_employee_count(ctx.employee_count)
    if ctx.company_size:
        lo, _hi = COMPANY_SIZE_TO_EMPLOYEES.get(ctx.company_size, (0, 0))
        return lo or None
    return None


def _employee_matches_size_range(employee_count: int, size_range: dict) -> bool:
    if not size_range or employee_count is None:
        return False
    if "min" in size_range or "max" in size_range:
        lo = size_range.get("min", 0)
        hi = size_range.get("max", 999999)
        return lo <= employee_count <= hi
    label = size_range.get("label", "")
    if label:
        lo, hi = SIZE_BANDS.get(label, (0, 0))
        return lo <= employee_count <= hi
    return False


def _score_industry(ctx: ScoringContext, effective: EffectiveICP) -> tuple[int, dict]:
    max_pts = ICP_WEIGHTS["industry"]
    industries = list(effective.target_industry_verticals or [])
    if effective.primary_industry:
        industries.append(effective.primary_industry)
    industries.extend(effective.company_types or [])
    if not industries:
        return 0, {"score": 0, "max": max_pts, "matched": False}

    company = (ctx.company or "").lower()
    industry = (ctx.industry or "").lower()
    matched = any(ind.lower() in company for ind in industries if company)
    if not matched and industry:
        matched = any(ind.lower() in industry for ind in industries)
    pts = max_pts if matched else 0
    return pts, {
        "score": pts,
        "max": max_pts,
        "matched": matched,
        "industry": ctx.industry,
        "company": ctx.company,
    }


def _score_company_size(ctx: ScoringContext, effective: EffectiveICP) -> tuple[int, dict]:
    max_pts = ICP_WEIGHTS["company_size"]
    if not effective.company_size_range:
        return 0, {"score": 0, "max": max_pts, "matched": False}

    employee_count = _employee_count(ctx)
    if employee_count is None:
        return 0, {
            "score": 0,
            "max": max_pts,
            "matched": False,
            "employee_count": None,
        }

    matched = _employee_matches_size_range(employee_count, effective.company_size_range)
    pts = max_pts if matched else 0
    return pts, {
        "score": pts,
        "max": max_pts,
        "matched": matched,
        "employee_count": employee_count,
    }


def _score_geography(ctx: ScoringContext, effective: EffectiveICP) -> tuple[int, dict]:
    max_pts = ICP_WEIGHTS["geography"]
    # ICP target locations describe the companies; event preferences are the fallback.
    source = effective.target_locations or ctx.preferred_regions
    regions = [str(r).strip().lower() for r in source if r and str(r).strip()]
    if not regions:
        return 0, {"score": 0, "max": max_pts, "matched": False, "geo": ""}

    geo = " ".join(part for part in [ctx.country, ctx.city] if part).lower()
    if not geo:
        return 0, {"score": 0, "max": max_pts, "matched": False, "geo": ""}

    matched = any(region in geo or geo in region for region in regions)
    pts = max_pts if matched else 0
    return pts, {"score": pts, "max": max_pts, "matched": matched, "geo": geo}


def _infer_department(ctx: ScoringContext) -> str:
    if ctx.department:
        return ctx.department
    haystack = _haystack(ctx)
    for hint in DEPARTMENT_HINTS:
        if hint in haystack:
            return hint
    return ""


def _score_department(ctx: ScoringContext, effective: EffectiveICP) -> tuple[int, dict]:
    max_pts = ICP_WEIGHTS["department"]
    department = _infer_department(ctx)
    if not department:
        return 0, {"score": 0, "max": max_pts, "matched": False, "department": ""}

    icp_blob = (effective.event_target_icp or "").lower()
    targets = [
        t.lower()
        for t in [*(effective.target_job_titles or []), *(effective.target_functions or [])]
    ]
    haystack = f"{icp_blob} {' '.join(targets)}"
    matched = department.lower() in haystack or department.lower() in _haystack(ctx)
    pts = max_pts if matched else 0
    return pts, {
        "score": pts,
        "max": max_pts,
        "matched": matched,
        "department": department,
    }


def _score_job_title(ctx: ScoringContext, effective: EffectiveICP) -> tuple[int, dict]:
    max_pts = ICP_WEIGHTS["job_title"]
    targets = [t for t in effective.target_job_titles or [] if t]
    if not targets:
        return 0, {"score": 0, "max": max_pts, "matched": False, "match_type": "none"}

    haystack = f"{ctx.job_title} {ctx.headline}".lower()
    for target in targets:
        if target.lower() in haystack:
            return max_pts, {
                "score": max_pts,
                "max": max_pts,
                "matched": True,
                "match_type": "full",
                "headline": ctx.headline or ctx.job_title,
            }

    for target in targets:
        words = [w for w in target.lower().split() if len(w) >= 3]
        if not words:
            continue
        hits = sum(1 for word in words if word in haystack)
        if hits >= max(1, len(words) // 2):
            partial = int(max_pts * 0.75)
            return partial, {
                "score": partial,
                "max": max_pts,
                "matched": True,
                "match_type": "partial",
                "headline": ctx.headline or ctx.job_title,
            }

    return 0, {
        "score": 0,
        "max": max_pts,
        "matched": False,
        "match_type": "none",
        "headline": ctx.headline or ctx.job_title,
    }


def _title_words(haystack: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", haystack))


def _matches_seniority_level(haystack: str, level: str) -> bool:
    key = level.strip().lower()
    keywords = SENIORITY_LEVEL_KEYWORDS.get(key, [key])
    words = _title_words(haystack)
    # Short keywords ("vp", "cto") must be whole words; phrases match as substrings.
    return any(k in words if " " not in k and len(k) <= 4 else k in haystack for k in keywords)


def _score_decision_role(ctx: ScoringContext, effective: EffectiveICP) -> tuple[int, dict]:
    max_pts = ICP_WEIGHTS["decision_role"]
    haystack = f"{ctx.job_title} {ctx.headline}".lower()
    seniority = any(k in haystack for k in SENIORITY_KEYWORDS)
    target_levels = effective.target_seniority or []
    target_seniority = any(_matches_seniority_level(haystack, lvl) for lvl in target_levels)
    role = (ctx.decision_role or "").lower()
    if not role and ctx.decision_maker:
        role = "decision_maker"
    role_factor = DECISION_ROLE_FACTORS.get(role, 0.0)
    if target_seniority:
        role_factor = 1.0
    elif seniority:
        role_factor = max(role_factor, 0.75)
    matched = role_factor > 0
    pts = int(max_pts * role_factor)
    return pts, {
        "score": pts,
        "max": max_pts,
        "matched": matched,
        "decision_role": role or None,
        "decision_maker": ctx.decision_maker,
        "seniority_matched": seniority,
        "target_seniority_matched": target_seniority,
    }


def _interested_in_score(value: list[str] | str | None) -> int:
    if isinstance(value, list):
        if not value:
            return INTERESTED_IN_SCORES["other"]
        return max(
            INTERESTED_IN_SCORES.get(item.lower(), INTERESTED_IN_SCORES["other"])
            for item in value
        )
    slug = (value or "unknown").lower()
    return INTERESTED_IN_SCORES.get(slug, INTERESTED_IN_SCORES["other"])


def _score_revenue(ctx: ScoringContext, effective: EffectiveICP) -> tuple[int, dict]:
    max_pts = ICP_WEIGHTS["revenue"]
    if not ctx.annual_revenue:
        return 0, {"score": 0, "max": max_pts, "matched": False, "status": "unknown"}

    target = effective.revenue_range_musd or {}
    band = REVENUE_BANDS_MUSD.get(ctx.annual_revenue)
    icp_blob = (effective.event_target_icp or "").lower()
    if target and band:
        lo, hi = band
        matched = (target.get("max") is None or lo < target["max"]) and (
            hi is None or target.get("min") is None or hi > target["min"]
        )
    elif icp_blob and ctx.annual_revenue.replace("_", " ") in icp_blob:
        matched = True
    elif icp_blob and ctx.annual_revenue in icp_blob:
        matched = True
    else:
        # Known company revenue is a weak positive signal when ICP text is broad.
        matched = bool(ctx.annual_revenue)

    pts = max_pts if matched else 0
    return pts, {
        "score": pts,
        "max": max_pts,
        "matched": matched,
        "annual_revenue": ctx.annual_revenue,
    }


def _score_tech_stack(ctx: ScoringContext, effective: EffectiveICP) -> tuple[int, dict]:
    max_pts = ICP_WEIGHTS["tech_stack"]
    stack = (ctx.tech_stack or "").strip()
    if not stack:
        return 0, {"score": 0, "max": max_pts, "matched": False, "status": "unknown"}

    icp_blob = (effective.event_target_icp or "").lower()
    haystack = _haystack(ctx)
    tokens = [t.strip().lower() for t in stack.split(",") if t.strip()]
    technologies = [t.lower() for t in effective.target_technologies or []]
    if technologies:
        matched = any(
            tech == token or (min(len(tech), len(token)) >= 3 and (tech in token or token in tech))
            for token in tokens
            for tech in technologies
        )
    else:
        matched = any(token in icp_blob or token in haystack for token in tokens)
    pts = max_pts if matched else 0
    return pts, {
        "score": pts,
        "max": max_pts,
        "matched": matched,
        "tech_stack": stack,
    }


def compute_icp_match_score(
    ctx: ScoringContext,
    effective: EffectiveICP | None = None,
    *,
    workspace=None,
    event=None,
) -> tuple[int, dict[str, Any]]:
    """Return ICP match score 0–100 and factor breakdown."""
    if effective is None:
        effective = resolve_effective_icp(workspace, event=event)

    if not effective.uses_workspace_config and not effective.uses_event_override:
        return 50, {"reason": "no_icp_configured"}

    total = 0
    breakdown: dict[str, Any] = {
        "event_target_icp": effective.event_target_icp,
        "uses_event_override": effective.uses_event_override,
        "icp_profile_id": effective.icp_profile_id or None,
        "icp_profile_name": effective.icp_profile_name or None,
    }

    scorers = [
        ("industry", lambda: _score_industry(ctx, effective)),
        ("company_size", lambda: _score_company_size(ctx, effective)),
        ("geography", lambda: _score_geography(ctx, effective)),
        ("department", lambda: _score_department(ctx, effective)),
        ("job_title", lambda: _score_job_title(ctx, effective)),
        ("decision_role", lambda: _score_decision_role(ctx, effective)),
        ("revenue", lambda: _score_revenue(ctx, effective)),
        ("tech_stack", lambda: _score_tech_stack(ctx, effective)),
    ]

    for key, scorer in scorers:
        pts, detail = scorer()
        total += pts
        breakdown[key] = detail

    normalised = min(int(total), 100)
    breakdown["raw"] = total
    breakdown["normalised"] = normalised
    breakdown["coverage"] = _icp_coverage(ctx, effective, breakdown)
    breakdown["estimated"] = estimate_icp_score(breakdown)
    return normalised, breakdown


def _icp_coverage(ctx: ScoringContext, effective: EffectiveICP, breakdown: dict) -> dict:
    """
    Which ICP criteria could be checked with the data we have. A criterion the
    ICP sets but the record has no data for (no industry, no employee count)
    is "unknown": it scored 0 because nothing is known, not because it failed.
    """
    title_known = bool((ctx.job_title or ctx.headline or "").strip())
    regions = effective.target_locations or ctx.preferred_regions
    has_industry_target = bool(
        effective.target_industry_verticals
        or effective.primary_industry
        or effective.company_types
    )
    dims = {
        # (ICP sets a criterion, record has data for it)
        "industry": (
            has_industry_target,
            bool(ctx.industry) or bool(breakdown.get("industry", {}).get("matched")),
        ),
        "company_size": (bool(effective.company_size_range), _employee_count(ctx) is not None),
        "geography": (bool(regions), bool(ctx.country or ctx.city)),
        "department": (
            bool(effective.target_job_titles or effective.target_functions or effective.event_target_icp),
            bool(_infer_department(ctx)),
        ),
        "job_title": (bool(effective.target_job_titles), title_known),
        "decision_role": (True, title_known),
        "revenue": (bool(effective.revenue_range_musd), bool(ctx.annual_revenue)),
        "tech_stack": (bool(effective.target_technologies), bool((ctx.tech_stack or "").strip())),
    }
    known, unknown = [], []
    known_max = known_pts = unknown_max = 0
    for key, (has_target, has_data) in dims.items():
        if not has_target:
            continue
        max_pts = ICP_WEIGHTS[key]
        if has_data:
            known.append(key)
            known_max += max_pts
            known_pts += (breakdown.get(key) or {}).get("score", 0)
        else:
            unknown.append(key)
            unknown_max += max_pts
    return {
        "known": known,
        "unknown": unknown,
        "known_max": known_max,
        "known_points": known_pts,
        "unknown_max": unknown_max,
    }


def estimate_icp_score(breakdown: dict) -> int | None:
    """
    ICP fit estimate for a record that hasn't been enriched yet. Criteria with
    no data count at half the hit rate of the criteria we could check, so a
    strong title match without company data lands around 70 instead of 45.
    None when nothing could be checked.
    """
    coverage = breakdown.get("coverage") or {}
    known_max = coverage.get("known_max") or 0
    if known_max <= 0:
        return None
    rate = (coverage.get("known_points") or 0) / known_max
    estimate = (breakdown.get("normalised") or 0) + (coverage.get("unknown_max") or 0) * rate * 0.5
    return max(0, min(100, int(round(estimate))))


def _notes_sentiment_score(notes: str) -> int:
    from apps.leads.services.notes_sentiment import keyword_notes_sentiment_score

    return keyword_notes_sentiment_score(notes)


def _resolve_notes_sentiment_component(ctx: ScoringContext) -> tuple[int, str]:
    if ctx.notes_sentiment_score is not None:
        return ctx.notes_sentiment_score, ctx.notes_sentiment_source or "resolved"
    return _notes_sentiment_score(ctx.notes), "keyword"


def _crm_history_score(ctx: ScoringContext) -> int:
    if ctx.demo_booking_id:
        return 90
    if ctx.source in {"pipedrive", "salesforce", "crm"} or ctx.matched_crm_id:
        return 90
    if ctx.source == "demo_booking":
        return 90
    return 30


def _event_engagement_score(ctx: ScoringContext) -> int:
    if ctx.has_event_checkin:
        return 100
    score = ctx.signal_score
    if score is None:
        return 30
    if score >= 70:
        return 100
    if score >= 40:
        return 60
    return 30


def compute_ai_lead_score(
    icp_match_score: int,
    ctx: ScoringContext,
) -> tuple[float, dict[str, Any]]:
    """Return AI lead score 0–100 (float) and weighted breakdown."""
    notes_sentiment, notes_sentiment_source = _resolve_notes_sentiment_component(ctx)
    components = {
        "icp_match": icp_match_score * AI_WEIGHTS["icp_match"],
        "lead_temperature": TEMPERATURE_SCORES.get(
            (ctx.event_interest_level or "").lower(),
            30,
        )
        * AI_WEIGHTS["lead_temperature"],
        "interested_in": _interested_in_score(ctx.interested_in)
        * AI_WEIGHTS["interested_in"],
        "timeline": TIMELINE_SCORES.get(
            (ctx.purchase_timeline or "unknown").lower(),
            TIMELINE_SCORES["unknown"],
        )
        * AI_WEIGHTS["timeline"],
        "budget": DEAL_BUDGET_SCORES.get(
            (ctx.deal_budget_range or "unknown").lower(),
            DEAL_BUDGET_SCORES["unknown"],
        )
        * AI_WEIGHTS["budget"],
        "meeting_intent": MEETING_INTENT_SCORES.get(
            (ctx.meeting_intent or "unknown").lower(),
            MEETING_INTENT_SCORES["unknown"],
        )
        * AI_WEIGHTS["meeting_intent"],
        "notes_sentiment": notes_sentiment * AI_WEIGHTS["notes_sentiment"],
        "event_engagement": _event_engagement_score(ctx)
        * AI_WEIGHTS["event_engagement"],
        "crm_history": _crm_history_score(ctx) * AI_WEIGHTS["crm_history"],
        "customer_status": CUSTOMER_TYPE_SCORES.get(
            (ctx.customer_type or "unknown").lower(),
            CUSTOMER_TYPE_SCORES["unknown"],
        )
        * AI_WEIGHTS["customer_status"],
    }
    total = round(sum(components.values()), 2)
    breakdown = {
        key: {
            "weighted": round(value, 2),
            "weight": AI_WEIGHTS[key],
        }
        for key, value in components.items()
    }
    breakdown["notes_sentiment_source"] = notes_sentiment_source
    breakdown["notes_sentiment_raw"] = notes_sentiment
    breakdown["total"] = total
    return total, breakdown


def scoring_context_from_lead(lead, *, workspace=None) -> ScoringContext:
    enrichment = (lead.raw_payload or {}).get("enrichment") or {}
    if isinstance(enrichment, dict) and enrichment.get("status") == "completed":
        enrichment = enrichment
    else:
        enrichment = {}

    preferred_regions: list[str] = []
    ws = workspace or getattr(lead, "workspace", None)
    if ws is not None:
        try:
            preferred_regions = list(ws.icp_config.preferred_regions or [])
        except Exception:
            preferred_regions = []

    from apps.leads.models.activity import LeadActivity

    has_checkin = LeadActivity.objects.filter(
        lead=lead,
        action="event_checkin",
    ).exists()

    signal_score = (lead.raw_payload or {}).get("signal_score")
    if signal_score is None:
        signal_score = (lead.raw_payload or {}).get("pre_event_signal_score")

    return ScoringContext(
        job_title=lead.job_title or "",
        headline=lead.job_title or "",
        company=lead.company or "",
        industry=lead.industry or enrichment.get("industry") or "",
        employee_count=lead.employee_count or enrichment.get("employee_count"),
        company_size=lead.company_size or enrichment.get("company_size"),
        annual_revenue=lead.annual_revenue or enrichment.get("annual_revenue"),
        city=lead.city or "",
        country=lead.country or lead.ip_country or "",
        department=getattr(lead, "department", "") or "",
        tech_stack=getattr(lead, "tech_stack", "") or "",
        decision_maker=bool(lead.decision_maker),
        decision_role=getattr(lead, "decision_role", "") or "",
        event_interest_level=lead.event_interest_level,
        interested_in=getattr(lead, "interested_in", None) or [],
        purchase_timeline=getattr(lead, "purchase_timeline", None),
        deal_budget_range=getattr(lead, "deal_budget_range", None),
        meeting_intent=getattr(lead, "meeting_intent", None),
        customer_type=getattr(lead, "customer_type", None),
        notes=lead.notes or "",
        signal_score=signal_score,
        has_event_checkin=has_checkin,
        matched_crm_id=lead.matched_crm_id or "",
        source=lead.source or "",
        demo_booking_id=lead.demo_booking_id or "",
        status=lead.status or "",
        preferred_regions=preferred_regions,
    )


def scoring_context_from_signal(signal, *, workspace=None) -> ScoringContext:
    enrichment = signal.enrichment_data or {}
    lead = signal.lead if getattr(signal, "lead_id", None) else None

    preferred_regions: list[str] = []
    ws = workspace or getattr(signal, "workspace", None)
    if ws is not None:
        try:
            preferred_regions = list(ws.icp_config.preferred_regions or [])
        except Exception:
            preferred_regions = []

    if lead:
        ctx = scoring_context_from_lead(lead, workspace=ws)
        ctx.headline = signal.social_headline or ctx.headline
        ctx.signal_score = signal.signal_score
        if enrichment:
            ctx.industry = ctx.industry or enrichment.get("industry") or ""
            ctx.employee_count = ctx.employee_count or enrichment.get("employee_count")
            ctx.company_size = ctx.company_size or enrichment.get("company_size")
            ctx.annual_revenue = ctx.annual_revenue or enrichment.get("annual_revenue")
            ctx.company = ctx.company or enrichment.get("company") or ""
            ctx.job_title = ctx.job_title or enrichment.get("job_title") or ""
        return ctx

    headline = signal.social_headline or enrichment.get("job_title") or ""
    company = enrichment.get("company") or ""
    if not company and " at " in headline.lower():
        company = headline.split(" at ")[-1].strip()
    elif not company and "@" in headline:
        company = headline.split("@")[-1].strip()

    return ScoringContext(
        job_title=enrichment.get("job_title") or "",
        headline=headline,
        company=company,
        industry=enrichment.get("industry") or "",
        employee_count=enrichment.get("employee_count"),
        company_size=enrichment.get("company_size"),
        annual_revenue=enrichment.get("annual_revenue"),
        city=enrichment.get("city") or "",
        country=enrichment.get("country") or "",
        decision_maker=False,
        signal_score=signal.signal_score,
        preferred_regions=preferred_regions,
    )


def recompute_and_persist_lead_scores(
    lead,
    *,
    workspace=None,
    event=None,
    sync_lead_score: bool = True,
) -> dict[str, Any]:
    """Compute ICP + AI lead scores and save on the lead record."""
    from apps.leads.services.notes_sentiment import resolve_notes_sentiment_for_lead

    ws = workspace or lead.workspace
    ev = event or lead.event
    notes_score, notes_source, payload_updated = resolve_notes_sentiment_for_lead(lead)
    ctx = scoring_context_from_lead(lead, workspace=ws)
    ctx.notes_sentiment_score = notes_score
    ctx.notes_sentiment_source = notes_source
    icp_score, icp_breakdown = compute_icp_match_score(ctx, workspace=ws, event=ev)
    ai_score, ai_breakdown = compute_ai_lead_score(icp_score, ctx)

    lead.icp_match_score = icp_score
    lead.icp_match_breakdown = icp_breakdown
    lead.ai_lead_score = int(round(ai_score))
    lead.ai_lead_breakdown = ai_breakdown
    update_fields = [
        "icp_match_score",
        "icp_match_breakdown",
        "ai_lead_score",
        "ai_lead_breakdown",
        "updated_at",
    ]
    if payload_updated:
        update_fields.append("raw_payload")
    if sync_lead_score:
        lead.lead_score = lead.ai_lead_score
        update_fields.append("lead_score")
    lead.save(update_fields=update_fields)
    return {
        "icp_match_score": icp_score,
        "icp_match_breakdown": icp_breakdown,
        "ai_lead_score": lead.ai_lead_score,
        "ai_lead_breakdown": ai_breakdown,
    }


def maybe_recompute_lead_scores_after_update(
    lead,
    changed_fields: set[str] | frozenset[str],
    *,
    workspace=None,
    event=None,
    lead_score_manually_set: bool = False,
) -> dict[str, Any] | None:
    """Recompute scores when qualification or firmographic fields change."""
    if not SCORING_RECOMPUTE_FIELDS.intersection(changed_fields):
        return None
    return recompute_and_persist_lead_scores(
        lead,
        workspace=workspace,
        event=event,
        sync_lead_score=not lead_score_manually_set,
    )


def icp_match_status_from_score(score: int | None) -> str:
    if score is None:
        return "weak"
    if score >= 70:
        return "strong"
    if score >= 40:
        return "partial"
    return "weak"
