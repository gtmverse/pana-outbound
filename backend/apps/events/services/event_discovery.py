# event-management/backend/apps/events/services/event_discovery.py
"""B2B event discovery: OpenAI web search (default) or optional Perplexity."""

from __future__ import annotations

import json
import logging
import re
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

import requests
from django.conf import settings
from django.utils import timezone

from apps.events.models.discovered_event import DiscoveredEvent, DiscoveredEventStatus
from apps.events.services.directory_recommend import detect_prompt_regions
from apps.workspaces.models import Workspace, WorkspaceICPConfig

logger = logging.getLogger(__name__)

OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions"
OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses"
PERPLEXITY_URL = "https://api.perplexity.ai/chat/completions"


def _raise_provider_http_error(provider: str, resp, *, billing_url: str) -> None:
    snippet = (resp.text or "")[:800]
    logger.error("%s error %s: %s", provider, resp.status_code, snippet)
    lowered = snippet.lower()
    quota = (
        "insufficient_quota" in lowered
        or "exceeded your current quota" in lowered
        or (resp.status_code in (401, 402, 429) and "quota" in lowered)
    )
    if quota:
        raise RuntimeError(
            f"{provider} quota exceeded. Add credits at {billing_url}"
        ) from None
    if resp.status_code == 401:
        raise RuntimeError(
            f"{provider} returned 401 Unauthorized: invalid or missing API key."
        ) from None
    if resp.status_code == 429:
        raise RuntimeError(
            f"{provider} returned 429 (quota or rate limit). Check billing at {billing_url}"
        ) from None
    resp.raise_for_status()


CURRENT_SCHEMA_VERSION = 1
MAX_EVENTS_REQUESTED = 20
MIN_ICP_SCORE_FILTER = 50
MAX_DISCOVERY_FUTURE_DAYS = 365
_URL_VERIFY_TIMEOUT_SECS = 5.0
_URL_VERIFY_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; EventDiscoveryBot/1.0)",
}


@dataclass
class DiscoveredEventRow:
    event_name: str
    start_date: date | None
    end_date: date | None
    region: str
    category: str
    event_type: str
    icp_fit_score: int
    icp_fit_reason: str
    event_url: str
    registration_url: str
    venue: dict = field(default_factory=dict)
    booth_pricing: list = field(default_factory=list)
    visitor_pass_pricing: list = field(default_factory=list)
    sponsorship_options: list = field(default_factory=list)
    contact: dict = field(default_factory=dict)
    estimated_budget: dict = field(default_factory=dict)
    lead_forecast: dict = field(default_factory=dict)
    source_citations: list = field(default_factory=list)
    data_freshness: str = ""
    notes: str = ""
    expected_attendance: int = 0
    scale: str = ""
    image_url: str = ""
    validation: dict = field(default_factory=dict)
    description: str = ""
    organizer_name: str = ""
    organizer_url: str = ""
    event_format: str = ""
    audience: str = ""
    audience_size: int | None = None
    ticket_price: dict = field(default_factory=dict)
    industry_tags: list = field(default_factory=list)
    speakers_highlight: list = field(default_factory=list)
    enrichment_sources: dict = field(default_factory=dict)


_SCHEMA_EXAMPLE = json.dumps(
    {
        "event_name": "SaaStr Annual 2026",
        "event_url": "https://saastr.com/annual",
        "registration_url": "https://saastr.com/register",
        "image_url": "https://saastr.com/wp-content/uploads/annual-hero.jpg",
        "start_date": "2026-09-09",
        "end_date": "2026-09-11",
        "timezone": "America/Los_Angeles",
        "venue": {
            "name": "San Mateo County Event Center",
            "city": "San Mateo",
            "state": "CA",
            "country": "USA",
            "region": "north_america",
            "coordinates": {"lat": 37.563, "lng": -122.262},
        },
        "category": "SaaS / Software",
        "event_type": "Conference",
        "scale": "flagship",
        "expected_attendance": None,
        "icp_fit_score": 87,
        "icp_fit_reason": "High density of VP/C-suite SaaS buyers",
        "description": "SaaStr Annual is a three-day conference for B2B software founders and executives. Sessions cover go-to-market, fundraising, and scaling a SaaS company.",
        "organizer_name": "SaaStr",
        "organizer_url": "https://www.saastr.com",
        "format": "in_person",
        "audience": "SaaS founders, executives, and investors",
        "audience_size": None,
        "ticket_price": {"from": None, "to": None, "currency": "", "is_free": None, "detail": ""},
        "industry_tags": ["SaaS", "B2B"],
        "speakers_highlight": [],
        "booth_pricing": [],
        "visitor_pass_pricing": [],
        "sponsorship_options": [],
        "contact": {
            "sponsorship_email": "sponsors@example.com",
            "sponsorship_name": "Partnerships",
            "general_support": "hello@example.com",
            "phone": "",
        },
        "source_citations": ["https://example.com/event"],
        "data_freshness": "2026-04-10",
        "notes": "",
    },
    indent=2,
)


def _money(v) -> str:
    if v is None:
        return "not specified"
    return str(v)


def build_discovery_prompt(
    workspace: Workspace,
    icp: WorkspaceICPConfig | None,
    *,
    deep_search: bool = False,
    user_query: str | None = None,
) -> tuple[str, str]:
    icp = icp or WorkspaceICPConfig(workspace=workspace)
    today = timezone.now().date()
    end = today + timedelta(days=365)

    titles = icp.target_job_titles or []
    verticals = icp.target_industry_verticals or []
    regions = icp.preferred_regions or []
    if user_query:
        prompt_regions = detect_prompt_regions(user_query)
        if prompt_regions:
            regions = prompt_regions
    cats = icp.preferred_event_categories or []
    csr = icp.company_size_range or {}
    currency = workspace.currency or "USD"

    if deep_search:
        system_prompt = (
            "You are an expert B2B event intelligence analyst with access to real-time web search. "
            "Find REAL, verifiable upcoming industry events that match the company's ideal customer profile. "
            "Only include events with confirmed dates. Do not estimate budgets, attendance, lead forecasts, or prices. "
            "Return ONLY a valid JSON array — no prose before or after the array, no markdown code fences."
        )
    else:
        system_prompt = (
            "You are an expert B2B event intelligence analyst. "
            "You do not have live web browsing; use your knowledge of major conferences, trade shows, and "
            "industry events. Only include events you can justify with plausible real venues, dates, and — where "
            "possible — official or well-known URLs in source_citations. Do not invent contacts, budgets, "
            "lead forecasts, attendance, or prices. Use empty strings, null, or omit optional fields when unknown. "
            "Return ONLY a valid JSON array — no prose before or after the array, no markdown code fences."
        )

    user_prompt = f"""Today is {today.isoformat()}. Find the top {MAX_EVENTS_REQUESTED} upcoming B2B events \
between {today.isoformat()} and {end.isoformat()} (rolling one year) that best match the profile below.

COMPANY PROFILE
- Workspace: {workspace.name}
- Primary industry focus: {icp.primary_industry or "not specified"}
- ICP job titles: {json.dumps(titles)}
- Target company size profile: {json.dumps(csr)}
- Target industry verticals: {json.dumps(verticals)}
- Annual event budget ({currency}): {_money(icp.annual_event_budget)}
- Per-event budget ceiling ({currency}): {_money(icp.per_event_budget_ceiling)}
- Acceptable booth tiers: {json.dumps(icp.acceptable_booth_tiers or [])}
- Target regions: {json.dumps(regions)}
- Attend global flagship events: {icp.attend_global_flagships}
- Preferred event categories: {json.dumps(cats)}
- Lead volume target (year): {icp.lead_volume_target_year or "not specified"}
- Demo booking target (year): {icp.demo_booking_target_year or "not specified"}
- Expected revenue per lead ({currency}): {_money(icp.expected_revenue_per_lead)}
- Past performance hints: {json.dumps(icp.past_performance or {})}

SCORING (icp_fit_score 0-100): exclude rows below {MIN_ICP_SCORE_FILTER}. Prefer 60+.

REQUIRED OUTPUT — a JSON array; each element MUST match this shape (field names exact):
{_SCHEMA_EXAMPLE}

Rules:
1. start_date and end_date must be ISO YYYY-MM-DD. Omit events without a confirmed start date.
2. ONLY include events that have NOT ended yet (end_date >= {today.isoformat()} when set, otherwise start_date >= {today.isoformat()}). Do NOT include past or completed editions.
3. start_date must be on or before {end.isoformat()} (within the next year). Do not guess far-future editions.
4. Do not invent budgets, lead forecasts, attendance, booth prices, or other numbers. Omit estimated_budget, lead_forecast, expected_attendance, booth_pricing, visitor_pass_pricing, and sponsorship_options unless those exact figures are printed on the event's official page. Otherwise use null or an empty list. Workspace currency is {currency}; do not guess a budget in that currency.
5. source_citations must include at least one real URL that you have actually verified exists.
6. icp_fit_reason: one sentence about why it fits the company. Do not invent numbers or URLs.
6b. description: 2–4 factual sentences about the event itself, not the ICP reason. organizer_name and organizer_url only when printed. venue.name and venue.address when printed. format is one of in_person, virtual, hybrid. audience is one short sentence about who attends. audience_size and ticket_price only when printed on the official page, otherwise null. industry_tags: up to 5 short tags. speakers_highlight: up to 5 names or roles, only if printed. image_url only for a real event image.
7. image_url: include a direct URL to an official event hero/cover/logo image when you can cite one; leave empty string otherwise. Must be a publicly accessible absolute URL (https) ending in an image extension or hosted on the event site.
8. event_url must be the official organiser event page (not news/blog/aggregator pages). registration_url must be the official tickets/registration page. Use empty string when you cannot verify the exact URL — never construct URLs from event name + year.
9. Do not use markdown link syntax.
10. Return the JSON array only.
11. Keep each object compact: omit empty optional arrays/objects; prefer short strings. Do not truncate the JSON — finish every object and close the array."""

    query = (user_query or "").strip()
    if query:
        user_prompt += f"""

USER SEARCH REQUEST
The user is searching for events with this natural-language prompt. Prioritize events that match this request while still respecting the company profile and scoring rules above:
\"\"\"{query}\"\"\"

For this search request, return at most 12 events and keep JSON compact so the full array fits in one response.
"""

    return system_prompt, user_prompt


def call_perplexity_discovery(system_prompt: str, user_prompt: str) -> list[dict[str, Any]]:
    api_key = (getattr(settings, "PERPLEXITY_API_KEY", "") or "").strip()
    if not api_key:
        raise RuntimeError("PERPLEXITY_API_KEY is not configured")

    model = (
        getattr(settings, "PERPLEXITY_DISCOVERY_MODEL", "") or "sonar-reasoning-pro"
    ).strip()
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "max_tokens": 8000,
        "temperature": 0.1,
        "search_recency_filter": "month",
    }
    resp = requests.post(
        PERPLEXITY_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json=body,
        timeout=120,
    )
    if not resp.ok:
        _raise_provider_http_error(
            "Perplexity",
            resp,
            billing_url="https://console.perplexity.ai/project/billing",
        )

    data = resp.json()
    usage = data.get("usage") or {}
    cost = usage.get("cost") if isinstance(usage, dict) else None
    total_cost = cost.get("total_cost") if isinstance(cost, dict) else None
    try:
        from apps.billing.services.credits.providers import record_vendor_cost

        response_id = str(data.get("id") or "").strip()
        record_vendor_cost(
            source="perplexity",
            vendor_cost_usd=total_cost,
            idempotency_key=(
                f"perplexity:{response_id}" if response_id else f"perplexity:{uuid.uuid4()}"
            ),
            metadata={"model": model, "cost": cost or {}},
            feature="event_discovery",
        )
    except Exception:
        logger.exception("Failed to record Perplexity vendor cost")
    content = (data.get("choices") or [{}])[0].get("message", {}).get("content") or ""
    if not str(content).strip():
        logger.warning(
            "Perplexity discovery returned empty content (model=%s, usage=%s)",
            model,
            data.get("usage"),
        )
    return _parse_response(content)


def _openai_response_text(data: dict[str, Any]) -> str:
    """Pull assistant text from Responses API or Chat Completions payloads."""
    text = (data.get("output_text") or "").strip()
    if text:
        return text

    parts: list[str] = []
    for item in data.get("output") or []:
        if not isinstance(item, dict):
            continue
        if item.get("type") == "message":
            for chunk in item.get("content") or []:
                if not isinstance(chunk, dict):
                    continue
                if chunk.get("type") in ("output_text", "text"):
                    parts.append(str(chunk.get("text") or ""))
        elif item.get("type") in ("output_text", "text"):
            parts.append(str(item.get("text") or ""))
    if parts:
        return "".join(parts).strip()

    message = (data.get("choices") or [{}])[0].get("message") or {}
    content = message.get("content")
    if isinstance(content, list):
        return "".join(
            str(chunk.get("text") or "")
            for chunk in content
            if isinstance(chunk, dict)
        ).strip()
    return str(content or "").strip()


def _record_openai_discovery_usage(data: dict[str, Any], model: str) -> None:
    try:
        from apps.billing.services.credits.providers import record_llm_usage

        record_llm_usage(
            provider="openai",
            usage=data.get("usage"),
            model=model,
        )
    except Exception:
        logger.exception("Failed to record event-discovery OpenAI credits")


def _call_openai_chat_discovery(
    system_prompt: str, user_prompt: str, *, api_key: str, model: str
) -> list[dict[str, Any]]:
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "max_completion_tokens": 16000,
    }
    if model.startswith(("gpt-5", "o1", "o3", "o4")):
        body["reasoning_effort"] = "low"
    else:
        body["temperature"] = 0.2
        body["max_tokens"] = 16000
        body.pop("max_completion_tokens", None)
    resp = requests.post(
        OPENAI_CHAT_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json=body,
        timeout=180,
    )
    if not resp.ok:
        _raise_provider_http_error(
            "OpenAI",
            resp,
            billing_url="https://platform.openai.com/account/billing",
        )
    data = resp.json()
    _record_openai_discovery_usage(data, model)
    content = _openai_response_text(data)
    if not content:
        raise RuntimeError("OpenAI discovery returned an empty response.")
    try:
        return _parse_response(content)
    except ValueError as parse_exc:
        raise RuntimeError(
            f"OpenAI discovery returned an unusable response: {parse_exc}"
        ) from parse_exc


def call_openai_discovery(
    system_prompt: str,
    user_prompt: str,
    *,
    web_search: bool = True,
    search_context_size: str | None = None,
) -> list[dict[str, Any]]:
    """Discover events via OpenAI Responses web_search (Chat Completions fallback)."""
    api_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not configured")

    model = (getattr(settings, "OPENAI_DISCOVERY_MODEL", "") or "gpt-5.6").strip()
    size = (
        search_context_size
        or getattr(settings, "OPENAI_DISCOVERY_SEARCH_CONTEXT", "")
        or "low"
    ).strip() or "low"
    tool: dict[str, Any] = {"type": "web_search"}
    if size in ("low", "medium", "high"):
        tool["search_context_size"] = size

    body: dict[str, Any] = {
        "model": model,
        "instructions": system_prompt,
        "input": user_prompt,
        "max_output_tokens": 4000,
    }
    if web_search:
        body["tools"] = [tool]
    if model.startswith(("gpt-5", "o1", "o3", "o4")):
        body["reasoning"] = {"effort": "low"}

    resp = requests.post(
        OPENAI_RESPONSES_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json=body,
        timeout=90,
    )
    if not resp.ok:
        _raise_provider_http_error(
            "OpenAI",
            resp,
            billing_url="https://platform.openai.com/account/billing",
        )

    data = resp.json()
    _record_openai_discovery_usage(data, model)
    content = _openai_response_text(data)
    if not content:
        raise RuntimeError("OpenAI search returned an empty response.")
    try:
        return _parse_response(content)
    except ValueError as parse_exc:
        raise RuntimeError(
            f"OpenAI search returned an unusable response: {parse_exc}"
        ) from parse_exc


def _discovery_api_keys() -> tuple[str, str]:
    openai_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
    pplx_key = (getattr(settings, "PERPLEXITY_API_KEY", "") or "").strip()
    return openai_key, pplx_key


def fetch_discovery_candidates(
    workspace: Workspace,
    icp: WorkspaceICPConfig | None,
    *,
    deep_search: bool = False,
    user_query: str | None = None,
) -> tuple[list[dict[str, Any]], str]:
    """
    Return (raw event dicts, provider_name).

    Default: OpenAI Responses web_search. Perplexity is used only when
    DISCOVERY_PREFER_PERPLEXITY=true or OPENAI_API_KEY is unset.
    Deep search uses the same OpenAI web search with a larger search context.
    """
    from apps.billing.services.credits.context import credits_scope

    with credits_scope(
        workspace_id=getattr(workspace, "id", None),
        feature="event_discovery",
        reference_type="workspace",
        reference_id=str(getattr(workspace, "id", "") or ""),
    ):
        return _fetch_discovery_candidates(
            workspace,
            icp,
            deep_search=deep_search,
            user_query=user_query,
        )


def _fetch_discovery_candidates(
    workspace: Workspace,
    icp: WorkspaceICPConfig | None,
    *,
    deep_search: bool = False,
    user_query: str | None = None,
) -> tuple[list[dict[str, Any]], str]:
    openai_key, pplx_key = _discovery_api_keys()
    prefer_perplexity = getattr(settings, "DISCOVERY_PREFER_PERPLEXITY", False)
    use_web_prompt = bool(openai_key) or bool(pplx_key)
    search_context = "high" if deep_search else None

    system_prompt, user_prompt = build_discovery_prompt(
        workspace,
        icp,
        deep_search=use_web_prompt,
        user_query=user_query,
    )

    if prefer_perplexity and pplx_key:
        try:
            items = call_perplexity_discovery(system_prompt, user_prompt)
            return items, "perplexity"
        except Exception as exc:
            logger.warning(
                "Perplexity discovery failed (%s); checking OpenAI search.",
                exc,
            )
            if not openai_key:
                if isinstance(exc, RuntimeError):
                    raise
                raise RuntimeError(
                    "Perplexity discovery failed and OPENAI_API_KEY is not set for fallback."
                ) from exc
            try:
                items = call_openai_discovery(
                    system_prompt,
                    user_prompt,
                    web_search=True,
                    search_context_size=search_context,
                )
                return items, "openai"
            except Exception as openai_exc:
                logger.warning("OpenAI discovery fallback failed (%s)", openai_exc)
                raise RuntimeError(
                    f"{exc} OpenAI fallback also failed: {openai_exc}"
                ) from openai_exc

    if openai_key:
        try:
            items = call_openai_discovery(
                system_prompt,
                user_prompt,
                web_search=True,
                search_context_size=search_context,
            )
            return items, "openai"
        except Exception as exc:
            logger.warning("OpenAI search discovery failed (%s)", exc)
            if prefer_perplexity and pplx_key:
                try:
                    items = call_perplexity_discovery(system_prompt, user_prompt)
                    return items, "perplexity"
                except Exception as pplx_exc:
                    raise RuntimeError(
                        f"{exc} Perplexity fallback also failed: {pplx_exc}"
                    ) from pplx_exc
            if isinstance(exc, RuntimeError):
                raise
            raise RuntimeError(
                f"OpenAI discovery returned an unusable response: {exc}"
            ) from exc

    if pplx_key:
        items = call_perplexity_discovery(system_prompt, user_prompt)
        return items, "perplexity"

    raise RuntimeError(
        "Configure OPENAI_API_KEY for discovery (optional PERPLEXITY_API_KEY fallback)."
    )


_REASONING_BLOCK_RES = [
    # Perplexity sonar-reasoning-pro: opening  may use mixed tag names.
    re.compile(
        r"<(?:think|redacted_thinking)\b[^>]*>.*?</(?:think|redacted_thinking)>",
        re.IGNORECASE | re.DOTALL,
    ),
]


def _strip_reasoning_blocks(text: str) -> str:
    cleaned = text
    for pattern in _REASONING_BLOCK_RES:
        cleaned = pattern.sub("", cleaned)
    return cleaned.strip()


def _extract_json_array(text: str) -> list[Any] | None:
    """Parse the first balanced JSON array in text (ignores [ inside strings)."""
    start = text.find("[")
    if start < 0:
        return None

    depth = 0
    in_string = False
    escape = False
    for index in range(start, len(text)):
        char = text[index]
        if in_string:
            if escape:
                escape = False
            elif char == "\\":
                escape = True
            elif char == '"':
                in_string = False
            continue
        if char == '"':
            in_string = True
        elif char == "[":
            depth += 1
        elif char == "]":
            depth -= 1
            if depth == 0:
                try:
                    parsed = json.loads(text[start : index + 1])
                except json.JSONDecodeError:
                    return None
                return parsed if isinstance(parsed, list) else None
    return None


def _extract_partial_json_array(text: str) -> list[Any] | None:
    """
    Recover complete objects from a truncated JSON array.

    Models often hit max_completion_tokens mid-object (e.g. cut at "category":).
    Walk top-level array elements and keep every object that still parses.
    """
    start = text.find("[")
    if start < 0:
        return None

    items: list[Any] = []
    i = start + 1
    n = len(text)
    in_string = False
    escape = False
    obj_start: int | None = None
    brace_depth = 0

    while i < n:
        char = text[i]
        if in_string:
            if escape:
                escape = False
            elif char == "\\":
                escape = True
            elif char == '"':
                in_string = False
            i += 1
            continue

        if char == '"':
            in_string = True
        elif char == "{":
            if brace_depth == 0:
                obj_start = i
            brace_depth += 1
        elif char == "}":
            if brace_depth > 0:
                brace_depth -= 1
                if brace_depth == 0 and obj_start is not None:
                    chunk = text[obj_start : i + 1]
                    try:
                        parsed = json.loads(chunk)
                    except json.JSONDecodeError:
                        parsed = None
                    if isinstance(parsed, dict):
                        items.append(parsed)
                    obj_start = None
        elif char == "]" and brace_depth == 0:
            break
        i += 1

    return items or None


def _parse_response(raw_text: str) -> list[dict[str, Any]]:
    text = _strip_reasoning_blocks(raw_text.strip())
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)
    text = text.strip()

    data: Any = None
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        data = _extract_json_array(text)
        if data is None:
            data = _extract_partial_json_array(text)
            if data is not None:
                logger.warning(
                    "Discovery model returned truncated JSON; recovered %s complete object(s)",
                    len(data),
                )

    if data is None:
        snippet = (text or raw_text or "").strip()[:500]
        logger.warning(
            "Discovery model returned no parseable JSON array (len=%s): %s",
            len(raw_text or ""),
            snippet,
        )
        raise ValueError(
            "AI discovery couldn't return events right now. "
            "Try again in a moment, or use a simpler search prompt."
        )

    if isinstance(data, dict):
        for key in ("events", "results", "data", "items"):
            if key in data and isinstance(data[key], list):
                data = data[key]
                break
        else:
            raise ValueError(
                f"Response is a dict but no known array key: {list(data.keys())}"
            )

    if not isinstance(data, list):
        raise ValueError(f"Expected a JSON array, got {type(data)}")
    return data


_DATE_FORMATS = ["%Y-%m-%d", "%d-%m-%Y", "%m/%d/%Y", "%B %d, %Y", "%d %B %Y"]
_URL_MARKDOWN_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")


def _normalize_url(url: str) -> str:
    """Return a normalized https URL or empty string when invalid."""
    if not url:
        return ""
    raw = str(url).strip()
    markdown_match = _URL_MARKDOWN_RE.search(raw)
    if markdown_match:
        raw = markdown_match.group(2).strip()
    raw = raw.strip("<>").rstrip(".,;:)")
    if not raw or raw.startswith("[") or " " in raw:
        return ""
    if raw.startswith("//"):
        raw = f"https:{raw}"
    elif not re.match(r"^https?://", raw, re.IGNORECASE):
        if re.match(r"^[\w.-]+\.[a-z]{2,}", raw, re.IGNORECASE):
            raw = f"https://{raw}"
        else:
            return ""
    try:
        from urllib.parse import urlparse

        parsed = urlparse(raw)
        if parsed.scheme not in ("http", "https"):
            return ""
        if not parsed.netloc or "." not in parsed.netloc:
            return ""
    except Exception:
        return ""
    return raw[:1024]


def _description_lines_from_payload(payload: dict) -> list[str]:
    lines: list[str] = []
    notes = payload.get("notes")
    if notes:
        text = str(notes).strip()
        if text:
            lines.append(text)
    return lines


def _discovery_today() -> date:
    return timezone.now().date()


def _is_upcoming_event(
    start: date | None,
    end: date | None,
    *,
    today: date | None = None,
) -> bool:
    """True when the event has not ended yet."""
    if not start:
        return False
    ref = today or _discovery_today()
    if end:
        return end >= ref
    return start >= ref


def _is_within_discovery_window(
    start: date | None,
    *,
    today: date | None = None,
) -> bool:
    if not start:
        return False
    ref = today or _discovery_today()
    return ref <= start <= ref + timedelta(days=MAX_DISCOVERY_FUTURE_DAYS)


def _url_http_status(url: str) -> int | None:
    """Return HTTP status or None on network failure. Refuses non-public targets."""
    from apps.events.services.discovery_validate import (
        BlockedDiscoveryURL,
        public_http_request,
    )

    try:
        resp = public_http_request(
            "HEAD",
            url,
            timeout=_URL_VERIFY_TIMEOUT_SECS,
            headers=_URL_VERIFY_HEADERS,
        )
        if resp.status_code in (403, 405, 501):
            with public_http_request(
                "GET",
                url,
                timeout=_URL_VERIFY_TIMEOUT_SECS,
                headers=_URL_VERIFY_HEADERS,
                stream=True,
            ) as fallback:
                return fallback.status_code
        return resp.status_code
    except BlockedDiscoveryURL:
        raise
    except (OSError, requests.RequestException):
        return None


def _verify_url_reachable(url: str) -> bool:
    """
  Return False when the URL clearly does not exist (404/410).
  Ambiguous failures (timeouts, bot blocks) return True so we do not drop
  plausible organiser links on transient errors.
    """
    if not url:
        return False
    from apps.events.services.discovery_validate import BlockedDiscoveryURL, discovery_url_is_public

    if not discovery_url_is_public(url):
        return False
    from urllib.parse import urlparse
    import socket

    from apps.events.services.discovery_validate import _literal_ip

    host = (urlparse(url).hostname or "").strip()
    if host and _literal_ip(host) is None:
        try:
            socket.getaddrinfo(host, None)
        except OSError:
            return False
    try:
        status = _url_http_status(url)
    except BlockedDiscoveryURL:
        return False
    if status is None:
        return True
    if status in (404, 410):
        return False
    return 200 <= status < 400


def _clip_text(value, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _clean_format(value) -> str:
    text = str(value or "").strip().lower().replace("-", "_").replace(" ", "_")
    if text in {"in_person", "virtual", "hybrid"}:
        return text
    return ""


def _clean_tags(value, *, limit: int = 5, length: int = 40) -> list[str]:
    if isinstance(value, str):
        value = [part.strip() for part in value.split(",")]
    if not isinstance(value, list):
        return []
    tags = []
    for item in value:
        text = _clip_text(item, length)
        if text and text not in tags:
            tags.append(text)
        if len(tags) >= limit:
            break
    return tags


def _accept_page_url(url: str) -> str:
    """Keep an https URL taken from a page we already fetched. Do not fetch it again."""
    normalized = _normalize_url(url)
    if not normalized.startswith("https://"):
        return ""
    from apps.events.services.discovery_validate import discovery_url_is_public

    if not discovery_url_is_public(normalized):
        return ""
    return normalized[:1024]


def _same_site_url(url: str, event_url: str) -> str:
    """Keep an organiser link only when it lives on the already-checked event site."""
    accepted = _accept_page_url(url)
    if not accepted:
        return ""
    from urllib.parse import urlparse

    host = (urlparse(accepted).hostname or "").lower()
    event_host = (urlparse(event_url or "").hostname or "").lower()
    if not host or not event_host:
        return ""
    if host == event_host or host.endswith("." + event_host) or event_host.endswith("." + host):
        return accepted
    return ""


def _verified_url(url: str) -> str:
    normalized = _normalize_url(url)
    if not normalized:
        return ""
    from apps.events.services.discovery_validate import discovery_url_is_public

    if not discovery_url_is_public(normalized):
        logger.info("Discovery blocked non-public URL: %s", normalized)
        return ""
    if not getattr(settings, "DISCOVERY_VERIFY_URLS", True):
        return normalized
    if _verify_url_reachable(normalized):
        return normalized
    logger.info("Discovery dropped unreachable URL: %s", normalized)
    return ""


def _verified_citations(citations: list) -> list[str]:
    verified: list[str] = []
    for citation in citations or []:
        url = _verified_url(str(citation))
        if url:
            verified.append(url)
    return verified


def upcoming_discovered_events_filter(*, today: date | None = None):
    """Django Q filter for events that have not ended."""
    from django.db.models import Q

    ref = today or _discovery_today()
    return Q(end_date__gte=ref) | Q(end_date__isnull=True, start_date__gte=ref)


def mark_past_discovered_events_stale(workspace_id) -> int:
    """Mark ended discovered rows as STALE. Returns count updated."""
    from django.db.models import Q

    today = _discovery_today()
    past_q = Q(end_date__lt=today) | Q(end_date__isnull=True, start_date__lt=today)
    return (
        DiscoveredEvent.objects.filter(workspace_id=workspace_id)
        .exclude(status=DiscoveredEventStatus.CONVERTED)
        .exclude(status=DiscoveredEventStatus.STALE)
        .filter(past_q)
        .update(status=DiscoveredEventStatus.STALE, updated_at=timezone.now())
    )


def _parse_date(val) -> date | None:
    if not val:
        return None
    if isinstance(val, date):
        return val
    s = str(val).strip()
    try:
        return date.fromisoformat(s[:10])
    except ValueError:
        pass
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    logger.warning("Could not parse date: %r", val)
    return None


def _validate_row(raw: dict) -> DiscoveredEventRow | None:
    try:
        from apps.events.services.discovery_validate import (
            STATUS_REJECTED,
            build_validation_payload,
            corroborate_candidate,
            page_corroborate_enabled,
            require_source_url,
        )

        name = str(raw.get("event_name", "")).strip()
        if not name:
            return None
        score = int(raw.get("icp_fit_score", 0))
        if score < MIN_ICP_SCORE_FILTER:
            return None
        start = _parse_date(raw.get("start_date"))
        end = _parse_date(raw.get("end_date"))
        if not start:
            return None
        if not _is_upcoming_event(start, end):
            logger.info(
                "Skipping past discovered event %r (start=%s end=%s)",
                name,
                start,
                end,
            )
            return None
        if not _is_within_discovery_window(start):
            logger.info(
                "Skipping discovered event outside window %r (start=%s)",
                name,
                start,
            )
            return None
        venue = raw.get("venue") or {}
        if not isinstance(venue, dict):
            venue = {}
        event_url = _verified_url(str(raw.get("event_url", "")))
        registration_url = _verified_url(str(raw.get("registration_url", "")))
        source_citations = _verified_citations(raw.get("source_citations") or [])
        image_url = _verified_url(
            str(
                raw.get("image_url")
                or raw.get("cover_image_url")
                or raw.get("banner_url")
                or raw.get("logo_url")
                or ""
            ).strip()
        )[:1024]

        if require_source_url() and not event_url and not source_citations:
            logger.info("Skipping discovered event with no source URL: %r", name)
            return None

        validation_payload: dict[str, Any] = {}
        corr = None
        if page_corroborate_enabled():
            claimed = {
                "event_name": name,
                "start_date": start.isoformat() if start else None,
                "end_date": end.isoformat() if end else None,
                "event_url": event_url or (source_citations[0] if source_citations else ""),
                "registration_url": registration_url or "",
                "venue": {
                    "city": venue.get("city") or "",
                    "country": venue.get("country") or "",
                },
            }
            corr = corroborate_candidate(
                event_name=name,
                start_date=start,
                end_date=end,
                event_url=event_url,
                citations=source_citations,
                venue=venue,
                registration_url=registration_url,
            )
            validation_payload = build_validation_payload(corr, claimed=claimed)
            if corr.status == STATUS_REJECTED:
                logger.info(
                    "Rejecting discovered event %r after page corroboration: %s",
                    name,
                    [i.get("code") for i in corr.issues],
                )
                return None
            if corr.start_date:
                start = corr.start_date
            if corr.end_date is not None:
                end = corr.end_date
            if corr.event_url:
                event_url = corr.event_url
            # Always apply resolved registration (may clear hallucinated /register).
            registration_url = corr.registration_url or ""
            # Re-check window after date corrections
            if not _is_upcoming_event(start, end) or not _is_within_discovery_window(start):
                logger.info(
                    "Skipping discovered event %r after date correction left window",
                    name,
                )
                return None

        description = _clip_text(raw.get("description"), 1200)
        organizer_name = _clip_text(raw.get("organizer_name"), 255)
        model_organizer_url = str(raw.get("organizer_url") or "")
        organizer_url = ""
        event_format = _clean_format(raw.get("format"))
        audience = _clip_text(raw.get("audience"), 300)
        industry_tags = _clean_tags(raw.get("industry_tags"))
        speakers_highlight = _clean_tags(raw.get("speakers_highlight"), limit=5, length=80)
        # Model numbers are kept only when the already-fetched page confirms them.
        audience_size = None
        ticket_price: dict = {}
        enrichment_sources: dict = {}
        page = getattr(corr, "page", None)
        if page is not None and not page.error:
            from apps.events.services.discovery_enrich import enrich_from_page

            filled, enrichment_sources = enrich_from_page(
                {
                    "event_name": name,
                    "description": description,
                    "organizer_name": organizer_name,
                    "organizer_url": organizer_url,
                    "venue": venue,
                    "format": event_format,
                    "audience": audience,
                    "audience_size": None,
                    "ticket_price": {},
                    "image_url": image_url,
                    "industry_tags": industry_tags,
                    "speakers_highlight": speakers_highlight,
                },
                page,
            )
            description = _clip_text(filled.get("description"), 1200)
            organizer_name = _clip_text(filled.get("organizer_name"), 255)
            organizer_url = _accept_page_url(str(filled.get("organizer_url") or "")) or _same_site_url(
                model_organizer_url, event_url
            )
            venue = filled.get("venue") if isinstance(filled.get("venue"), dict) else venue
            event_format = _clean_format(filled.get("format")) or event_format
            audience = _clip_text(filled.get("audience"), 300) or audience
            if filled.get("audience_size"):
                audience_size = int(filled["audience_size"])
            if isinstance(filled.get("ticket_price"), dict) and filled.get("ticket_price"):
                ticket_price = filled["ticket_price"]
            if filled.get("image_url"):
                image_url = _accept_page_url(str(filled.get("image_url") or "")) or image_url
            if filled.get("speakers_highlight"):
                speakers_highlight = _clean_tags(filled.get("speakers_highlight"), limit=5, length=80)
            if filled.get("industry_tags"):
                industry_tags = _clean_tags(filled.get("industry_tags"))
        else:
            organizer_url = _same_site_url(model_organizer_url, event_url)

        return DiscoveredEventRow(
            event_name=name,
            start_date=start,
            end_date=end,
            region=str(venue.get("region") or raw.get("region", "")).lower()[:64],
            category=str(raw.get("category", ""))[:255],
            event_type=str(raw.get("event_type", ""))[:128],
            icp_fit_score=min(100, max(0, score)),
            icp_fit_reason=str(raw.get("icp_fit_reason", "")),
            event_url=event_url,
            registration_url=registration_url,
            venue=venue,
            booth_pricing=[],
            visitor_pass_pricing=[],
            sponsorship_options=[],
            contact=raw.get("contact") or {},
            estimated_budget={},
            lead_forecast={},
            source_citations=source_citations,
            data_freshness=str(raw.get("data_freshness", "")),
            notes=str(raw.get("notes", "")),
            expected_attendance=0,
            scale=str(raw.get("scale", "")),
            image_url=image_url,
            validation=validation_payload,
            description=description,
            organizer_name=organizer_name,
            organizer_url=organizer_url,
            event_format=event_format,
            audience=audience,
            audience_size=audience_size,
            ticket_price=ticket_price,
            industry_tags=industry_tags,
            speakers_highlight=speakers_highlight,
            enrichment_sources=enrichment_sources,
        )
    except Exception as exc:
        logger.warning(
            "Skipping malformed row %r: %s", raw.get("event_name"), exc, exc_info=True
        )
        return None


_PRESERVE_IF_EMPTY = (
    "short_description",
    "event_description",
    "organiser_name",
    "organiser_url",
    "format",
    "who_should_attend",
    "projected_attendees",
    "ticket_price_entry",
    "ticket_price_detail",
    "image_url",
    "industry_tags",
    "speaker_detail",
    "enrichment_sources",
    "logo_url",
)


def _curated_payload_fields(row: DiscoveredEventRow) -> dict:
    from apps.events.services.discovery_enrich import short_description, ticket_label

    description = (row.description or "").strip()
    entry, detail = ticket_label(row.ticket_price)
    venue = dict(row.venue or {})
    return {
        "short_description": short_description(description),
        "event_description": description[:1200],
        "organiser_name": (row.organizer_name or "")[:255],
        "organiser_url": (row.organizer_url or "")[:1000],
        "format": row.event_format or "",
        "who_should_attend": (row.audience or "")[:500],
        "projected_attendees": row.audience_size,
        "ticket_price_entry": entry,
        "ticket_price_detail": detail,
        "industry_tags": list(row.industry_tags or []),
        "speaker_detail": ", ".join(row.speakers_highlight or [])[:500],
        "logo_url": row.image_url or "",
        "venue": venue,
        "venue_name": str(venue.get("name") or "")[:255],
        "enrichment_sources": dict(row.enrichment_sources or {}),
    }


def _merge_enriched_payload(new_payload: dict, old_payload: dict) -> dict:
    merged = dict(new_payload or {})
    old = old_payload if isinstance(old_payload, dict) else {}
    for key in _PRESERVE_IF_EMPTY:
        current = merged.get(key)
        previous = old.get(key)
        if current in (None, "", [], {}) and previous not in (None, "", [], {}):
            merged[key] = previous
    new_venue = merged.get("venue") if isinstance(merged.get("venue"), dict) else {}
    old_venue = old.get("venue") if isinstance(old.get("venue"), dict) else {}
    if old_venue:
        venue = dict(old_venue)
        venue.update({k: v for k, v in new_venue.items() if v not in (None, "")})
        merged["venue"] = venue
        if not merged.get("venue_name") and venue.get("name"):
            merged["venue_name"] = venue.get("name")
    return merged


def upsert_discovered_events(
    workspace_id,
    items: list[dict],
    *,
    mark_others_stale: bool = True,
) -> tuple[dict, list[DiscoveredEventRow]]:
    """Validate and upsert discovered rows. Returns stats dict."""
    ws = Workspace.objects.get(id=workspace_id)
    stats = {
        "created": 0,
        "updated": 0,
        "stale": 0,
        "skipped": 0,
        "errors": 0,
        "expired": mark_past_discovered_events_stale(workspace_id),
    }

    validated: list[DiscoveredEventRow] = []
    for raw in items:
        row = _validate_row(raw or {})
        if row is None:
            stats["skipped"] += 1
        else:
            validated.append(row)

    seen_keys: set[str] = set()
    for row in validated:
        dedupe = DiscoveredEvent.make_dedupe_key(ws.id, row.event_name, row.start_date)
        seen_keys.add(dedupe)

        city = (row.venue.get("city") or "")[:128]
        country = (row.venue.get("country") or "")[:128]
        payload = {
            "event_name": row.event_name,
            "event_url": row.event_url,
            "registration_url": row.registration_url,
            "start_date": str(row.start_date) if row.start_date else None,
            "end_date": str(row.end_date) if row.end_date else None,
            "venue": row.venue,
            "category": row.category,
            "event_type": row.event_type,
            "scale": row.scale,
            "expected_attendance": row.expected_attendance,
            "icp_fit_score": row.icp_fit_score,
            "icp_fit_reason": row.icp_fit_reason,
            "booth_pricing": row.booth_pricing,
            "visitor_pass_pricing": row.visitor_pass_pricing,
            "sponsorship_options": row.sponsorship_options,
            "contact": row.contact,
            "estimated_budget": row.estimated_budget,
            "lead_forecast": row.lead_forecast,
            "source_citations": row.source_citations,
            "data_freshness": row.data_freshness,
            "notes": row.notes,
            "image_url": row.image_url,
            "validation": row.validation or {},
            **_curated_payload_fields(row),
        }
        defaults = {
            "event_name": row.event_name[:512],
            "start_date": row.start_date,
            "end_date": row.end_date,
            "region": row.region,
            "category": row.category,
            "event_type": row.event_type,
            "city": city,
            "country": country,
            "icp_fit_score": row.icp_fit_score,
            "payload": payload,
            "schema_version": CURRENT_SCHEMA_VERSION,
            "data_freshness_date": _parse_date(row.data_freshness),
            "fetched_at": timezone.now(),
        }

        try:
            obj, created = DiscoveredEvent.objects.get_or_create(
                workspace=ws,
                dedupe_key=dedupe,
                defaults={
                    **defaults,
                    "status": DiscoveredEventStatus.SUGGESTED,
                },
            )
            if created:
                stats["created"] += 1
            elif obj.status == DiscoveredEventStatus.CONVERTED:
                obj.fetched_at = timezone.now()
                obj.save(update_fields=["fetched_at", "updated_at"])
                stats["skipped"] += 1
            elif obj.status == DiscoveredEventStatus.DISMISSED:
                # User dismissed — do not resurrect on re-search.
                stats["skipped"] += 1
            else:
                # Preserve human "Confirm & remove warning" across re-search.
                existing_payload = (
                    obj.payload if isinstance(obj.payload, dict) else {}
                )
                existing_validation = (
                    existing_payload.get("validation")
                    if isinstance(existing_payload.get("validation"), dict)
                    else {}
                )
                review = (
                    existing_validation.get("review")
                    if isinstance(existing_validation.get("review"), dict)
                    else {}
                )
                if (
                    review.get("action") == "confirmed"
                    and (existing_validation.get("status") or "") == "verified"
                ):
                    merged_payload = dict(defaults.get("payload") or {})
                    merged_payload["validation"] = existing_validation
                    if existing_payload.get("directory_submission"):
                        merged_payload["directory_submission"] = existing_payload[
                            "directory_submission"
                        ]
                    defaults["payload"] = merged_payload
                defaults["payload"] = _merge_enriched_payload(
                    defaults.get("payload") or {},
                    existing_payload,
                )
                for attr, val in defaults.items():
                    setattr(obj, attr, val)
                obj.staleness_count = 0
                obj.status = DiscoveredEventStatus.SUGGESTED
                obj.save()
                stats["updated"] += 1
        except Exception as exc:
            logger.error(
                "Error upserting event %r: %s", row.event_name, exc, exc_info=True
            )
            stats["errors"] += 1

    if mark_others_stale:
        stale_qs = (
            DiscoveredEvent.objects.filter(workspace=ws)
            .exclude(dedupe_key__in=seen_keys)
            .exclude(status=DiscoveredEventStatus.CONVERTED)
            .exclude(status=DiscoveredEventStatus.DISMISSED)
        )
        for obj in stale_qs:
            obj.staleness_count += 1
            if obj.staleness_count >= 3:
                obj.status = DiscoveredEventStatus.STALE
            obj.save(update_fields=["staleness_count", "status", "updated_at"])
            stats["stale"] += 1

    return stats, validated


def map_payload_to_event_data(payload: dict, user_email: str) -> dict[str, Any]:
    """Shape for EventSerializer / create payload from AI payload JSON."""
    p = payload or {}
    venue = p.get("venue") or {}
    lines = _description_lines_from_payload(p)

    event_url = _normalize_url(str(p.get("event_url", "")))
    registration_url = _normalize_url(str(p.get("registration_url", "")))
    image_url = _normalize_url(
        str(
            p.get("image_url")
            or p.get("cover_image_url")
            or p.get("banner_url")
            or p.get("logo_url")
            or ""
        )
    )
    source_citations = [
        normalized
        for citation in (p.get("source_citations") or [])
        if (normalized := _normalize_url(str(citation)))
    ]

    coords = venue.get("coordinates") or {}
    map_link = ""
    if coords.get("lat") is not None and coords.get("lng") is not None:
        map_link = f"https://www.google.com/maps?q={coords['lat']},{coords['lng']}"

    return {
        "name": (p.get("event_name") or "Untitled event")[:255],
        "description": "\n\n".join(lines),
        "start_date": p.get("start_date"),
        "end_date": p.get("end_date"),
        "timezone": p.get("timezone") or "UTC",
        "venue_name": (venue.get("name") or "")[:255],
        "city": (venue.get("city") or "")[:100],
        "state": (venue.get("state") or "")[:100],
        "country": (venue.get("country") or "")[:100],
        "map_link": map_link[:1000] if map_link else "",
        "cover_image": image_url,
        "allocated_budget": 0,
        "expected_leads": 0,
        "expected_demo_bookings": 0,
        "expected_revenue": 0,
        "status": "active",
        "organizer": [user_email],
        "invited_users": [],
        "custom_fields_data": {
            "source_citations": source_citations,
            "discovered_payload": p,
            "icp_fit_reason": str(p.get("icp_fit_reason") or ""),
            "discovered_event_type": str(p.get("event_type") or ""),
            "event_url": event_url,
            "registration_url": registration_url,
        },
    }


def confirm_discovered_event(row: DiscoveredEvent, user) -> DiscoveredEvent:
    """Human-confirm a needs_review row → verified and clear soft warnings."""
    payload = dict(row.payload or {})
    validation = dict(payload.get("validation") or {})
    previous = validation.get("status") or ""
    prior_issues = list(validation.get("issues") or [])
    validation["status"] = "verified"
    # Keep audit trail of what the reviewer cleared.
    if prior_issues:
        validation["resolved_issues"] = prior_issues
    validation["issues"] = []
    validation["review"] = {
        "action": "confirmed",
        "previous_status": previous,
        "cleared_issue_codes": [i.get("code") for i in prior_issues if isinstance(i, dict)],
        "by": getattr(user, "email", None) or str(getattr(user, "pk", "")),
        "at": timezone.now().isoformat(),
    }
    payload["validation"] = validation
    row.payload = payload
    if row.status == DiscoveredEventStatus.DISMISSED:
        row.status = DiscoveredEventStatus.SUGGESTED
        row.save(update_fields=["payload", "status", "updated_at"])
    else:
        row.save(update_fields=["payload", "updated_at"])

    # Keep linked Unpublished directory draft in sync when present.
    submission = payload.get("directory_submission") if isinstance(payload, dict) else None
    entry_id = (submission or {}).get("entry_id") if isinstance(submission, dict) else None
    if entry_id:
        try:
            from apps.platform.models.event_directory import EventDirectoryEntry

            entry = EventDirectoryEntry.objects.filter(id=entry_id).first()
            if entry is not None:
                entry_payload = dict(entry.payload or {})
                entry_payload["discovered_validation_status"] = "verified"
                entry_payload["discovered_review"] = validation.get("review") or {}
                entry.payload = entry_payload
                entry.save(update_fields=["payload", "updated_at"])
        except Exception:
            logger.exception(
                "Failed to sync directory entry %s after confirm for %s",
                entry_id,
                row.id,
            )

    return row


def dismiss_discovered_event(row: DiscoveredEvent, user) -> DiscoveredEvent:
    """Hide an AI row from Discover (persists across re-search)."""
    if row.status == DiscoveredEventStatus.CONVERTED:
        raise ValueError("Cannot dismiss a converted event")
    payload = dict(row.payload or {})
    validation = dict(payload.get("validation") or {})
    validation["review"] = {
        "action": "dismissed",
        "previous_status": validation.get("status") or "",
        "by": getattr(user, "email", None) or str(getattr(user, "pk", "")),
        "at": timezone.now().isoformat(),
    }
    payload["validation"] = validation
    row.payload = payload
    row.status = DiscoveredEventStatus.DISMISSED
    row.save(update_fields=["payload", "status", "updated_at"])
    return row


def map_discovered_row_to_event_data(row: DiscoveredEvent, user_email: str) -> dict[str, Any]:
    """Merge stored denormalised fields with payload for create/prefill."""
    p = dict(row.payload or {})
    if row.event_name:
        p["event_name"] = row.event_name
    if row.event_type and not p.get("event_type"):
        p["event_type"] = row.event_type
    base = map_payload_to_event_data(p, user_email)
    base["custom_fields_data"] = {
        **(base.get("custom_fields_data") or {}),
        "discovered_event_id": str(row.id),
        "icp_fit_score": row.icp_fit_score,
    }
    return base


def run_discovery_for_workspace(workspace_id, *, deep_search: bool = False) -> dict:
    workspace = Workspace.objects.get(id=workspace_id)
    icp = WorkspaceICPConfig.objects.filter(workspace=workspace).first()
    items, provider = fetch_discovery_candidates(
        workspace, icp, deep_search=deep_search
    )
    stats, _validated = upsert_discovered_events(workspace.id, items)
    stats["provider"] = provider
    return stats


def run_prompt_discovery_for_workspace(
    workspace_id,
    prompt: str,
    *,
    deep_search: bool = False,
    user=None,
    auto_submit: bool = True,
    icp_profile=None,
) -> dict:
    """Run AI discovery for a user prompt; upsert without marking other rows stale.

    ``icp_profile`` searches for that ICP profile instead of the workspace default.
    """
    from apps.workspaces.services.icp_profiles import discovery_icp_config

    query = (prompt or "").strip()
    if not query:
        raise ValueError("Search prompt is required")
    if len(query) > 2000:
        raise ValueError("Search prompt must be 2000 characters or fewer")

    workspace = Workspace.objects.get(id=workspace_id)
    icp = discovery_icp_config(workspace.id, icp_profile)
    items, provider = fetch_discovery_candidates(
        workspace,
        icp,
        deep_search=deep_search,
        user_query=query,
    )
    stats, validated_rows = upsert_discovered_events(
        workspace.id, items, mark_others_stale=False
    )
    stats["provider"] = provider
    stats["prompt"] = query

    matched_ids: list[str] = []
    for row in validated_rows:
        dedupe = DiscoveredEvent.make_dedupe_key(
            workspace.id, row.event_name, row.start_date
        )
        obj = DiscoveredEvent.objects.filter(
            workspace_id=workspace.id,
            dedupe_key=dedupe,
        ).first()
        if obj:
            matched_ids.append(str(obj.id))
    stats["matched_ids"] = matched_ids

    # Directory drafts are saved after the search is marked done, unless the
    # caller is the synchronous search path.
    if auto_submit:
        try:
            from apps.events.services.discovered_to_directory import (
                auto_submit_matched_to_directory,
            )

            directory_stats = auto_submit_matched_to_directory(
                workspace.id,
                matched_ids,
                prompt=query,
                actor=user,
            )
            stats["directory"] = directory_stats.get("stats") or {}
        except Exception:
            logger.exception(
                "Auto-submit discovered → directory failed for workspace %s",
                workspace_id,
            )
            stats["directory"] = {"errors": 1}

    return stats
