"""Rank curated EventDirectoryEntry rows for a workspace ICP."""

from __future__ import annotations

import logging
import re
from datetime import date
from types import SimpleNamespace
from typing import Any

from django.db.models import Q, QuerySet
from django.utils import timezone

from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.workspaces.models import WorkspaceICPConfig
from apps.workspaces.services.icp_profiles import discovery_icp_config

logger = logging.getLogger(__name__)

# Loose region slug → location substrings often used in directory exports
# Loose region slug → location substrings often used in directory exports
_REGION_LOCATION_HINTS: dict[str, tuple[str, ...]] = {
    "north_america": (
        "north_america",
        "north america",
        "america",
        "usa",
        "united states",
        "us",
        "canada",
        "mexico",
        "boston",
        "new york",
        "nyc",
        "san francisco",
        "sf",
        "austin",
        "chicago",
        "seattle",
        "dallas",
        "houston",
        "san jose",
        "los angeles",
        "la",
        "san diego",
        "phoenix",
        "philadelphia",
        "san antonio",
        "washington",
        "dc",
        "nashville",
        "denver",
        "utah",
        "orlando",
        "miami",
        "atlanta",
        "vegas",
        "las vegas",
        "california",
        "ca",
        "texas",
        "tx",
        "toronto",
        "vancouver",
        "montreal",
        "minneapolis",
        "detroit",
        "salt lake city",
        "raleigh",
        "charlotte",
        "portland",
        "pittsburgh",
        "tampa",
        "ny",
    ),
    "europe": (
        "europe",
        "eu",
        "uk",
        "united kingdom",
        "london",
        "paris",
        "berlin",
        "amsterdam",
        "barcelona",
        "madrid",
        "dublin",
        "stockholm",
        "munich",
        "frankfurt",
        "copenhagen",
        "zurich",
        "milan",
        "rome",
        "lisbon",
        "vienna",
        "brussels",
        "helsinki",
        "oslo",
        "prague",
        "warsaw",
        "france",
        "germany",
        "spain",
        "netherlands",
        "italy",
        "sweden",
        "switzerland",
        "ireland",
        "ukraine",
        "poland",
    ),
    "asia": (
        "asia",
        "apac",
        "southeast asia",
        "south east asia",
        "southeast",
        "se asia",
        "singapore",
        "tokyo",
        "japan",
        "hong kong",
        "seoul",
        "shanghai",
        "beijing",
        "bangalore",
        "bengaluru",
        "mumbai",
        "delhi",
        "new delhi",
        "chennai",
        "hyderabad",
        "pune",
        "kolkata",
        "ahmedabad",
        "india",
        "china",
        "korea",
        "south korea",
        "bangkok",
        "thailand",
        "jakarta",
        "indonesia",
        "taiwan",
        "taipei",
        "sydney",
        "melbourne",
        "brisbane",
        "australia",
        "new zealand",
        "auckland",
        "vietnam",
        "ho chi minh",
        "philippines",
        "manila",
        "malaysia",
        "kuala lumpur",
    ),
    "middle_east": (
        "middle_east",
        "middle east",
        "mea",
        "africa",
        "dubai",
        "abu dhabi",
        "uae",
        "united arab emirates",
        "riyadh",
        "saudi",
        "saudi arabia",
        "israel",
        "tel aviv",
        "qatar",
        "doha",
        "egypt",
        "cairo",
        "nigeria",
        "lagos",
        "kenya",
        "nairobi",
        "south africa",
        "johannesburg",
        "cape town",
    ),
    "latam": (
        "latam",
        "latin america",
        "latin_america",
        "brazil",
        "sao paulo",
        "rio de janeiro",
        "mexico",
        "mexico city",
        "argentina",
        "buenos aires",
        "chile",
        "santiago",
        "colombia",
        "bogota",
        "peru",
        "lima",
    ),
}

_KNOWN_CITIES: dict[str, tuple[str, ...]] = {
    "north_america": (
        "boston",
        "new york",
        "nyc",
        "san francisco",
        "sf",
        "austin",
        "chicago",
        "seattle",
        "dallas",
        "houston",
        "san jose",
        "los angeles",
        "la",
        "san diego",
        "phoenix",
        "philadelphia",
        "san antonio",
        "washington",
        "dc",
        "nashville",
        "denver",
        "orlando",
        "miami",
        "atlanta",
        "vegas",
        "las vegas",
        "toronto",
        "vancouver",
        "montreal",
        "minneapolis",
        "detroit",
        "salt lake city",
        "raleigh",
        "charlotte",
        "portland",
        "pittsburgh",
        "tampa",
    ),
    "europe": (
        "london",
        "paris",
        "berlin",
        "amsterdam",
        "barcelona",
        "madrid",
        "dublin",
        "stockholm",
        "munich",
        "frankfurt",
        "copenhagen",
        "zurich",
        "milan",
        "rome",
        "lisbon",
        "vienna",
        "brussels",
        "helsinki",
        "oslo",
        "prague",
        "warsaw",
    ),
    "asia": (
        "singapore",
        "tokyo",
        "hong kong",
        "seoul",
        "shanghai",
        "beijing",
        "bangalore",
        "bengaluru",
        "mumbai",
        "delhi",
        "new delhi",
        "chennai",
        "hyderabad",
        "pune",
        "kolkata",
        "ahmedabad",
        "bangkok",
        "jakarta",
        "taipei",
        "sydney",
        "melbourne",
        "brisbane",
        "auckland",
        "ho chi minh",
        "manila",
        "kuala lumpur",
    ),
    "latam": (
        "sao paulo",
        "rio de janeiro",
        "mexico city",
        "buenos aires",
        "santiago",
        "bogota",
        "lima",
    ),
    "middle_east": (
        "dubai",
        "abu dhabi",
        "riyadh",
        "tel aviv",
        "doha",
        "cairo",
        "lagos",
        "nairobi",
        "johannesburg",
        "cape town",
    ),
}


# Words that rarely help match curated catalog rows in NL prompts.
_PROMPT_STOPWORDS = frozenset(
    {
        "a",
        "an",
        "the",
        "and",
        "or",
        "for",
        "of",
        "in",
        "on",
        "at",
        "to",
        "with",
        "from",
        "by",
        "under",
        "over",
        "near",
        "around",
        "about",
        "my",
        "our",
        "your",
        "me",
        "us",
        "looking",
        "find",
        "show",
        "shows",
        "search",
        "top",
        "best",
        "biggest",
        "largest",
        "leading",
        "major",
        "key",
        "popular",
        "important",
        "exhibition",
        "exhibitions",
        "fair",
        "fairs",
        "festival",
        "festivals",
        "tradeshow",
        "tradeshows",
        "meetup",
        "meetups",
        "forum",
        "forums",
        "convention",
        "conventions",
        "congress",
        "symposium",
        "workshop",
        "workshops",
        "networking",
        "list",
        "any",
        "all",
        "some",
        "which",
        "what",
        "where",
        "when",
        "held",
        "happening",
        "attend",
        "visit",
        "global",
        "international",
        "annual",
        "want",
        "need",
        "please",
        "event",
        "events",
        "conference",
        "conferences",
        "summit",
        "summits",
        "expo",
        "expos",
        "trade",
        "booth",
        "budget",
        "budgets",
        "this",
        "that",
        "these",
        "those",
        "month",
        "months",
        "year",
        "years",
        "week",
        "weeks",
        "today",
        "upcoming",
        "next",
        "coming",
        "now",
    }
)


def _tokens(*values: Any) -> set[str]:
    out: set[str] = set()
    for value in values:
        if value is None:
            continue
        if isinstance(value, (list, tuple, set)):
            for item in value:
                out |= _tokens(item)
            continue
        text = str(value).strip().lower()
        if not text:
            continue
        out.add(text)
        for part in re.split(r"[^a-z0-9]+", text):
            if len(part) >= 3:
                out.add(part)
    return out


def prompt_search_tokens(query: str | None) -> list[str]:
    """Tokenize an NL discover prompt for directory text search."""
    text = (query or "").strip().lower()
    if not text:
        return []
    parts = [p for p in re.split(r"[^a-z0-9]+", text) if p]
    tokens: list[str] = []
    seen: set[str] = set()
    for part in parts:
        if part in _PROMPT_STOPWORDS:
            continue
        if len(part) < 2:
            continue
        # Keep short industry/geo tokens; drop other 2-letter noise.
        if len(part) == 2 and part not in {"ai", "uk", "eu", "us", "hr"}:
            continue
        if part in seen:
            continue
        seen.add(part)
        tokens.append(part)
    return tokens[:12]


_SOFT_PROMPT_TOKENS = frozenset({"b2b", "b2c"})
# Generic "technology/tech" is implied by verticals like hr / fintech / martech.
_GENERIC_TECH_TOKENS = frozenset({"technology", "tech", "technologies"})
_VERTICAL_TOPIC_TOKENS = frozenset(
    {
        "hr",
        "saas",
        "fintech",
        "martech",
        "cyber",
        "security",
        "healthcare",
        "ai",
        "marketing",
        "retail",
        "automotive",
    }
)


def _is_soft_prompt_token(token: str, *, all_tokens: list[str] | None = None) -> bool:
    """Budget / market-qualifier tokens boost ranking but should not gate filters."""
    t = (token or "").strip().lower()
    if t in _SOFT_PROMPT_TOKENS:
        return True
    if (
        t in _GENERIC_TECH_TOKENS
        and all_tokens
        and any(v in all_tokens for v in _VERTICAL_TOPIC_TOKENS)
    ):
        return True
    return bool(re.fullmatch(r"\d{2,4}k?", t))


def prompt_topic_tokens(
    query: str | None,
    tokens: list[str] | None = None,
) -> list[str]:
    """Industry/topic tokens that every listed event must match."""
    toks = tokens if tokens is not None else prompt_search_tokens(query)
    loc = _location_token_set()
    return [
        t
        for t in toks
        if not _is_soft_prompt_token(t, all_tokens=toks) and t not in loc
    ]


_LOCATION_EXTRA_TOKENS = frozenset(
    {
        "united",
        "states",
        "america",
        "kingdom",
        "north",
        "south",
        "east",
        "west",
        "middle",
        "southeast",
    }
)
_TOPIC_SYNONYMS: dict[str, tuple[str, ...]] = {
    "saas": ("software as a service", "b2b software", "cloud software"),
    "cyber": ("cybersecurity", "cyber security", "infosec", "information security"),
    "security": ("cybersecurity", "infosec", "information security"),
    "fintech": (
        "financial technology",
        "fin tech",
        "regtech",
        "reg tech",
        "banking technology",
        "payments",
        "bfsi",
    ),
    "jewelry": ("jewellery",),
    "jewellery": ("jewelry",),
    "exhibition": ("expo", "trade show", "tradeshow"),
    "expo": ("exhibition", "trade show", "tradeshow"),
    "hr": ("human resources", "hrtech", "hr tech", "people operations"),
    "technology": ("tech", "technologies"),
    "ai": ("artificial intelligence", "machine learning", "generative ai"),
    "healthcare": ("health care", "healthtech", "medtech"),
    "martech": ("marketing technology", "marketing tech"),
}
_LOCATION_TOKEN_SET: set[str] | None = None


def _location_token_set() -> set[str]:
    global _LOCATION_TOKEN_SET
    if _LOCATION_TOKEN_SET is None:
        out = set(_LOCATION_EXTRA_TOKENS)
        for key, hints in _REGION_LOCATION_HINTS.items():
            out.add(key)
            for hint in hints:
                out.update(
                    part
                    for part in re.split(r"[^a-z0-9]+", hint)
                    if len(part) >= 2
                )
        for key, cities in _KNOWN_CITIES.items():
            out.add(key)
            for city in cities:
                out.update(
                    part
                    for part in re.split(r"[^a-z0-9]+", city)
                    if len(part) >= 2
                )
        _LOCATION_TOKEN_SET = out
    return _LOCATION_TOKEN_SET


def _token_matches_text(token: str, hay: str, compact: str) -> bool:
    t = (token or "").strip().lower()
    if not t:
        return False
    if len(t) <= 2:
        if re.search(rf"\b{re.escape(t)}\b", hay):
            return True
    elif re.search(rf"\b{re.escape(t)}", hay) or t in compact:
        return True
    for syn in _TOPIC_SYNONYMS.get(t, ()):
        phrase = syn.lower()
        if phrase in hay or phrase.replace(" ", "") in compact:
            return True
    return False


def entry_matches_topic_tokens(entry: Any, topic_tokens: list[str]) -> bool:
    if not topic_tokens:
        return True
    hay = _entry_topic_haystack(entry)
    compact = re.sub(r"[^a-z0-9]+", "", hay)
    verticals = [t for t in topic_tokens if t in _VERTICAL_TOPIC_TOKENS]
    others = [t for t in topic_tokens if t not in _VERTICAL_TOPIC_TOKENS]
    # "ai and saas" → match either vertical (not require both on every card).
    if verticals:
        if not any(_token_matches_text(t, hay, compact) for t in verticals):
            return False
    return all(_token_matches_text(t, hay, compact) for t in others)


def as_prompt_entry(obj: Any) -> Any:
    """Normalize directory or AI-discovered rows for prompt matching."""
    if getattr(obj, "name", None):
        return obj
    payload = getattr(obj, "payload", {})
    if not isinstance(payload, dict):
        payload = {}
    return SimpleNamespace(
        name=getattr(obj, "event_name", "") or "",
        slug="",
        location=" ".join(
            str(part)
            for part in (
                getattr(obj, "city", None),
                getattr(obj, "country", None),
                getattr(obj, "region", None),
            )
            if part
        ),
        industry=getattr(obj, "category", "") or "",
        format=getattr(obj, "event_type", "") or "",
        audience_segment="",
        price_bracket="",
        organiser_name="",
        short_description=str(payload.get("icp_fit_reason") or payload.get("notes") or ""),
        meta_title="",
        meta_description="",
        payload=payload,
        region=getattr(obj, "region", "") or "",
        city=getattr(obj, "city", "") or "",
        country=getattr(obj, "country", "") or "",
    )


def row_matches_discover_prompt(obj: Any, prompt: str | None) -> bool:
    query = (prompt or "").strip()
    if not query:
        return True
    entry = as_prompt_entry(obj)
    tokens = prompt_search_tokens(query)
    if not tokens:
        return True
    topics = prompt_topic_tokens(query, tokens)
    if topics and not entry_matches_topic_tokens(entry, topics):
        return False
    if detect_prompt_regions(query) or detect_prompt_cities(query):
        return score_entry_for_prompt(entry, tokens, prompt=query) > 0
    return True


def prefer_available_prompt_rows(rows: list[Any], prompt: str | None) -> list[Any]:
    """Keep exact prompt matches. If none exist, keep upcoming rows in the named city."""
    strict = [row for row in rows if row_matches_discover_prompt(row, prompt)]
    if strict or not detect_prompt_cities(prompt):
        return strict
    tokens = prompt_search_tokens(prompt)
    return [
        row
        for row in rows
        if score_entry_for_prompt(as_prompt_entry(row), tokens, prompt=prompt) > 0
    ]


def _ai_row_is_upcoming(row: Any, today: date) -> bool:
    end = getattr(row, "end_date", None)
    start = getattr(row, "start_date", None)
    if end is not None:
        return end >= today
    if start is not None:
        return start >= today
    return True


def _ai_row_matches_place(row: Any, prompt: str | None) -> bool:
    """Keep the row unless the prompt names a place the row is outside."""
    cities = detect_prompt_cities(prompt)
    regions = detect_prompt_regions(prompt)
    if not cities and not regions:
        return True
    entry = as_prompt_entry(row)
    hay = _entry_search_haystack(entry)
    if cities and not any(_test_hint_match(city, hay) for city in cities):
        return False
    if not regions:
        return True
    entry_region = get_entry_region(entry)
    if entry_region and entry_region not in regions:
        return False
    if entry_region:
        return True
    for region_key in regions:
        for hint in _REGION_LOCATION_HINTS.get(region_key) or ():
            if _test_hint_match(hint, hay):
                return True
    return False


def filter_ai_prompt_rows(rows: list[Any], prompt: str | None, *, today: date | None = None) -> list[Any]:
    """Upcoming AI rows in the named place. The provider already judged the topic."""
    from apps.events.models.discovered_event import DiscoveredEventStatus

    current = today or timezone.localdate()
    tokens = prompt_search_tokens(prompt)
    kept = []
    for row in rows or []:
        if getattr(row, "status", None) == DiscoveredEventStatus.DISMISSED:
            continue
        if not _ai_row_is_upcoming(row, current):
            continue
        if not _ai_row_matches_place(row, prompt):
            continue
        kept.append(row)
    kept.sort(
        key=lambda row: (
            -score_entry_for_prompt(as_prompt_entry(row), tokens, prompt=prompt),
            str(getattr(row, "event_name", None) or getattr(row, "name", None) or ""),
        )
    )
    return kept


_PRONOUN_BEFORE_US = {
    "for",
    "near",
    "show",
    "shows",
    "with",
    "about",
    "join",
    "contact",
    "help",
    "tell",
    "give",
    "to",
    "by",
    "from",
}


def _test_hint_match(hint: str, text: str) -> bool:
    pattern = r"\b" + re.escape(hint) + r"\b"
    for match in re.finditer(pattern, text):
        if hint == "us":
            start = match.start()
            prefix = text[:start].rstrip()
            words = prefix.split()
            if words and words[-1].lower() in _PRONOUN_BEFORE_US:
                continue
        # "latin america" must not count as North America via bare "america".
        if hint == "america":
            start = match.start()
            prefix = text[:start].rstrip()
            words = prefix.split()
            if words and words[-1].lower() == "latin":
                continue
        return True
    return False


def detect_prompt_cities(query: str | None) -> list[str]:
    text = (query or "").strip().lower()
    if not text:
        return []
    found: list[str] = []
    for city_hints in _KNOWN_CITIES.values():
        for city in city_hints:
            if _test_hint_match(city, text):
                if city not in found:
                    found.append(city)
    return found


def detect_prompt_regions(query: str | None) -> list[str]:
    text = (query or "").strip().lower()
    if not text:
        return []
    found = set()
    for region_key, hints in _REGION_LOCATION_HINTS.items():
        for hint in hints:
            if _test_hint_match(hint, text):
                found.add(region_key)
                if region_key in ("asia", "apac"):
                    found.add("asia")
                    found.add("apac")
                if region_key in ("middle_east", "mea"):
                    found.add("middle_east")
                    found.add("mea")
                break
    for region_key, city_hints in _KNOWN_CITIES.items():
        for city in city_hints:
            if _test_hint_match(city, text):
                found.add(region_key)
                if region_key in ("asia", "apac"):
                    found.add("asia")
                    found.add("apac")
                if region_key in ("middle_east", "mea"):
                    found.add("middle_east")
                    found.add("mea")
                break
    return list(found)


def get_entry_region(entry: Any) -> str | None:
    reg = getattr(entry, "region", None)
    payload = getattr(entry, "payload", {}) if isinstance(getattr(entry, "payload", {}), dict) else {}
    venue = payload.get("venue") if isinstance(payload.get("venue"), dict) else {}
    enriched = payload.get("enriched") if isinstance(payload.get("enriched"), dict) else {}
    if not reg and payload:
        reg = payload.get("region") or venue.get("region") or enriched.get("region")
    if reg:
        r_str = str(reg).strip().lower()
        if r_str in ("north_america", "us", "usa", "united_states", "north america"):
            return "north_america"
        if r_str in ("europe", "eu", "uk", "united kingdom"):
            return "europe"
        if r_str in ("asia", "apac", "australia"):
            return "asia"
        if r_str in ("latam", "latin_america", "latin america"):
            return "latam"
        if r_str in ("middle_east", "mea", "africa", "middle east"):
            return "middle_east"

    hay = " ".join([
        str(getattr(entry, "location", "") or ""),
        str(getattr(entry, "city", "") or ""),
        str(getattr(entry, "country", "") or ""),
        str(payload.get("location") or ""),
        str(payload.get("city") or ""),
        str(payload.get("country") or ""),
        str(venue.get("name") or ""),
        str(venue.get("city") or ""),
        str(venue.get("state") or ""),
        str(venue.get("country") or ""),
        str(enriched.get("city") or ""),
        str(enriched.get("country") or ""),
    ]).lower()

    for region_key, hints in _REGION_LOCATION_HINTS.items():
        for hint in hints:
            if _test_hint_match(hint, hay):
                return region_key
    return None


def _directory_token_q(token: str) -> Q:
    """Match one prompt token across curated directory fields."""
    t = (token or "").strip().lower()
    if not t:
        return Q(pk__in=[])
    base_q = (
        Q(name__icontains=t)
        | Q(slug__icontains=t)
        | Q(location__icontains=t)
        | Q(industry__icontains=t)
        | Q(format__icontains=t)
        | Q(audience_segment__icontains=t)
        | Q(price_bracket__icontains=t)
        | Q(organiser_name__icontains=t)
        | Q(short_description__icontains=t)
        | Q(meta_title__icontains=t)
        | Q(meta_description__icontains=t)
        | Q(payload__icontains=t)
    )
    region_tokens = {
        "north_america", "us", "usa", "united_states",
        "europe", "eu", "uk", "united_kingdom",
        "asia", "apac", "australia",
        "latam", "latin_america",
        "middle_east", "mea", "africa",
    }
    if t in region_tokens:
        for region_key, hints in _REGION_LOCATION_HINTS.items():
            if t in hints or t in (region_key, "apac", "eu", "uk", "us", "usa", "mea"):
                hint_q = Q()
                for hint in hints[:10]:
                    hint_q |= Q(location__icontains=hint) | Q(payload__icontains=hint)
                base_q |= hint_q
                break

    return base_q


def _entry_search_haystack(entry: Any) -> str:
    payload = getattr(entry, "payload", {}) if isinstance(getattr(entry, "payload", {}), dict) else {}
    enriched = payload.get("enriched") if isinstance(payload.get("enriched"), dict) else {}
    venue = payload.get("venue") if isinstance(payload.get("venue"), dict) else {}
    parts = [
        getattr(entry, "name", None),
        getattr(entry, "slug", None),
        getattr(entry, "location", None),
        getattr(entry, "industry", None),
        getattr(entry, "format", None),
        getattr(entry, "audience_segment", None),
        getattr(entry, "price_bracket", None),
        getattr(entry, "organiser_name", None),
        getattr(entry, "short_description", None),
        getattr(entry, "meta_title", None),
        getattr(entry, "meta_description", None),
        enriched.get("city"),
        enriched.get("country"),
        enriched.get("region"),
        venue.get("name"),
        venue.get("city"),
        venue.get("state"),
        venue.get("country"),
        venue.get("region"),
        payload.get("event_description"),
        payload.get("Event Description"),
        payload.get("who_should_attend"),
        payload.get("Who should attend"),
        payload.get("category"),
        payload.get("location"),
    ]
    return " ".join(str(p) for p in parts if p).lower()


def _entry_topic_haystack(entry: Any) -> str:
    """
    Primary identity fields for industry topic gating.

    Mega-shows often laundry-list every vertical in the blurb ("…and HR technology").
    Topic filters must not treat that as the event's industry.
    """
    payload = getattr(entry, "payload", {}) if isinstance(getattr(entry, "payload", {}), dict) else {}
    parts = [
        getattr(entry, "name", None),
        getattr(entry, "slug", None),
        getattr(entry, "industry", None),
        getattr(entry, "meta_title", None),
        payload.get("category"),
        payload.get("industry"),
    ]
    return " ".join(str(p) for p in parts if p).lower()


def score_entry_for_prompt(
    entry: EventDirectoryEntry,
    tokens: list[str],
    prompt: str | None = None,
) -> int:
    """Boost curated rows that match NL prompt tokens while respecting region and city limits."""
    if not tokens:
        return 0
    target_regions = detect_prompt_regions(prompt) if prompt else []
    target_cities = detect_prompt_cities(prompt) if prompt else []
    entry_region = get_entry_region(entry)
    hay = _entry_search_haystack(entry)

    if target_cities:
        matches_city = any(_test_hint_match(c, hay) for c in target_cities)
        if not matches_city:
            return 0

    if target_regions:
        if entry_region and entry_region not in target_regions:
            return 0
        if not entry_region:
            matches_target = False
            for tr in target_regions:
                hints = _REGION_LOCATION_HINTS.get(tr) or ()
                for hint in hints:
                    if _test_hint_match(hint, hay):
                        matches_target = True
                        break
                if matches_target:
                    break
            if not matches_target:
                return 0

    hay = _entry_search_haystack(entry)
    compact = re.sub(r"[^a-z0-9]+", "", hay)
    name = (getattr(entry, "name", None) or "").lower()
    industry = (getattr(entry, "industry", None) or "").lower()
    score = 0
    for token in tokens:
        if token in hay or token in compact:
            score += 18
        if token in name:
            score += 12
        if token in industry or token.replace(" ", "-") in industry:
            score += 10
        # "cyber" + "security" vs industry "cybersecurity"
        if len(token) >= 4 and token in compact:
            score += 4

    if target_regions and entry_region and entry_region in target_regions:
        score += 40
    return score


def _payload_text(payload: dict[str, Any], *keys: str) -> str:
    for key in keys:
        value = payload.get(key)
        if value is None:
            continue
        text = str(value).strip()
        if text:
            return text
    return ""


def _model_text(entry, name: str) -> str:
    value = getattr(entry, name, "")
    return value.strip() if isinstance(value, str) else ""


def _serialize_directory_entry(
    entry: EventDirectoryEntry,
    *,
    score: int | None = None,
    vector_score: float | None = None,
    is_saved: bool = False,
    match_reasons: list | None = None,
    dates_unparsed: bool | None = None,
) -> dict[str, Any]:
    raw_payload = entry.payload if isinstance(entry.payload, dict) else {}
    enriched = raw_payload.get("enriched") or {}
    if not isinstance(enriched, dict):
        enriched = {}
    short = (entry.short_description or "").strip()
    reason = short[:280] if short else "Curated directory event"
    city = enriched.get("city") or entry.location
    country = enriched.get("country")

    # Normalize marketing/CMS fields onto top-level + payload for Discover UI.
    directory_fields = {
        "meta_title": entry.meta_title
        or _payload_text(raw_payload, "Meta Title", "meta_title"),
        "meta_description": entry.meta_description
        or _payload_text(raw_payload, "Meta Description", "meta_description"),
        "event_description": _payload_text(
            raw_payload, "event_description", "Event Description"
        ),
        "registration_status": _payload_text(
            raw_payload, "registration_status", "Registration Status"
        ),
        "confirmed_attendees": _payload_text(
            raw_payload, "Confirmed Attendees", "confirmed_attendees"
        ),
        "projected_attendees": _payload_text(
            raw_payload, "Projected Attendees", "projected_attendees"
        ),
        "speaker_count": _payload_text(
            raw_payload, "Speaker Count", "speaker_count"
        ),
        "speaker_detail": _payload_text(
            raw_payload, "Speaker Detail", "speaker_detail"
        ),
        "ticket_price_entry": _payload_text(
            raw_payload, "Ticket Price / Entry", "ticket_price_entry"
        ),
        "ticket_price_detail": _payload_text(
            raw_payload, "Ticket Price Detail", "ticket_price_detail"
        ),
        "exhibitor_count": _payload_text(
            raw_payload, "Exhibitor Count", "exhibitor_count"
        ),
        "sponsor_price_from": _payload_text(
            raw_payload, "Sponsor Price From", "sponsor_price_from"
        ),
        "sponsor_price_to": _payload_text(
            raw_payload, "Sponsor Price To", "sponsor_price_to"
        ),
        "past_editions": _payload_text(
            raw_payload, "Past Editions", "past_editions"
        ),
        "avg_deal_closed": _payload_text(
            raw_payload, "Avg Deal Closed", "avg_deal_closed"
        ),
        "networking_hours": _payload_text(
            raw_payload, "Networking Hours", "networking_hours"
        ),
        "sponsorship_tiers": _payload_text(
            raw_payload, "Sponsorship Tiers", "sponsorship_tiers"
        ),
        "exhibitors": _payload_text(raw_payload, "Exhibitors", "exhibitors"),
        "sponsorship_pack_url": _payload_text(
            raw_payload, "Sponsorship Pack URL", "sponsorship_pack_url"
        ),
        "card_1_heading": _payload_text(
            raw_payload, "Card 1 Heading", "card_1_heading"
        ),
        "card_1_footer": _payload_text(
            raw_payload, "Card 1 Footer Note", "card_1_footer"
        ),
        "card_1_stats": _payload_text(
            raw_payload, "Card 1 Stats", "card_1_stats"
        ),
        "card_2_heading": _payload_text(
            raw_payload, "Card 2 Heading", "card_2_heading"
        ),
        "card_2_footer": _payload_text(
            raw_payload, "Card 2 Footer Note", "card_2_footer"
        ),
        "card_2_stats": _payload_text(
            raw_payload, "Card 2 Stats", "card_2_stats"
        ),
        "card_3_heading": _payload_text(
            raw_payload, "Card 3 Heading", "card_3_heading"
        ),
        "card_3_footer": _payload_text(
            raw_payload, "Card 3 Footer Note", "card_3_footer"
        ),
        "card_3_stats": _payload_text(
            raw_payload, "Card 3 Stats", "card_3_stats"
        ),
        "average_rating": _payload_text(
            raw_payload, "Average Rating", "average_rating"
        ),
        "review_count": _payload_text(
            raw_payload, "Review Count", "review_count"
        ),
        "who_should_attend": _payload_text(
            raw_payload, "Who should attend", "who_should_attend"
        ),
        "who_should_not_attend": _payload_text(
            raw_payload, "Who should not attend", "who_should_not_attend"
        ),
    }

    payload = {
        **raw_payload,
        **{k: v for k, v in directory_fields.items() if v},
        "event_name": entry.name,
        "event_url": entry.event_url or raw_payload.get("event_url"),
        "registration_url": entry.ticket_url
        or raw_payload.get("registration_url")
        or raw_payload.get("ticket_url"),
        "logo_url": entry.logo_url or raw_payload.get("logo_url"),
        "icp_fit_reason": reason,
        "category": entry.industry,
        "venue": {
            **(
                raw_payload.get("venue")
                if isinstance(raw_payload.get("venue"), dict)
                else {}
            ),
            "city": city,
            "country": country,
        },
    }

    return {
        "id": str(entry.id),
        "source": "directory",
        "name": entry.name,
        "event_name": entry.name,
        "slug": entry.slug,
        "location": entry.location,
        "industry": entry.industry,
        "category": entry.industry,
        "format": entry.format,
        "audience_segment": entry.audience_segment,
        "price_bracket": entry.price_bracket,
        "start_date": entry.start_date.isoformat() if entry.start_date else None,
        "end_date": entry.end_date.isoformat() if entry.end_date else None,
        "event_dates_raw": entry.event_dates_raw,
        "logo_url": entry.logo_url,
        "event_url": entry.event_url,
        "ticket_url": entry.ticket_url,
        "organiser_name": entry.organiser_name,
        "venue_name": str(
            (
                raw_payload.get("venue").get("name")
                if isinstance(raw_payload.get("venue"), dict)
                else ""
            )
            or raw_payload.get("venue_name")
            or ""
        ),
        "city": city,
        "country": country,
        "short_description": short,
        "icp_fit_reason": reason,
        "icp_fit_score": score,
        "vector_score": (
            round(float(vector_score), 4) if vector_score is not None else None
        ),
        "match": "vector" if vector_score else "keyword",
        **directory_fields,
        "payload": payload,
        "is_saved": bool(is_saved),
        "is_converted": False,
        "status": entry.status,
        "normalized_country": _model_text(entry, "normalized_country"),
        "normalized_region": _model_text(entry, "normalized_region"),
        "normalized_city": _model_text(entry, "normalized_city"),
        "schedule_flag": _model_text(entry, "schedule_flag"),
        "dates_unparsed": (
            bool(dates_unparsed)
            if dates_unparsed is not None
            else not isinstance(getattr(entry, "start_date", None), date)
            and not isinstance(getattr(entry, "end_date", None), date)
        ),
        "match_reasons": [str(reason) for reason in (match_reasons or [])],
    }


def published_directory_queryset() -> QuerySet:
    today = timezone.now().date()
    # Defer embedding vectors: they are huge, unused by recommend scoring, and
    # would 500 the whole Discover curated path if migration 0011 is not applied.
    return (
        EventDirectoryEntry.objects.filter(status=EventDirectoryStatus.PUBLISHED)
        .filter(review_status="approved")
        .filter(Q(start_date__gte=today) | Q(end_date__gte=today))
        .defer(
            "embedding",
            "embedding_model",
            "embedding_hash",
            "embedding_updated_at",
            "search_vector",
        )
    )


def score_entry_for_icp(entry: EventDirectoryEntry, icp: WorkspaceICPConfig | None) -> int:
    score = 10  # base for published curated
    if entry.start_date:
        score += 5
    if not icp:
        return score

    industry_hay = f"{entry.industry or ''} {entry.name or ''}".lower()
    location_hay = " ".join(
        [
            entry.location or "",
            str(((entry.payload or {}).get("enriched") or {}).get("city") or ""),
            str(((entry.payload or {}).get("enriched") or {}).get("country") or ""),
            str(((entry.payload or {}).get("enriched") or {}).get("region") or ""),
        ]
    ).lower()

    industry_tokens = _tokens(
        icp.primary_industry,
        icp.target_industry_verticals,
        icp.preferred_event_categories,
    )
    for token in industry_tokens:
        if token in industry_hay or token.replace("-", " ") in industry_hay:
            score += 25
            break
        # slug-ish industry field often uses hyphens
        if token.replace(" ", "-") in industry_hay:
            score += 25
            break

    regions = [str(r).strip().lower() for r in (icp.preferred_regions or []) if r]
    for region in regions:
        if region and region in location_hay:
            score += 20
            break
        hints = _REGION_LOCATION_HINTS.get(region) or ()
        if any(h in location_hay for h in hints):
            score += 20
            break

    audience = (entry.audience_segment or "").lower()
    size = icp.company_size_range or {}
    label = str(size.get("label") or "").lower()
    if "enterprise" in label and "enterprise" in audience:
        score += 8
    elif "smb" in label and "smb" in audience:
        score += 8
    elif "mid" in label and "mid" in audience:
        score += 8

    return score


def recommend_directory_legacy(
    workspace_id,
    *,
    limit: int = 10,
    q: str | None = None,
    max_limit: int = 2000,
    saved_entry_ids: set | None = None,
    icp_profile=None,
) -> list[dict[str, Any]]:
    """Return serialized curated events ranked for the workspace ICP (or text search).

    ``icp_profile`` ranks for that ICP profile instead of the workspace default.

    When ``q`` is set (Discover prompt), combine pgvector similarity (published
    embeddings) with token search. Rank by prompt overlap / vector score first,
    then ICP fit.
    """
    max_limit = max(1, min(int(max_limit or 2000), 5000))
    limit = max(1, min(int(limit or 10), max_limit))
    saved_ids = {str(x) for x in (saved_entry_ids or set())}
    qs = published_directory_queryset()
    query = (q or "").strip()
    tokens = prompt_search_tokens(query) if query else []
    hard_tokens = [t for t in tokens if not _is_soft_prompt_token(t, all_tokens=tokens)]
    filter_tokens = hard_tokens or tokens
    vector_scores: dict = {}
    if query:
        try:
            from apps.platform.services.directory_embeddings import (
                search_directory_embeddings,
            )

            vector_scores = search_directory_embeddings(query, limit=max_limit)
        except Exception:
            logger.exception("Directory vector search failed")
            vector_scores = {}
        # Location words are enforced via region/city gates — do not AND them into
        # SQL (Boston rows rarely contain the literal token "america"/"california").
        loc_set = _location_token_set()
        sql_tokens = [t for t in filter_tokens if t not in loc_set]
        if not sql_tokens:
            sql_tokens = list(filter_tokens)
        if filter_tokens:
            verticals = [t for t in sql_tokens if t in _VERTICAL_TOPIC_TOKENS]
            others = [t for t in sql_tokens if t not in _VERTICAL_TOPIC_TOKENS]
            if verticals:
                # Multi-vertical prompts ("ai and saas") OR industry terms.
                token_q = Q()
                for token in verticals:
                    token_q |= _directory_token_q(token)
                for token in others:
                    token_q &= _directory_token_q(token)
                qs = qs.filter(token_q)
            elif len(sql_tokens) <= 3:
                token_q = Q()
                for token in sql_tokens:
                    token_q &= _directory_token_q(token)
                qs = qs.filter(token_q)
            else:
                # Broader recall for long prompts; rank/filter by overlap below.
                token_q = Q()
                for token in sql_tokens:
                    token_q |= _directory_token_q(token)
                qs = qs.filter(token_q)
        else:
            # Fallback for punctuation-only / stopword-only prompts.
            qs = qs.filter(
                Q(name__icontains=query)
                | Q(slug__icontains=query)
                | Q(location__icontains=query)
                | Q(industry__icontains=query)
                | Q(organiser_name__icontains=query)
                | Q(short_description__icontains=query)
                | Q(payload__icontains=query)
            )
        if vector_scores:
            keyword_ids = list(qs.values_list("pk", flat=True)[:max_limit])
            qs = published_directory_queryset().filter(
                Q(pk__in=keyword_ids) | Q(id__in=list(vector_scores.keys()))
            )

    icp = discovery_icp_config(workspace_id, icp_profile)
    # Rank the full published set (capped) so Discover can list the whole directory.
    candidates = list(qs.order_by("start_date", "name")[:max_limit])
    target_regions = detect_prompt_regions(query)
    target_cities = detect_prompt_cities(query)
    min_prompt_hits = 1
    if len(filter_tokens) > 3:
        min_prompt_hits = max(2, (len(filter_tokens) + 1) // 2)

    scored: list[tuple[int, int, float, EventDirectoryEntry]] = []
    topic_tokens = prompt_topic_tokens(query, tokens)
    for entry in candidates:
        similarity = vector_scores.get(entry.id) if vector_scores else None
        vector_boost = (
            int(round(float(similarity) * 100)) if similarity is not None else 0
        )
        entry_region = get_entry_region(entry)
        if (
            target_regions
            and entry_region
            and entry_region not in target_regions
        ):
            continue
        if topic_tokens and not entry_matches_topic_tokens(entry, topic_tokens):
            continue
        prompt_score = score_entry_for_prompt(entry, tokens, prompt=query)
        if (target_regions or target_cities) and prompt_score == 0:
            continue
        if vector_boost:
            prompt_score = max(prompt_score, vector_boost)
        if filter_tokens and len(filter_tokens) > 3 and not topic_tokens:
            hay = _entry_search_haystack(entry)
            compact = re.sub(r"[^a-z0-9]+", "", hay)
            hits = sum(1 for t in filter_tokens if t in hay or t in compact)
            if hits < min_prompt_hits:
                continue
        scored.append(
            (
                prompt_score,
                score_entry_for_icp(entry, icp),
                float(similarity or 0),
                entry,
            )
        )

    # Exact topic+city matches can all be in the past. Still show upcoming
    # events in the requested city instead of an empty Discover list.
    if not scored and target_cities and query:
        loc_q = Q()
        for city in target_cities:
            loc_q |= (
                Q(location__icontains=city)
                | Q(name__icontains=city)
                | Q(short_description__icontains=city)
                | Q(payload__icontains=city)
            )
        fallback_entries = list(
            published_directory_queryset()
            .filter(loc_q)
            .order_by("start_date", "name")[:max_limit]
        )
        for entry in fallback_entries:
            prompt_score = score_entry_for_prompt(entry, tokens, prompt=query)
            if prompt_score <= 0:
                continue
            similarity = vector_scores.get(entry.id) if vector_scores else None
            scored.append(
                (
                    prompt_score,
                    score_entry_for_icp(entry, icp),
                    float(similarity or 0),
                    entry,
                )
            )

    ranked = sorted(
        scored,
        key=lambda pair: (
            -pair[0],
            -pair[2],
            -pair[1],
            pair[3].start_date or date.max,
            pair[3].name.lower(),
        ),
    )
    return [
        _serialize_directory_entry(
            entry,
            score=icp_score + min(prompt_score, 40),
            vector_score=similarity or None,
            is_saved=str(entry.id) in saved_ids,
        )
        for prompt_score, icp_score, similarity, entry in ranked[:limit]
    ]


def recommend_directory_for_workspace(
    workspace_id,
    *,
    limit: int = 10,
    q: str | None = None,
    max_limit: int = 2000,
    saved_entry_ids: set | None = None,
    icp_profile=None,
) -> list[dict[str, Any]]:
    """Rank published directory events for a Discover prompt.

    An empty prompt keeps the previous ICP ordering. A prompt uses hybrid
    retrieval and soft scoring; ``recommend_directory_legacy`` is the old
    hard-filter path, kept so recall can be compared.
    """
    if not (q or "").strip():
        return recommend_directory_legacy(
            workspace_id,
            limit=limit,
            q=q,
            max_limit=max_limit,
            saved_entry_ids=saved_entry_ids,
            icp_profile=icp_profile,
        )
    from apps.events.services.discover_rank import rank_directory_prompt

    return rank_directory_prompt(
        workspace_id,
        limit=limit,
        q=q,
        max_limit=max_limit,
        saved_entry_ids=saved_entry_ids,
    )


def serialize_saved_directory_entries(entry_ids) -> list[dict[str, Any]]:
    """Serialize curated entries for watchlist (preserves save order if possible)."""
    ids = [eid for eid in entry_ids if eid]
    if not ids:
        return []
    entries = {
        str(e.id): e
        for e in EventDirectoryEntry.objects.filter(id__in=ids).defer(
            "embedding",
            "embedding_model",
            "embedding_hash",
            "embedding_updated_at",
            "search_vector",
        )
    }
    out = []
    for eid in ids:
        entry = entries.get(str(eid))
        if not entry:
            continue
        out.append(_serialize_directory_entry(entry, is_saved=True))
    return out
