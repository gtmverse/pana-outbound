"""Industry phrases used to score Discover matches.

Synonyms boost ranking. They are not a hard filter.
"""

from __future__ import annotations

import re

from apps.platform.services.directory_places import fold_location

# Phrases that are too common to retrieve or to detect an industry on their own.
SCORE_ONLY = frozenset({"people", "work"})

INDUSTRY_SYNONYMS: dict[str, tuple[str, ...]] = {
    "hr-tech": (
        "hr tech",
        "hrtech",
        "hr-tech",
        "human resources",
        "people operations",
        "future of work",
        "talent",
        "workforce",
        "recruiting",
        "recruitment",
        "recruiter",
        "hcm",
        "payroll",
        "l and d",
        "learning and development",
        "people",
        "hr",
    ),
    "fintech": (
        "fintech",
        "financial technology",
        "payments",
        "banking",
        "insurtech",
        "open banking",
    ),
    "ai": (
        "artificial intelligence",
        "machine learning",
        "generative ai",
        "genai",
        "ai",
    ),
    "saas": (
        "saas",
        "software as a service",
        "b2b software",
    ),
    "jewellery": (
        "jewellery",
        "jewelry",
        "gems",
        "gemstone",
        "diamonds",
        "watch and jewellery",
    ),
    "cybersecurity": (
        "cybersecurity",
        "cyber security",
        "infosec",
        "information security",
    ),
    "marketing": (
        "marketing",
        "martech",
        "advertising",
        "adtech",
    ),
    "healthcare": (
        "healthcare",
        "health care",
        "medtech",
        "pharma",
        "life sciences",
    ),
    "climate": (
        "climate",
        "climate tech",
        "cleantech",
        "sustainability",
    ),
    "edtech": (
        "edtech",
        "education technology",
        "elearning",
        "e-learning",
    ),
    "retail": (
        "retail",
        "ecommerce",
        "e-commerce",
        "cpg",
    ),
    "automotive": (
        "automotive",
        "mobility",
        "ev",
        "electric vehicle",
    ),
    "blockchain": (
        "blockchain",
        "web3",
        "crypto",
        "cryptocurrency",
    ),
}

_PHRASE_RE: dict[str, re.Pattern[str]] = {}


def _phrase_pattern(phrase: str) -> re.Pattern[str]:
    folded = fold_location(phrase)
    cached = _PHRASE_RE.get(folded)
    if cached is not None:
        return cached
    cached = re.compile(rf"\b{re.escape(folded)}\b")
    _PHRASE_RE[folded] = cached
    return cached


def phrase_in(text: str, phrase: str) -> bool:
    folded = fold_location(text)
    if not folded:
        return False
    return _phrase_pattern(phrase).search(folded) is not None


def industries_in_text(text: str) -> list[str]:
    folded = fold_location(text)
    found: list[str] = []
    for key, phrases in INDUSTRY_SYNONYMS.items():
        distinctive = [phrase for phrase in phrases if fold_location(phrase) not in SCORE_ONLY]
        distinctive.sort(key=len, reverse=True)
        if any(phrase_in(folded, phrase) for phrase in distinctive):
            found.append(key)
    return found


def retrieval_terms(industry_keys: list[str]) -> list[str]:
    terms: list[str] = []
    seen: set[str] = set()
    for key in industry_keys:
        for phrase in INDUSTRY_SYNONYMS.get(key, ()): 
            folded = fold_location(phrase)
            if not folded or folded in SCORE_ONLY or folded in seen:
                continue
            seen.add(folded)
            terms.append(folded)
    return terms


def scoring_phrases(industry_keys: list[str]) -> list[str]:
    phrases: list[str] = []
    seen: set[str] = set()
    for key in industry_keys:
        for phrase in INDUSTRY_SYNONYMS.get(key, ()): 
            folded = fold_location(phrase)
            if not folded or folded in seen:
                continue
            seen.add(folded)
            phrases.append(folded)
    return phrases


def matched_phrases(text: str, industry_keys: list[str]) -> list[str]:
    return [phrase for phrase in scoring_phrases(industry_keys) if phrase_in(text, phrase)]
