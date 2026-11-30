"""Discover speaker handles from LinkedIn events and event websites."""

from __future__ import annotations

import json
import logging
import re
from typing import Any
from urllib.parse import urljoin, urlparse

import requests
from django.conf import settings

from apps.pre_event_signals.services.apify_payloads import (
    handle_from_linkedin_profile_url,
    linkedin_profile_url_from_handle,
)
from apps.pre_event_signals.services.apify_service import (
    scrape_linkedin_event_speakers,
    search_linkedin_profiles,
)

logger = logging.getLogger(__name__)

MAX_SPEAKER_SEARCHES = 20
HTML_FETCH_TIMEOUT = 10
LLM_HTML_MAX_CHARS = 8000


def resolve_discovery_url(source: str, event, config, url: str | None = None) -> str:
    explicit = (url or "").strip()
    if explicit:
        return explicit
    if source == "linkedin_event":
        return (config.linkedin_event_url or "").strip()
    return (getattr(event, "map_link", None) or "").strip()


def discover_speakers(
    *,
    source: str,
    url: str,
    event_name: str,
    fallback_website_url: str = "",
) -> list[dict]:
    """Discover speaker candidates with LinkedIn → website fallback."""
    candidates: list[dict] = []

    if source == "linkedin_event":
        if url:
            candidates = discover_speakers_from_linkedin_event(url)
        if not candidates and fallback_website_url:
            candidates = discover_speakers_from_website(
                fallback_website_url, event_name
            )
    elif url:
        candidates = discover_speakers_from_website(url, event_name)

    return enrich_candidates_with_linkedin_search(candidates, event_name)


def discover_speakers_from_linkedin_event(linkedin_event_url: str) -> list[dict]:
    results = scrape_linkedin_event_speakers(linkedin_event_url)
    speakers = [_normalize_linkedin_speaker(row) for row in results]
    return [s for s in speakers if s.get("name")]


def discover_speakers_from_website(website_url: str, event_name: str) -> list[dict]:
    raw_html = _fetch_first_speaker_page(website_url)
    if not raw_html:
        return []
    return _extract_speakers_from_html(raw_html, event_name)


def enrich_candidates_with_linkedin_search(
    candidates: list[dict],
    event_name: str,
) -> list[dict]:
    enriched: list[dict] = []
    searches = 0

    for candidate in candidates:
        if candidate.get("linkedin_url"):
            enriched.append(candidate)
            continue

        name = candidate.get("name") or ""
        if not name or searches >= MAX_SPEAKER_SEARCHES:
            enriched.append(candidate)
            continue

        query = name
        company = candidate.get("company") or ""
        if company:
            query = f"{name} {company}"
        if event_name:
            query = f"{query} {event_name}"

        profiles = search_linkedin_profiles(query, limit=3)
        searches += 1

        if not profiles:
            candidate["linkedin_candidates"] = []
            enriched.append(candidate)
            continue

        if len(profiles) == 1:
            profile = profiles[0]
            candidate["linkedin_url"] = (
                profile.get("linkedinUrl")
                or profile.get("profileUrl")
                or profile.get("url")
                or ""
            )
            candidate["headline"] = candidate.get("headline") or profile.get("headline") or ""
            candidate["handle"] = handle_from_linkedin_profile_url(candidate["linkedin_url"])
            candidate["source"] = candidate.get("source") or "website_search"
            enriched.append(candidate)
            continue

        candidate["linkedin_candidates"] = [
            _normalize_linkedin_speaker(profile) for profile in profiles
        ]
        enriched.append(candidate)

    return enriched


def merge_speaker_handles(
    existing: list[dict] | None,
    new_handles: list[dict],
) -> list[dict]:
    merged = list(existing or [])
    seen = {
        (h.get("platform", "linkedin"), (h.get("handle") or "").strip())
        for h in merged
        if h.get("handle")
    }
    for handle in new_handles:
        platform = handle.get("platform", "linkedin")
        value = (handle.get("handle") or "").strip()
        if not value:
            continue
        key = (platform, value)
        if key in seen:
            continue
        merged.append({"platform": platform, "handle": value})
        seen.add(key)
    return merged


def candidates_to_speaker_handles(candidates: list[dict]) -> list[dict]:
    handles: list[dict] = []
    for candidate in candidates:
        url = candidate.get("linkedin_url") or ""
        handle = candidate.get("handle") or ""
        if url:
            handles.append({"platform": "linkedin", "handle": url})
        elif handle:
            handles.append(
                {
                    "platform": "linkedin",
                    "handle": linkedin_profile_url_from_handle(handle),
                }
            )
    return handles


def _normalize_linkedin_speaker(raw: dict) -> dict:
    profile_url = (
        raw.get("profileUrl")
        or raw.get("linkedinUrl")
        or raw.get("url")
        or raw.get("profile_url")
        or ""
    )
    handle = raw.get("publicIdentifier") or handle_from_linkedin_profile_url(profile_url)
    return {
        "name": raw.get("fullName") or raw.get("name") or "",
        "linkedin_url": profile_url,
        "headline": raw.get("headline") or raw.get("description") or raw.get("title") or "",
        "company": raw.get("company") or raw.get("companyName") or "",
        "handle": handle,
        "source": raw.get("source") or "linkedin_event",
    }


def _build_speaker_page_candidates(base_url: str) -> list[str]:
    if not base_url:
        return []
    parsed = urlparse(base_url if "://" in base_url else f"https://{base_url}")
    if not parsed.netloc:
        return []
    scheme = parsed.scheme or "https"
    base = f"{scheme}://{parsed.netloc}".rstrip("/")
    path = parsed.path.rstrip("/")
    root = f"{base}{path}" if path else base
    return [
        f"{root}/speakers",
        f"{root}/speaker",
        f"{root}/agenda",
        f"{root}/schedule",
        f"{root}/#speakers",
        root,
    ]


def _fetch_first_speaker_page(base_url: str) -> str | None:
    for url in _build_speaker_page_candidates(base_url):
        try:
            response = requests.get(
                url,
                timeout=HTML_FETCH_TIMEOUT,
                headers={"User-Agent": "Mozilla/5.0 (compatible; EventSignalsBot/1.0)"},
            )
            if response.status_code == 200 and response.text:
                return response.text
        except requests.RequestException as exc:
            logger.debug("Speaker page fetch failed for %s: %s", url, exc)
    return None


def _extract_speakers_from_html(html: str, event_name: str) -> list[dict]:
    try:
        from bs4 import BeautifulSoup
    except ImportError:
        logger.warning("beautifulsoup4 not installed — skipping website speaker extraction")
        return _extract_speakers_with_llm(html[:LLM_HTML_MAX_CHARS], event_name)

    soup = BeautifulSoup(html, "html.parser")
    speakers: list[dict] = []

    speaker_els = soup.find_all(class_=lambda c: c and "speaker" in c.lower())
    for el in speaker_els[:50]:
        name = _extract_name_from_element(el)
        if not name:
            continue
        speakers.append(
            {
                "name": name,
                "title": _extract_title_from_element(el),
                "company": _extract_company_from_element(el),
                "linkedin_url": _extract_linkedin_link(el),
                "source": "website",
            }
        )

    if not speakers and settings.OPENAI_API_KEY:
        speakers = _extract_speakers_with_llm(html[:LLM_HTML_MAX_CHARS], event_name)

    return speakers


def _extract_name_from_element(el) -> str:
    for tag in ("h1", "h2", "h3", "h4", "strong", "b"):
        node = el.find(tag)
        if node:
            text = node.get_text(strip=True)
            if text and len(text.split()) <= 6:
                return text
    text = el.get_text(" ", strip=True)
    if text:
        return text.split("\n")[0].strip()[:120]
    return ""


def _extract_title_from_element(el) -> str:
    for cls_hint in ("title", "role", "position", "job"):
        node = el.find(class_=lambda c: c and cls_hint in c.lower())
        if node:
            return node.get_text(strip=True)[:200]
    return ""


def _extract_company_from_element(el) -> str:
    for cls_hint in ("company", "organization", "org"):
        node = el.find(class_=lambda c: c and cls_hint in c.lower())
        if node:
            return node.get_text(strip=True)[:200]
    return ""


def _extract_linkedin_link(el) -> str:
    for anchor in el.find_all("a", href=True):
        href = anchor["href"]
        if "linkedin.com/in/" in href or "linkedin.com/pub/" in href:
            return href
    return ""


def _extract_speakers_with_llm(html_snippet: str, event_name: str) -> list[dict]:
    api_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
    if not api_key:
        return []

    try:
        import openai

        client = openai.OpenAI(api_key=api_key)
        prompt = (
            f'Extract all speaker names from this event website HTML for "{event_name}".\n'
            'Return JSON array only: [{"name": "...", "title": "...", "company": "..."}]\n'
            "No markdown, no explanation.\n\nHTML:\n"
            f"{html_snippet}"
        )
        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=1000,
        )
        try:
            from apps.billing.services.credits.providers import record_llm_usage

            record_llm_usage(
                provider="openai",
                usage=getattr(response, "usage", None),
                model="gpt-4o-mini",
            )
        except Exception:
            pass
        content = (response.choices[0].message.content or "").strip()
        content = re.sub(r"^```json\s*|\s*```$", "", content, flags=re.IGNORECASE)
        data = json.loads(content)
        if not isinstance(data, list):
            return []
        return [
            {
                "name": row.get("name", ""),
                "title": row.get("title", ""),
                "company": row.get("company", ""),
                "linkedin_url": row.get("linkedin_url", ""),
                "source": "website_llm",
            }
            for row in data
            if isinstance(row, dict) and row.get("name")
        ]
    except Exception as exc:
        logger.warning("LLM speaker extraction failed: %s", exc)
        return []
