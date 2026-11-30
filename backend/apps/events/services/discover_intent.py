"""Parse a Discover prompt into structured search intent.

A short LLM call returns strict JSON. If it fails, or no API key is set, a
deterministic keyword parser is used. Results are cached by normalised prompt.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from dataclasses import dataclass, field
from datetime import date, timedelta

import requests
from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from apps.events.services.discover_topics import industries_in_text
from apps.platform.services.directory_places import (
    BROAD_REGION_GROUPS,
    fold_location,
    parse_place,
)

logger = logging.getLogger(__name__)

_CACHE_PREFIX = "discover-intent-v2:"
_CACHE_SECONDS = 60 * 60 * 12
_ALLOWED_REGIONS = set(BROAD_REGION_GROUPS)
_FORMATS = {
    "in person": "in-person",
    "in-person": "in-person",
    "virtual": "virtual",
    "online": "virtual",
    "webinar": "virtual",
    "hybrid": "hybrid",
}
_AUDIENCES = {
    "enterprise": "enterprise",
    "mid market": "mid-market",
    "mid-market": "mid-market",
    "smb": "smb",
    "small business": "smb",
}
_PRICES = {
    "free": "free",
    "not publicly disclosed": "not-publicly-disclosed",
}

_INTENT_INSTRUCTIONS = """
Return only a JSON object with these keys:
topics: array of short industry themes (examples: hr-tech, fintech, ai, jewellery)
regions: array using only europe, asia, north_america, latam, middle_east, africa, oceania, apac, southeast_asia, emea
countries: array of ISO 3166-1 alpha-2 codes, empty unless a specific country is named
cities: array of city names, empty unless a specific city is named
date_from: YYYY-MM-DD or empty string
date_to: YYYY-MM-DD or empty string
format: in-person, virtual, hybrid, or empty string
audience: enterprise, mid-market, smb, or empty string
price: free, under-500, 500--1500, 1500--3000, 3000, not-publicly-disclosed, or empty string
Do not invent a country or city that the prompt did not name.
Broad regions such as Europe, APAC, SEA, and EMEA belong in regions, not countries.
""".strip()


@dataclass
class DiscoverIntent:
    topics: list[str]
    regions: list[str]
    countries: list[str]
    cities: list[str]
    date_from: date | None = None
    date_to: date | None = None
    event_format: str = ""
    audience: str = ""
    price: str = ""
    hard_place: bool = False
    source: str = "keyword"
    terms: list[str] = field(default_factory=list)
    states: list[str] = field(default_factory=list)
    unresolved_places: list[str] = field(default_factory=list)

    def cache_payload(self) -> dict:
        return {
            "topics": self.topics,
            "regions": self.regions,
            "countries": self.countries,
            "cities": self.cities,
            "terms": self.terms,
            "date_from": self.date_from.isoformat() if self.date_from else "",
            "date_to": self.date_to.isoformat() if self.date_to else "",
            "event_format": self.event_format,
            "audience": self.audience,
            "price": self.price,
            "hard_place": self.hard_place,
            "source": self.source,
            "states": self.states,
            "unresolved_places": self.unresolved_places,
        }

    @classmethod
    def from_cache(cls, payload: dict) -> "DiscoverIntent":
        return cls(
            topics=list(payload.get("topics") or []),
            regions=list(payload.get("regions") or []),
            countries=list(payload.get("countries") or []),
            cities=list(payload.get("cities") or []),
            date_from=_parse_iso(payload.get("date_from") or ""),
            date_to=_parse_iso(payload.get("date_to") or ""),
            event_format=str(payload.get("event_format") or ""),
            audience=str(payload.get("audience") or ""),
            price=str(payload.get("price") or ""),
            hard_place=bool(payload.get("hard_place")),
            source=str(payload.get("source") or "keyword"),
            terms=list(payload.get("terms") or []),
            states=list(payload.get("states") or []),
            unresolved_places=list(payload.get("unresolved_places") or []),
        )


def _parse_iso(value: str) -> date | None:
    text = (value or "").strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def _quarter_bounds(today: date, *, upcoming: bool) -> tuple[date, date]:
    quarter = (today.month - 1) // 3
    if upcoming:
        quarter += 1
    year = today.year + (quarter // 4)
    quarter = quarter % 4
    start_month = quarter * 3 + 1
    start = date(year, start_month, 1)
    if start_month == 10:
        end = date(year, 12, 31)
    else:
        end = date(year, start_month + 3, 1) - timedelta(days=1)
    return start, end


def _date_window(text: str, today: date) -> tuple[date | None, date | None]:
    folded = fold_location(text)
    if "next quarter" in folded:
        return _quarter_bounds(today, upcoming=True)
    if "this quarter" in folded:
        return _quarter_bounds(today, upcoming=False)
    if "next year" in folded:
        year = today.year + 1
        return date(year, 1, 1), date(year, 12, 31)
    if "next month" in folded:
        year = today.year + (1 if today.month == 12 else 0)
        month = 1 if today.month == 12 else today.month + 1
        start = date(year, month, 1)
        if month == 12:
            end = date(year, 12, 31)
        else:
            end = date(year, month + 1, 1) - timedelta(days=1)
        return start, end
    years = [int(year) for year in re.findall(r"\b(20\d{2})\b", folded)]
    if len(years) >= 2:
        start_year, end_year = min(years), max(years)
        return date(start_year, 1, 1), date(end_year, 12, 31)
    if len(years) == 1:
        return date(years[0], 1, 1), date(years[0], 12, 31)
    return None, None


def _format_audience_price(text: str) -> tuple[str, str, str]:
    folded = fold_location(text)
    event_format = ""
    audience = ""
    price = ""
    for phrase, slug in _FORMATS.items():
        if re.search(rf"\b{re.escape(phrase)}\b", folded):
            event_format = slug
            break
    for phrase, slug in _AUDIENCES.items():
        if re.search(rf"\b{re.escape(phrase)}\b", folded):
            audience = slug
            break
    for phrase, slug in _PRICES.items():
        if phrase in folded:
            price = slug
            break
    return event_format, audience, price


def _finalize(intent: DiscoverIntent) -> DiscoverIntent:
    intent.topics = list(dict.fromkeys(intent.topics))
    intent.regions = [r for r in dict.fromkeys(intent.regions) if r in _ALLOWED_REGIONS]
    intent.countries = [c.upper() for c in dict.fromkeys(intent.countries) if len(c) == 2]
    intent.cities = list(dict.fromkeys(intent.cities))
    intent.states = list(dict.fromkeys(intent.states))
    intent.unresolved_places = list(dict.fromkeys(intent.unresolved_places))
    if intent.date_from and intent.date_to and intent.date_to < intent.date_from:
        intent.date_from, intent.date_to = intent.date_to, intent.date_from
    # A specific country, state, or city is a hard filter only when the prompt
    # does not also name a broad region ("US and Europe" should keep both).
    intent.hard_place = bool(intent.cities or intent.countries or intent.states) and not intent.regions
    return intent


_FREE_TEXT_STOP = {
    "a", "an", "the", "and", "or", "of", "for", "to", "in", "on", "at", "by", "with",
    "from", "near", "show", "me", "us", "top", "find", "event", "events", "conference",
    "conferences", "summit", "summits", "upcoming", "this", "that", "next", "around",
    "about", "please", "looking", "search", "more", "best", "year", "years",
    "january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december", "virtual", "hybrid", "online",
    "person", "webinar", "free", "month", "months", "week", "weeks", "weekend",
    "today", "tomorrow", "quarter", "q1", "q2", "q3", "q4", "usa", "uk", "uae",
}


def _free_text_terms(prompt: str, place) -> list[str]:
    from apps.platform.services.directory_places import country_labels

    folded = fold_location(prompt)
    occupied = folded
    stop = set(_FREE_TEXT_STOP)
    for phrase in list(place.cities) + list(place.regions) + list(getattr(place, "states", ()) or []):
        occupied = occupied.replace(fold_location(phrase), " ")
        for word in re.findall(r"[a-z0-9]+", fold_location(phrase)):
            stop.add(word)
    for code in list(getattr(place, "countries", None) or []):
        for label in country_labels(code):
            for word in re.findall(r"[a-z0-9]+", fold_location(label)):
                stop.add(word)
    words = re.findall(r"[a-z0-9]+", occupied)
    terms = []
    for word in words:
        if word in stop or word.isdigit() or len(word) < 3:
            continue
        if word not in terms:
            terms.append(word)
    return terms[:12]


def _unresolved_places(prompt: str, place) -> list[str]:
    """Place-like words after 'in' that the gazetteer did not recognise."""
    folded = fold_location(prompt)
    known = set()
    for phrase in list(place.cities) + list(place.regions) + list(getattr(place, "states", ()) or []):
        known.add(fold_location(phrase))
    found = []
    for match in re.finditer(r"\b(?:in|near|around)\s+([a-z0-9 ]+)", folded):
        words = []
        for word in match.group(1).split():
            if word in _FREE_TEXT_STOP or word.isdigit() or len(word) < 3:
                if words:
                    break
                continue
            words.append(word)
            if len(words) == 3:
                break
        phrase = " ".join(words).strip()
        if len(phrase) < 3 or phrase in known or phrase in found:
            continue
        parsed = parse_place(phrase)
        if parsed.cities or parsed.countries or parsed.regions or parsed.states:
            continue
        found.append(phrase)
    return found[:4]


def keyword_intent(prompt: str, *, today: date | None = None) -> DiscoverIntent:
    today = today or timezone.localdate()
    folded = fold_location(prompt)
    place = parse_place(prompt or "")
    start, end = _date_window(folded, today)
    event_format, audience, price = _format_audience_price(folded)
    topics = industries_in_text(folded)
    return _finalize(
        DiscoverIntent(
            topics=topics,
            regions=list(place.regions),
            countries=list(place.countries),
            cities=list(place.cities),
            date_from=start,
            date_to=end,
            event_format=event_format,
            audience=audience,
            price=price,
            source="keyword",
            terms=_free_text_terms(prompt, place),
            states=list(place.states),
            unresolved_places=_unresolved_places(prompt, place),
        )
    )


def _llm_payload(prompt: str) -> dict | None:
    api_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
    if not api_key or not getattr(settings, "DISCOVER_INTENT_USE_LLM", True):
        return None
    model = (getattr(settings, "DISCOVER_INTENT_MODEL", "") or "gpt-4o-mini").strip()
    timeout = float(getattr(settings, "DISCOVER_INTENT_TIMEOUT", 2.5) or 2.5)
    try:
        response = requests.post(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "temperature": 0,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": _INTENT_INSTRUCTIONS},
                    {"role": "user", "content": prompt},
                ],
            },
            timeout=timeout,
        )
    except requests.RequestException:
        logger.warning("Discover intent LLM request failed; using keyword parse")
        return None
    if not response.ok:
        logger.warning("Discover intent LLM HTTP %s; using keyword parse", response.status_code)
        return None
    try:
        content = response.json()["choices"][0]["message"]["content"]
        data = json.loads(content)
    except (KeyError, IndexError, TypeError, ValueError, json.JSONDecodeError):
        logger.warning("Discover intent LLM returned unusable JSON; using keyword parse")
        return None
    return data if isinstance(data, dict) else None


def _intent_from_llm(data: dict, prompt: str, today: date) -> DiscoverIntent:
    keyword = keyword_intent(prompt, today=today)
    topics = []
    for item in data.get("topics") or []:
        text = str(item or "").strip()
        if not text:
            continue
        mapped = industries_in_text(text)
        topics.extend(mapped or [fold_location(text)])
    regions = [str(item).strip().lower() for item in (data.get("regions") or [])]
    countries = [str(item).strip().upper() for item in (data.get("countries") or [])]
    cities = []
    for item in data.get("cities") or []:
        parsed = parse_place(str(item))
        if parsed.cities:
            cities.extend(parsed.cities)
        elif str(item).strip():
            cities.append(str(item).strip())
    # Keep keyword places when the model omits a place the prompt clearly named.
    if not countries:
        countries = keyword.countries
    if not cities:
        cities = keyword.cities
    if not regions:
        regions = keyword.regions
    if not topics:
        topics = keyword.topics
    # The user named a city, country, or state and did not name a region.
    # A region the model adds on its own must not widen that place into a continent.
    if (keyword.cities or keyword.countries or keyword.states) and not keyword.regions:
        regions = []
    event_format = str(data.get("format") or keyword.event_format or "")
    audience = str(data.get("audience") or keyword.audience or "")
    price = str(data.get("price") or keyword.price or "")
    start = _parse_iso(str(data.get("date_from") or "")) or keyword.date_from
    end = _parse_iso(str(data.get("date_to") or "")) or keyword.date_to
    return _finalize(
        DiscoverIntent(
            topics=topics,
            regions=regions,
            countries=countries,
            cities=cities,
            date_from=start,
            date_to=end,
            event_format=event_format,
            audience=audience,
            price=price,
            source="llm",
            states=list(keyword.states),
            unresolved_places=list(keyword.unresolved_places),
        )
    )


def parse_discover_intent(prompt: str, *, today: date | None = None) -> DiscoverIntent:
    normalised = fold_location(prompt)
    today = today or timezone.localdate()
    if not normalised:
        return DiscoverIntent(topics=[], regions=[], countries=[], cities=[], source="keyword")
    digest = hashlib.sha256(normalised.encode("utf-8")).hexdigest()
    use_llm = bool(
        (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
        and getattr(settings, "DISCOVER_INTENT_USE_LLM", True)
    )
    llm_key = _CACHE_PREFIX + "llm:" + digest
    kw_key = _CACHE_PREFIX + "kw:" + digest
    if use_llm:
        cached = cache.get(llm_key)
        if isinstance(cached, dict):
            return DiscoverIntent.from_cache(cached)
    else:
        cached = cache.get(kw_key)
        if isinstance(cached, dict):
            return DiscoverIntent.from_cache(cached)
    data = _llm_payload(prompt) if use_llm else None
    if data is None:
        cached_kw = cache.get(kw_key)
        if isinstance(cached_kw, dict):
            return DiscoverIntent.from_cache(cached_kw)
        intent = keyword_intent(prompt, today=today)
        cache_key, ttl = kw_key, 60 * 10
    else:
        intent = _intent_from_llm(data, prompt, today)
        cache_key, ttl = llm_key, _CACHE_SECONDS
    try:
        cache.set(cache_key, intent.cache_payload(), ttl)
    except Exception:
        logger.debug("Discover intent cache write failed", exc_info=True)
    return intent
