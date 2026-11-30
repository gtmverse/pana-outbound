"""Hybrid Discover retrieval: full-text search, keywords, and pgvector.

Candidates are merged with reciprocal rank fusion. Topic and broad region
matches are score boosts. The only hard filters are published status, an
upcoming date, and a specific country or city when the prompt names one.
"""

from __future__ import annotations

import logging
import re
from datetime import date

from django.conf import settings
from django.db import connection
from django.db.models import Q

from apps.events.services.discover_intent import DiscoverIntent, parse_discover_intent
from apps.events.services.discover_topics import (
    INDUSTRY_SYNONYMS,
    matched_phrases,
    phrase_in,
    retrieval_terms,
)
from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.platform.services.directory_places import (
    CITY_ALIASES,
    city_spellings,
    country_labels,
    country_name,
    fold_location,
    place_matches_entry,
    state_cities,
    state_matches_entry,
)

logger = logging.getLogger(__name__)

_RRF_K = 60
_DEFER = (
    "embedding",
    "embedding_model",
    "embedding_hash",
    "embedding_updated_at",
    "search_vector",
)


def reciprocal_rank_fusion(rankings: list[list], *, k: int = _RRF_K) -> dict:
    scores: dict = {}
    for ranking in rankings:
        for index, item in enumerate(ranking, start=1):
            scores[item] = scores.get(item, 0.0) + 1.0 / (k + index)
    return scores


def _published():
    return EventDirectoryEntry.objects.filter(
        status=EventDirectoryStatus.PUBLISHED,
        review_status="approved",
    ).defer(*_DEFER)


def _upcoming(today: date):
    return _published().filter(
        Q(end_date__gte=today) | Q(end_date__isnull=True, start_date__gte=today)
    )


def _unparsed():
    return _published().filter(start_date__isnull=True, end_date__isnull=True)


def _place_filter(qs, intent: DiscoverIntent):
    clause = _place_q(intent)
    if clause is None:
        return qs
    return qs.filter(clause)


def _browse_signal(intent: DiscoverIntent) -> bool:
    return bool(
        intent.hard_place
        or intent.date_from
        or intent.date_to
        or intent.event_format
        or intent.audience
    )


def _window_filter(qs, intent: DiscoverIntent):
    if intent.date_from:
        qs = qs.filter(
            Q(end_date__gte=intent.date_from)
            | Q(end_date__isnull=True, start_date__gte=intent.date_from)
        )
    if intent.date_to:
        qs = qs.filter(
            Q(start_date__lte=intent.date_to)
            | Q(start_date__isnull=True, end_date__lte=intent.date_to)
        )
    return qs


def _bounded(term: str) -> str:
    return rf"(^|[^a-z0-9]){re.escape(term)}([^a-z0-9]|$)"


def _place_q(intent: DiscoverIntent) -> Q | None:
    if not intent.hard_place:
        return None
    if intent.cities:
        clause = Q()
        for city in intent.cities:
            clause |= Q(normalized_city__iexact=city)
            for spelling in city_spellings(city):
                clause |= Q(location__iregex=_bounded(spelling))
                hyphen = spelling.replace(" ", "-")
                if hyphen != spelling:
                    clause |= Q(location__icontains=hyphen)
        return clause
    if getattr(intent, "states", None):
        clause = Q()
        for state in intent.states:
            label = fold_location(state)
            if label:
                clause |= Q(location__iregex=_bounded(label))
            for city in state_cities(state):
                clause |= Q(normalized_city__iexact=city)
                for spelling in city_spellings(city):
                    clause |= Q(location__iregex=_bounded(spelling))
        return clause
    if intent.countries:
        clause = Q()
        for code in intent.countries:
            clause |= Q(normalized_country=code)
            for label in country_labels(code):
                folded = fold_location(label)
                if len(folded) >= 4:
                    clause |= Q(location__iregex=_bounded(folded))
            for alias, (_canonical, country, _region) in CITY_ALIASES.items():
                if country == code and len(alias) >= 4:
                    clause |= Q(location__iregex=_bounded(alias))
                    hyphen = alias.replace(" ", "-")
                    if hyphen != alias:
                        clause |= Q(location__icontains=hyphen)
        return clause
    return None


def _term_q(term: str) -> Q:
    if " " in term or len(term) >= 4:
        return (
            Q(name__icontains=term)
            | Q(industry__icontains=term)
            | Q(short_description__icontains=term)
            | Q(meta_description__icontains=term)
            | Q(organiser_name__icontains=term)
            | Q(location__icontains=term)
        )
    pattern = rf"(^|[^a-z0-9]){re.escape(term)}([^a-z0-9]|$)"
    return (
        Q(name__iregex=pattern)
        | Q(industry__iregex=pattern)
        | Q(short_description__iregex=pattern)
        | Q(location__iregex=pattern)
    )


def _combined_term_q(terms: list[str]) -> Q | None:
    clause = Q()
    used = False
    for term in terms:
        if not term:
            continue
        clause |= _term_q(term)
        used = True
    return clause if used else None


def _fts_ids(qs, terms: list[str], pool: int) -> list:
    if connection.vendor != "postgresql" or not terms:
        return []
    parts = []
    for term in terms:
        words = [
            word
            for word in re.findall(r"[a-z0-9]+", term.lower())
            if word and word not in {"of", "and", "the", "for"}
        ]
        if not words:
            continue
        if len(words) == 1:
            parts.append(words[0])
        else:
            parts.append("(" + " <-> ".join(words) + ")")
    if not parts:
        return []
    try:
        from django.contrib.postgres.search import SearchQuery, SearchRank

        query = SearchQuery(" | ".join(parts), search_type="raw", config="english")
        ranked = (
            qs.exclude(search_vector__isnull=True)
            .annotate(fts=SearchRank("search_vector", query))
            .filter(fts__gt=0)
            .order_by("-fts")
            .values_list("id", flat=True)[:pool]
        )
        return list(ranked)
    except Exception:
        logger.exception("Directory full-text search failed")
        return []


def _keyword_ids(qs, terms: list[str], pool: int) -> list:
    clause = _combined_term_q(terms)
    if clause is None:
        return list(qs.order_by("start_date", "name").values_list("id", flat=True)[:pool])
    rows = list(
        qs.filter(clause).values(
            "id",
            "name",
            "industry",
            "short_description",
            "location",
            "organiser_name",
        )[: max(pool * 2, pool)]
    )

    def hits(row) -> int:
        hay = fold_location(
            " ".join(
                str(row.get(key) or "")
                for key in (
                    "name",
                    "industry",
                    "short_description",
                    "location",
                    "organiser_name",
                )
            )
        )
        return sum(1 for term in terms if phrase_in(hay, term) or term in hay)

    rows.sort(key=hits, reverse=True)
    return [row["id"] for row in rows[:pool]]


def _haystack(entry) -> str:
    return " ".join(
        str(part or "")
        for part in (
            entry.name,
            getattr(entry, "slug", ""),
            entry.industry,
            entry.short_description,
            entry.meta_description,
            entry.organiser_name,
            entry.location,
        )
    )


def _dates_overlap(entry, intent: DiscoverIntent) -> bool:
    if not intent.date_from or not intent.date_to:
        return False
    start = entry.start_date or entry.end_date
    end = entry.end_date or entry.start_date
    if not start or not end:
        return False
    return start <= intent.date_to and end >= intent.date_from


def _audience_matches(entry, audience: str) -> bool:
    value = fold_location(entry.audience_segment or "")
    if not value or not audience:
        return False
    if audience == "enterprise":
        return "enterprise" in value
    if audience == "smb":
        return "smb" in value
    if audience == "mid-market":
        return "mid" in value
    return audience in value


def _price_matches(entry, wanted: str) -> bool:
    from apps.platform.services.directory_taxonomy import normalize_taxonomy_value

    stored = normalize_taxonomy_value(getattr(entry, "price_bracket", "") or "", field="price_bracket")
    asked = normalize_taxonomy_value(wanted or "", field="price_bracket")
    return bool(asked) and asked == stored


def _topic_hits(entry, intent: DiscoverIntent) -> list[str]:
    hay = _haystack(entry)
    known = [topic for topic in intent.topics if topic in INDUSTRY_SYNONYMS]
    extra = [topic for topic in intent.topics if topic not in INDUSTRY_SYNONYMS]
    hits = matched_phrases(hay, known)
    for topic in extra:
        if phrase_in(hay, topic):
            hits.append(topic)
    return hits


def _topic_satisfied(entry, intent: DiscoverIntent) -> bool:
    """Topic is required only when the prompt named one.

    A recognised industry uses the synonym list. Free-text words such as
    "dental" match the card text. A prompt with neither, such as
    "events in London 2027", treats every row as on-topic.
    """
    if intent.topics:
        return bool(_topic_hits(entry, intent))
    terms = [term for term in (intent.terms or []) if term]
    if terms:
        hay = _haystack(entry)
        return any(phrase_in(hay, term) for term in terms)
    return True


def _place_named(intent: DiscoverIntent) -> bool:
    return bool(
        intent.cities
        or intent.countries
        or intent.regions
        or getattr(intent, "states", None)
        or getattr(intent, "unresolved_places", None)
    )


def _place_matches(entry, intent: DiscoverIntent) -> bool:
    unresolved = list(getattr(intent, "unresolved_places", None) or [])
    if unresolved:
        folded = fold_location(getattr(entry, "location", "") or "")
        if not folded or not all(
            re.search(rf"\b{re.escape(phrase)}\b", folded) for phrase in unresolved
        ):
            return False
        if not (intent.cities or intent.countries or intent.regions or getattr(intent, "states", None)):
            return True
    if not (getattr(entry, "location", "") or getattr(entry, "normalized_country", "") or getattr(entry, "normalized_city", "")):
        return False
    if intent.cities:
        return any(place_matches_entry(entry, city=city) for city in intent.cities)
    if getattr(intent, "states", None):
        return any(state_matches_entry(entry, state) for state in intent.states)
    if intent.regions:
        return any(place_matches_entry(entry, region=region) for region in intent.regions)
    if intent.countries:
        return any(place_matches_entry(entry, country=code) for code in intent.countries)
    return True


def _date_status(entry, intent: DiscoverIntent) -> str:
    if not intent.date_from and not intent.date_to:
        return "unnamed"
    start = entry.start_date or entry.end_date
    end = entry.end_date or entry.start_date
    if not start or not end:
        return "unknown"
    if intent.date_to and start > intent.date_to:
        return "miss"
    if intent.date_from and end < intent.date_from:
        return "miss"
    return "match"


def _vector_min() -> float:
    try:
        return float(getattr(settings, "DISCOVER_VECTOR_MIN_SIMILARITY", 0.45))
    except (TypeError, ValueError):
        return 0.45


def _strong_min() -> float:
    try:
        return float(getattr(settings, "DISCOVER_STRONG_MIN_SCORE", 25))
    except (TypeError, ValueError):
        return 25.0


def _related_max() -> int:
    try:
        return max(0, int(getattr(settings, "DISCOVER_RELATED_MAX", 12)))
    except (TypeError, ValueError):
        return 12


def match_tier(entry, intent: DiscoverIntent, *, score: float | None = None, vector_score: float | None = None) -> int:
    """0 strong, 1 dates named but unknown, 2 wrong place or year, 3 off topic."""
    del vector_score
    topic = _topic_satisfied(entry, intent)
    place_named = _place_named(intent)
    dates_named = bool(intent.date_from or intent.date_to)
    place_ok = _place_matches(entry, intent) if place_named else True
    dates = _date_status(entry, intent)
    if topic and place_ok and (not dates_named or dates == "match"):
        tier = 0
    elif topic and place_ok and dates_named and dates == "unknown":
        tier = 1
    elif topic:
        tier = 2
    else:
        tier = 3
    if tier == 0 and score is not None and score < _strong_min():
        return 2
    return tier


def is_strong_match(entry, intent: DiscoverIntent, *, score: float | None = None, vector_score: float | None = None) -> bool:
    return match_tier(entry, intent, score=score, vector_score=vector_score) == 0


def score_directory_match(entry, intent: DiscoverIntent, rrf_score: float, vector_score: float | None):
    reasons: list[str] = []
    score = float(rrf_score) * 100
    hits = _topic_hits(entry, intent)
    if hits:
        score += 40 + min(len(hits), 4) * 5
        reasons.append("Topic: " + ", ".join(hits[:3]))
    if intent.cities and any(place_matches_entry(entry, city=city) for city in intent.cities):
        score += 22
        reasons.append("City: " + ", ".join(intent.cities[:2]))
    elif getattr(intent, "states", None) and any(
        state_matches_entry(entry, state) for state in intent.states
    ):
        score += 20
        reasons.append("State: " + ", ".join(intent.states[:2]))
    elif intent.countries and any(
        place_matches_entry(entry, country=code) for code in intent.countries
    ):
        score += 18
        reasons.append("Country: " + ", ".join(country_name(code) for code in intent.countries[:2]))
    for region in intent.regions:
        if place_matches_entry(entry, region=region):
            score += 14
            reasons.append("Region: " + region.replace("_", " "))
            break
    event_format = fold_location(intent.event_format).replace(" ", "-")
    if event_format and event_format in fold_location(entry.format or "").replace(" ", "-"):
        score += 8
        reasons.append("Format: " + intent.event_format)
    if _audience_matches(entry, intent.audience):
        score += 8
        reasons.append("Audience: " + intent.audience)
    if intent.price and _price_matches(entry, intent.price):
        score += 8
        reasons.append("Price: " + intent.price)
    if _dates_overlap(entry, intent):
        score += 12
        label = str(intent.date_from.year) if intent.date_from else "dates"
        reasons.append(f"Dates: {label}")
    if vector_score:
        score += float(vector_score) * 25
        if not hits:
            reasons.append("Similar to your search")
    if not reasons:
        reasons.append("Published upcoming event")
    return score, reasons


def rank_directory_prompt(
    workspace_id,
    *,
    limit: int = 10,
    q: str | None = None,
    max_limit: int = 2000,
    saved_entry_ids: set | None = None,
) -> list[dict]:
    from apps.events.services.directory_recommend import _serialize_directory_entry
    from apps.platform.services.directory_embeddings import search_directory_embeddings

    del workspace_id  # Prompt ranking does not depend on a workspace ICP.
    max_limit = max(1, min(int(max_limit or 2000), 5000))
    limit = max(1, min(int(limit or 10), max_limit))
    saved_ids = {str(item) for item in (saved_entry_ids or set())}
    query = (q or "").strip()
    intent = parse_discover_intent(query)
    today = date.today()
    try:
        from django.utils import timezone

        today = timezone.localdate()
    except Exception:
        pass

    pool = min(max(limit, 40), 300)
    upcoming = _place_filter(_upcoming(today), intent)
    terms = retrieval_terms(intent.topics)
    for topic in list(intent.topics) + list(getattr(intent, "terms", None) or []):
        folded = fold_location(topic)
        if folded and folded not in terms and topic not in INDUSTRY_SYNONYMS:
            terms.append(folded)
        elif topic in INDUSTRY_SYNONYMS:
            continue

    if not terms:
        fts_ids = []
        keyword_ids = []
    else:
        fts_ids = _fts_ids(upcoming, terms, pool)
        keyword_ids = _keyword_ids(upcoming, terms, pool)
    vector_scores: dict = {}
    try:
        vector_scores = search_directory_embeddings(query, limit=pool)
    except Exception:
        logger.exception("Directory vector search failed")
        vector_scores = {}
    vector_ids = []
    if vector_scores:
        vector_ids = list(
            upcoming.filter(id__in=list(vector_scores)).values_list("id", flat=True)
        )

    if not terms and not vector_ids:
        if not _browse_signal(intent):
            return []
        prepared = []
        rows = _window_filter(upcoming, intent).order_by("start_date", "name")[:limit]
        for entry in rows:
            score, reasons = score_directory_match(entry, intent, 0.01, None)
            prepared.append((score, entry, None, reasons, False))
        return _finalize_ranked(prepared, intent, limit=limit, saved_ids=saved_ids)
    fused = reciprocal_rank_fusion([fts_ids, keyword_ids, vector_ids])

    entries = {
        entry.id: entry
        for entry in upcoming.filter(id__in=list(fused))
    }
    keyword_set = set(keyword_ids)
    fts_set = set(fts_ids)
    vector_only = set(vector_ids) - keyword_set - fts_set
    ranked = []
    for entry_id, rrf_score in fused.items():
        entry = entries.get(entry_id)
        if entry is None:
            continue
        similarity = vector_scores.get(entry_id)
        if entry_id in vector_only and not _topic_satisfied(entry, intent):
            if similarity is None or float(similarity) < _vector_min():
                continue
        score, reasons = score_directory_match(entry, intent, rrf_score, similarity)
        ranked.append((score, entry, similarity, reasons, False))

    if terms and len(ranked) < 5:
        seen = {item[1].id for item in ranked}
        unparsed = _place_filter(_unparsed(), intent).exclude(id__in=seen)
        clause = _combined_term_q(terms)
        if clause is not None:
            unparsed = unparsed.filter(clause)
        for entry in unparsed.order_by("name")[: max(limit - len(ranked), 0)]:
            score, reasons = score_directory_match(entry, intent, 0.01, None)
            reasons = list(reasons) + ["Dates were not parsed"]
            ranked.append((score - 50, entry, None, reasons, True))

    return _finalize_ranked(ranked, intent, limit=limit, saved_ids=saved_ids)


def _finalize_ranked(ranked, intent: DiscoverIntent, *, limit: int, saved_ids: set) -> list[dict]:
    from apps.events.services.directory_recommend import _serialize_directory_entry
    prepared = []
    for score, entry, similarity, reasons, unparsed_flag in ranked:
        tier = match_tier(entry, intent, score=score, vector_score=similarity)
        place_rank = 0 if (not _place_named(intent) or _place_matches(entry, intent)) else 1
        prepared.append((tier, place_rank, score, entry, similarity, reasons, unparsed_flag))
    prepared.sort(
        key=lambda item: (
            item[0],
            item[1],
            -item[2],
            item[3].start_date or date.max,
            item[3].name.lower(),
        )
    )
    strong = [item for item in prepared if item[0] == 0]
    related = [item for item in prepared if item[0] != 0][: _related_max()]
    chosen = (strong + related)[:limit]
    results = []
    for tier, _place_rank, score, entry, similarity, reasons, unparsed_flag in chosen:
        payload = _serialize_directory_entry(
            entry,
            score=max(0, int(round(score))),
            vector_score=similarity,
            is_saved=str(entry.id) in saved_ids,
            match_reasons=reasons,
            dates_unparsed=unparsed_flag or (
                entry.start_date is None and entry.end_date is None
            ),
        )
        payload["strong"] = tier == 0
        payload["match_tier"] = tier
        results.append(payload)
    return results
