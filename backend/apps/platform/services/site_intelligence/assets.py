"""Harvest logos, websites, and social links from HTML for entity enrichment."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urljoin, urlparse

from apps.platform.services.site_intelligence.crawler import normalize_url, same_registrable_host

SKIP_IMG_RE = re.compile(
    r"(sprite|icon|favicon|pixel|tracking|1x1|spacer|blank|placeholder|"
    r"loading|spinner|arrow|chevron|burger|menu|close|search)",
    re.I,
)
SOCIAL_HOSTS = {
    "linkedin.com": "linkedin_url",
    "www.linkedin.com": "linkedin_url",
    "twitter.com": "twitter_url",
    "www.twitter.com": "twitter_url",
    "x.com": "twitter_url",
    "www.x.com": "twitter_url",
}


def absolute_url(base_url: str, href: str) -> str:
    raw = (href or "").strip()
    if not raw or raw.startswith(("data:", "javascript:", "mailto:", "tel:", "#")):
        return ""
    if raw.startswith("//"):
        raw = f"https:{raw}"
    absolute = urljoin(base_url, raw)
    return normalize_url(absolute) or absolute


def _img_src(tag) -> str:
    for attr in ("src", "data-src", "data-lazy-src", "data-original"):
        val = (tag.get(attr) or "").strip()
        if val and not val.startswith("data:"):
            return val
    srcset = (tag.get("srcset") or "").strip()
    if srcset:
        first = srcset.split(",")[0].strip().split(" ")[0]
        if first and not first.startswith("data:"):
            return first
    return ""


def harvest_page_assets(html: str, page_url: str) -> dict[str, Any]:
    """
    Pull candidate logos/photos and outbound links from HTML.

    Returns {
      images: [{url, alt, nearby_text}],
      links: [{url, label, kind}],  # kind: website|linkedin|twitter|other
    }
    """
    try:
        from bs4 import BeautifulSoup
    except ImportError:
        return {"images": [], "links": []}

    soup = BeautifulSoup(html or "", "html.parser")
    images: list[dict[str, str]] = []
    seen_img: set[str] = set()

    for img in soup.find_all("img"):
        src = _img_src(img)
        if not src:
            continue
        abs_url = absolute_url(page_url, src)
        if not abs_url or abs_url in seen_img:
            continue
        alt = (img.get("alt") or img.get("title") or "").strip()
        blob = f"{alt} {abs_url}".lower()
        if SKIP_IMG_RE.search(blob):
            continue
        # Skip tiny tracking-style filenames when obvious
        path = urlparse(abs_url).path.lower()
        if path.endswith((".svg",)) and "logo" not in blob and "sponsor" not in blob:
            # Keep SVGs that look like logos; drop generic icons later via size heuristics N/A
            pass
        nearby = alt
        parent = img.parent
        if parent and not nearby:
            nearby = parent.get_text(" ", strip=True)[:200]
        seen_img.add(abs_url)
        images.append(
            {
                "url": abs_url[:2000],
                "alt": alt[:512],
                "nearby_text": nearby[:300],
            }
        )
        if len(images) >= 120:
            break

    links: list[dict[str, str]] = []
    seen_link: set[str] = set()
    for a in soup.find_all("a", href=True):
        href = (a.get("href") or "").strip()
        abs_url = absolute_url(page_url, href)
        if not abs_url or abs_url in seen_link:
            continue
        label = a.get_text(" ", strip=True)[:200]
        host = (urlparse(abs_url).hostname or "").lower()
        kind = SOCIAL_HOSTS.get(host, "")
        if not kind:
            # External website (not same event host)
            if same_registrable_host(page_url, abs_url):
                continue
            if host.endswith("linkedin.com") or "linkedin.com" in host:
                kind = "linkedin_url"
            elif host in ("twitter.com", "x.com") or host.endswith(".twitter.com"):
                kind = "twitter_url"
            else:
                kind = "website"
        seen_link.add(abs_url)
        links.append(
            {
                "url": abs_url[:2000],
                "label": label,
                "kind": kind,
            }
        )
        if len(links) >= 200:
            break

    return {"images": images, "links": links}


def _name_tokens(name: str) -> set[str]:
    s = re.sub(r"[^a-z0-9\s]", " ", (name or "").lower())
    tokens = {t for t in s.split() if len(t) >= 3}
    return tokens


def enrich_entities_with_assets(
    entities: list[dict[str, Any]],
    assets: dict[str, Any],
    *,
    page_url: str = "",
) -> list[dict[str, Any]]:
    """Fill empty photo_url / website / social fields from harvested HTML assets."""
    if not entities or not assets:
        return entities

    images = assets.get("images") or []
    links = assets.get("links") or []

    for ent in entities:
        name = (ent.get("name") or "").strip()
        if not name:
            continue
        tokens = _name_tokens(name)
        company = (ent.get("company") or "").strip()
        company_tokens = _name_tokens(company)

        # Resolve relative photo/website from LLM against page URL
        for field in ("photo_url", "website", "linkedin_url", "twitter_url"):
            val = (ent.get(field) or "").strip()
            if val and not re.match(r"^https?://", val, re.I):
                resolved = absolute_url(page_url, val) if page_url else ""
                if resolved and re.match(r"^https?://", resolved, re.I):
                    ent[field] = resolved

        if not (ent.get("photo_url") or "").strip() and images:
            best = None
            best_score = 0
            for img in images:
                blob = f"{img.get('alt', '')} {img.get('nearby_text', '')}".lower()
                score = 0
                for t in tokens:
                    if t in blob:
                        score += 2
                for t in company_tokens:
                    if t in blob:
                        score += 1
                # Prefer logo-ish images for orgs
                if ent.get("entity_type") in ("sponsor", "exhibitor", "other"):
                    if "logo" in blob or "logo" in (img.get("url") or "").lower():
                        score += 1
                if score > best_score:
                    best_score = score
                    best = img
            if best and best_score >= 2:
                ent["photo_url"] = best["url"]
                methods = set(
                    (ent.get("extraction_method") or "llm").split("+")
                )
                methods.add("html_assets")
                ent["extraction_method"] = "+".join(sorted(methods))

        for link in links:
            kind = link.get("kind") or ""
            field = kind if kind in ("website", "linkedin_url", "twitter_url") else ""
            if not field:
                continue
            if (ent.get(field) or "").strip():
                continue
            label = (link.get("label") or "").lower()
            url_l = (link.get("url") or "").lower()
            blob = f"{label} {url_l}"
            hit = False
            for t in tokens:
                if t in blob:
                    hit = True
                    break
            if not hit and company_tokens:
                for t in company_tokens:
                    if t in blob:
                        hit = True
                        break
            if hit:
                ent[field] = link["url"]
                methods = set(
                    (ent.get("extraction_method") or "llm").split("+")
                )
                methods.add("html_assets")
                ent["extraction_method"] = "+".join(sorted(methods))

    return entities
