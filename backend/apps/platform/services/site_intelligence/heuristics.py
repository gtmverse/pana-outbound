"""Deterministic people extraction from lineup-style page text."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse

# Name\n(optional twitter)\nlinkedin\n(title lines…)
_BLOCK_RE = re.compile(
    r"(?P<name>[A-ZÀ-ÖØ-Þ][^\n]{1,80})\n"
    r"(?:https?://(?:www\.)?(?:x|twitter)\.com/[^\s\n]+)\n?"
    r"(?P<li>https?://(?:www\.)?linkedin\.com/in/[^\s\n]+)"
    r"(?:\n(?P<title>[^\n]{2,120}))?"
    r"(?:\n(?P<title2>[^\n]{2,80}))?"
    r"(?:\n(?P<company>[^\n]{2,80}))?",
    re.M,
)

_LI_ONLY_RE = re.compile(
    r"(?P<name>[A-ZÀ-ÖØ-Þ][^\n]{1,80})\n"
    r"(?P<li>https?://(?:www\.)?linkedin\.com/in/[^\s\n]+)"
    r"(?:\n(?P<title>[^\n]{2,120}))?"
    r"(?:\n(?P<title2>[^\n]{2,80}))?"
    r"(?:\n(?P<company>[^\n]{2,80}))?",
    re.M,
)

_TWITTER_RE = re.compile(
    r"https?://(?:www\.)?(?:x|twitter)\.com/[^\s\n]+",
    re.I,
)

_SKIP_NAMES = frozenset(
    {
        "details",
        "main stage",
        "welcome",
        "keynote",
        "agenda",
        "schedule",
        "speakers",
        "sponsors",
        "app developers",
        "partners",
        "breakout",
        "room",
    }
)

_TIME_RE = re.compile(r"^\d{1,2}:\d{2}\s*(am|pm)", re.I)


def _looks_like_person_name(name: str) -> bool:
    n = (name or "").strip()
    if not n or len(n) < 2 or len(n) > 80:
        return False
    low = n.lower()
    if low in _SKIP_NAMES:
        return False
    if _TIME_RE.match(n):
        return False
    if n.startswith("http") or "linkedin.com" in low:
        return False
    # Prefer 2–4 tokens (First Last, First Middle Last)
    parts = [p for p in re.split(r"\s+", n) if p]
    if len(parts) < 1 or len(parts) > 5:
        return False
    # Reject lines that are mostly lowercase filler
    if n == n.lower():
        return False
    return True


def _split_title_company(title_line: str, title2: str, company_line: str) -> tuple[str, str]:
    title = (title_line or "").strip()
    company = (company_line or "").strip()
    t2 = (title2 or "").strip()

    # Pattern: "Founder & CEO EasyTeam" then "Founder & CEO" then "EasyTeam"
    if t2 and company and t2.lower() in title.lower():
        return t2[:512], company[:512]
    if company and not title:
        return "", company[:512]
    if title and company:
        return title[:512], company[:512]
    # "CEO Shopify" single line — last token may be company if short
    if title and not company:
        parts = title.rsplit(" ", 1)
        if len(parts) == 2 and parts[1][:1].isupper() and len(parts[1]) <= 40:
            # Keep full as title; company from last word when second line missing
            return title[:512], parts[1][:512]
        return title[:512], ""
    return title[:512], company[:512]


def extract_people_from_lineup_text(
    text: str,
    *,
    entity_type: str = "speaker",
    page_language: str = "",
) -> list[dict[str, Any]]:
    """
    Pull people from agenda/speaker pages that list:
      Name
      https://x.com/...
      https://linkedin.com/in/...
      Title Company
    """
    body = text or ""
    if "linkedin.com/in/" not in body.lower():
        return []

    found: dict[str, dict[str, Any]] = {}

    def _ingest(match: re.Match, has_twitter_slot: bool) -> None:
        name = (match.group("name") or "").strip()
        if not _looks_like_person_name(name):
            return
        li = (match.group("li") or "").strip().rstrip(".,)")
        # Avoid capturing session titles that sit above a name block
        if len(name) > 60:
            return
        title_raw = match.groupdict().get("title") or ""
        title2 = match.groupdict().get("title2") or ""
        company_raw = match.groupdict().get("company") or ""
        # Don't treat next person's name as title
        if _looks_like_person_name(title_raw) and "linkedin" not in title_raw.lower():
            # title_raw might actually be another person — drop
            if re.search(r"https?://", title_raw):
                title_raw = ""
        title, company = _split_title_company(title_raw, title2, company_raw)
        # If title2 looks like a person name, clear company/title2
        if _looks_like_person_name(title2) and not company_raw:
            title, company = (title_raw or "")[:512], ""

        twitter = ""
        block_start = match.start()
        window = body[max(0, block_start - 20) : match.end()]
        tw = _TWITTER_RE.search(window)
        if tw:
            twitter = tw.group(0).rstrip(".,)")

        key = li.lower().rstrip("/")
        row = {
            "entity_type": entity_type,
            "language": page_language or "en",
            "name": name[:512],
            "title": title,
            "company": company,
            "tier": "",
            "bio": "",
            "name_en": "",
            "title_en": "",
            "company_en": "",
            "tier_en": "",
            "bio_en": "",
            "photo_url": "",
            "website": "",
            "linkedin_url": li[:2000],
            "twitter_url": twitter[:2000],
            "evidence_snippet": body[max(0, block_start) : match.end()][:400],
            "confidence": 0.82,
            "extraction_method": "lineup_heuristic",
            "raw": {"source": "lineup_heuristic", "linkedin": li},
        }
        existing = found.get(key)
        if not existing or (not existing.get("title") and row.get("title")):
            found[key] = row

    for match in _BLOCK_RE.finditer(body):
        _ingest(match, True)
    for match in _LI_ONLY_RE.finditer(body):
        key = (match.group("li") or "").lower().rstrip("/")
        if key not in found:
            _ingest(match, False)

    return list(found.values())


def prefer_profile_dense_slices(text: str, chunk_size: int = 10000, overlap: int = 800) -> list[str]:
    """
    Split long page text into overlapping chunks for LLM extraction.
    Prefer slices that contain LinkedIn profile URLs when ordering.
    """
    body = (text or "").strip()
    if not body:
        return []
    if len(body) <= chunk_size:
        return [body]

    chunks: list[str] = []
    start = 0
    while start < len(body):
        end = min(len(body), start + chunk_size)
        # Prefer breaking on paragraph
        if end < len(body):
            br = body.rfind("\n\n", start + chunk_size // 2, end)
            if br > start:
                end = br
        chunks.append(body[start:end])
        if end >= len(body):
            break
        start = max(end - overlap, start + 1)

    # Re-order: denser LinkedIn first (still process all)
    chunks.sort(key=lambda c: c.lower().count("linkedin.com/in/"), reverse=True)
    return chunks
