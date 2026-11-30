"""Classify crawled pages by intent (speakers, sponsors, …) — multilingual."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse

from apps.platform.models.site_scrape import SiteScrapePage

# Keywords across common event-site languages (EN/DE/FR/ES/PT/IT/NL + shared roots)
RULES: list[tuple[str, tuple[str, ...]]] = [
    (
        SiteScrapePage.PageType.SPEAKERS,
        (
            "speaker",
            "keynote",
            "presenter",
            "orateur",
            "orateurs",
            "conferencier",
            "intervenants",
            "referent",
            "referenten",
            "sprecher",
            "ponente",
            "ponentes",
            "orador",
            "oradores",
            "relatori",
            "relatore",
            "sprekers",
            "spreker",
            "palestrante",
            "palestrantes",
        ),
    ),
    (
        SiteScrapePage.PageType.SPONSORS,
        (
            "sponsor",
            "sponsors",
            "partner",
            "partners",
            "patron",
            "partenaire",
            "partenaires",
            "patrocinador",
            "patrocinadores",
            "patrocinio",
            "förderer",
            "foerderer",
            "mécène",
            "mecene",
        ),
    ),
    (
        SiteScrapePage.PageType.EXHIBITORS,
        (
            "exhibitor",
            "exhibitors",
            "exhibition",
            "booth",
            "stand",
            "aussteller",
            "exposant",
            "exposants",
            "expositor",
            "expositores",
            "espositore",
            "espositori",
            "messe",
        ),
    ),
    (
        SiteScrapePage.PageType.ATTENDEES,
        (
            "attendee",
            "attendees",
            "participant",
            "participants",
            "delegate",
            "delegates",
            "who-is-coming",
            "who-is-attending",
            "teilnehmer",
            "participantes",
            "inscrits",
            "guest-list",
            "guests",
        ),
    ),
    (
        SiteScrapePage.PageType.AGENDA,
        (
            "agenda",
            "schedule",
            "programme",
            "program",
            "sessions",
            "programm",
            "programa",
            "horaire",
            "zeitplan",
            "calendario",
        ),
    ),
]


def classify_page(url: str, title: str = "", text: str = "") -> dict[str, Any]:
    """
    Rule-based page classification.

    Returns {page_type, confidence, method, matched}.
    """
    path = (urlparse(url).path or "").lower()
    blob = f"{path} {title or ''} {(text or '')[:1500]}".lower()

    scores: dict[str, float] = {}
    matched: dict[str, list[str]] = {}
    for page_type, keywords in RULES:
        hits = [kw for kw in keywords if kw in blob]
        if not hits:
            continue
        path_hits = [kw for kw in hits if kw in path]
        score = len(hits) * 0.15 + len(path_hits) * 0.4
        scores[page_type] = min(score, 0.95)
        matched[page_type] = hits

    if not scores:
        path_clean = path.rstrip("/") or "/"
        if path_clean in ("/", "") or path_clean.count("/") <= 1:
            return {
                "page_type": SiteScrapePage.PageType.HOME,
                "confidence": 0.4,
                "method": "rules",
                "matched": [],
            }
        return {
            "page_type": SiteScrapePage.PageType.OTHER,
            "confidence": 0.3,
            "method": "rules",
            "matched": [],
        }

    best = max(scores, key=scores.get)
    return {
        "page_type": best,
        "confidence": round(scores[best], 2),
        "method": "rules",
        "matched": matched.get(best, []),
    }


def page_relevant_for_extraction(
    page_type: str,
    *,
    extract_speakers: bool,
    extract_sponsors: bool,
    extract_exhibitors: bool,
    extract_attendees: bool = True,
    extract_other: bool = True,
) -> bool:
    if page_type == SiteScrapePage.PageType.SPEAKERS and extract_speakers:
        return True
    if page_type == SiteScrapePage.PageType.SPONSORS and extract_sponsors:
        return True
    if page_type == SiteScrapePage.PageType.EXHIBITORS and extract_exhibitors:
        return True
    if page_type == SiteScrapePage.PageType.ATTENDEES and extract_attendees:
        return True
    if page_type == SiteScrapePage.PageType.AGENDA and extract_speakers:
        return True
    if page_type == SiteScrapePage.PageType.HOME and (
        extract_speakers
        or extract_sponsors
        or extract_exhibitors
        or extract_attendees
        or extract_other
    ):
        return True
    return page_type in (
        SiteScrapePage.PageType.OTHER,
        SiteScrapePage.PageType.UNKNOWN,
    ) and (
        extract_speakers
        or extract_sponsors
        or extract_exhibitors
        or extract_attendees
        or extract_other
    )


def text_looks_relevant(text: str) -> bool:
    sample = (text or "")[:3000].lower()
    return bool(
        re.search(
            r"(speaker|sponsor|partner|exhibitor|keynote|booth|"
            r"attendee|participant|delegate|organizer|organiser|committee|"
            r"orateur|referent|sprecher|ponente|orador|relatore|"
            r"partenaire|patrocinador|aussteller|exposant|expositor|"
            r"teilnehmer|participante|"
            r"agenda|programme|programm|programa)",
            sample,
        )
    )
