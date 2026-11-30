"""Fetch and discover pages on an event website."""

from __future__ import annotations

import logging
import re
import time
from collections import deque
from typing import Any
from urllib.parse import urljoin, urlparse, urlunparse

import requests

logger = logging.getLogger(__name__)

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/122.0.0.0 Safari/537.36"
)
# (connect, read) — enterprise sites (AMD, etc.) often need >15s
FETCH_TIMEOUT = (10, 30)
FETCH_TIMEOUT_DISCOVER = (10, 45)
FETCH_RETRIES = 2
DEFAULT_MAX_PAGES = 15

# High-value path guesses relative to site root / event path (multi-language)
SEED_PATH_HINTS = (
    "/speakers",
    "/speaker",
    "/speakers/",
    "/our-speakers",
    "/orateurs",
    "/conferenciers",
    "/intervenants",
    "/referenten",
    "/sprecher",
    "/ponentes",
    "/oradores",
    "/relatori",
    "/sprekers",
    "/speakers-list",
    "/agenda",
    "/schedule",
    "/programme",
    "/programm",
    "/programa",
    "/sponsors",
    "/sponsor",
    "/partners",
    "/partner",
    "/partenaires",
    "/partenaires-sponsors",
    "/patrocinadores",
    "/patrocinios",
    "/sponsorlar",
    "/exhibitors",
    "/exhibitor",
    "/exhibition",
    "/aussteller",
    "/exposants",
    "/expositores",
    "/espositori",
    "/sponsors-and-partners",
    "/attendees",
    "/attendee",
    "/participants",
    "/participant",
    "/delegates",
    "/delegate",
    "/guests",
    "/who-is-coming",
    "/who-is-attending",
    "/teilnehmer",
    "/participantes",
    "/participants-inscrits",
    "/organizers",
    "/organisers",
    "/committee",
    "/about",
    "/team",
    "/media-partners",
    "/media",
)

PRIORITY_KEYWORDS = (
    "speaker",
    "sponsor",
    "partner",
    "exhibitor",
    "attendee",
    "participant",
    "delegate",
    "agenda",
    "schedule",
    "booth",
    "orateur",
    "conferencier",
    "intervenant",
    "referent",
    "sprecher",
    "ponente",
    "orador",
    "relatore",
    "spreker",
    "partenaire",
    "patrocinador",
    "aussteller",
    "exposant",
    "expositor",
    "espositore",
    "teilnehmer",
    "participante",
    "programme",
    "programm",
    "programa",
    "organizer",
    "organiser",
    "committee",
    "media",
)


def normalize_url(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    if not re.match(r"^https?://", raw, re.I):
        raw = f"https://{raw}"
    parsed = urlparse(raw)
    # Drop fragment; keep query (some SPAs use it lightly)
    cleaned = parsed._replace(fragment="")
    return urlunparse(cleaned).rstrip("/") or urlunparse(cleaned)


def canonical_page_key(url: str) -> str:
    """
    Dedup key: ignore scheme and www so https://www.x.com/a and http://x.com/a collide.
    """
    u = normalize_url(url)
    if not u:
        return ""
    parsed = urlparse(u)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    path = (parsed.path or "/").rstrip("/") or "/"
    query = parsed.query or ""
    return f"{host}{path}?{query}" if query else f"{host}{path}"


def prefer_url_variant(preferred_seed: str, candidate: str) -> str:
    """Rewrite candidate host www-ness to match the seed URL when same registrable host."""
    seed = normalize_url(preferred_seed)
    cand = normalize_url(candidate)
    if not seed or not cand or not same_registrable_host(seed, cand):
        return cand
    sp, cp = urlparse(seed), urlparse(cand)
    seed_host = sp.hostname or ""
    # Keep seed's www / non-www preference and scheme
    new_netloc = seed_host
    if sp.port and sp.port not in (80, 443):
        new_netloc = f"{seed_host}:{sp.port}"
    return normalize_url(
        urlunparse((sp.scheme, new_netloc, cp.path, "", cp.query, ""))
    )


def _hostname(url: str) -> str:
    return (urlparse(url).hostname or "").lower().strip(".")


def _is_private_or_local_ip(host: str) -> bool:
    """True for loopback / private / link-local IPs (SSRF + wrong-target guard)."""
    import ipaddress

    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return bool(
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_reserved
        or ip.is_multicast
    )


def scrape_target_block_reason(url: str) -> str:
    """
    Return a human-readable reason if this URL must not be scraped, else "".

    Blocks localhost, private IPs, and our own APP_DOMAIN so we never crawl
    the Mathi/Pana app UI (e.g. http://localhost:3000/platform/...).
    """
    u = normalize_url(url)
    if not u:
        return "URL is required."
    parsed = urlparse(u)
    if parsed.scheme not in ("http", "https"):
        return "Only http(s) URLs are supported."
    host = _hostname(u)
    if not host:
        return "URL must include a hostname (e.g. https://example.com/event)."
    if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1") or host.endswith(
        ".localhost"
    ):
        return (
            "That URL points at localhost, not an event website. "
            "Paste the public event domain (e.g. https://www.example.com/speakers)."
        )
    if _is_private_or_local_ip(host):
        return "That URL points at a private/internal network address."

    try:
        from django.conf import settings

        app_domain = (getattr(settings, "APP_DOMAIN", None) or "").strip()
    except Exception:
        app_domain = ""
    if app_domain:
        app_url = normalize_url(
            app_domain if "://" in app_domain else f"https://{app_domain}"
        )
        app_host = _hostname(app_url).removeprefix("www.")
        if app_host and host.removeprefix("www.") == app_host:
            return (
                "That URL is this application, not an external event site. "
                "Paste the event website URL instead."
            )
    return ""


def is_allowed_scrape_target(url: str) -> bool:
    return not scrape_target_block_reason(url)


def same_registrable_host(a: str, b: str) -> bool:
    host_a = (urlparse(a).hostname or "").lower().removeprefix("www.")
    host_b = (urlparse(b).hostname or "").lower().removeprefix("www.")
    return bool(host_a) and host_a == host_b


def html_to_text(html: str, max_chars: int = 80000) -> str:
    """Rough HTML → readable text for LLM extraction."""
    try:
        from bs4 import BeautifulSoup
    except ImportError:
        text = re.sub(r"<[^>]+>", " ", html or "")
        text = re.sub(r"\s+", " ", text).strip()
        return text[:max_chars]

    soup = BeautifulSoup(html or "", "html.parser")
    # Keep iframe destinations visible before stripping (Whova etc.)
    iframe_notes: list[str] = []
    for iframe in soup.find_all("iframe"):
        src = (iframe.get("src") or iframe.get("data-src") or "").strip()
        if src and not src.startswith(("javascript:", "about:", "data:")):
            iframe_notes.append(f"[Embedded iframe]({src})")
    for tag in soup(["script", "style", "noscript", "svg", "iframe"]):
        tag.decompose()
    # Prefer main/article when present
    root = soup.find("main") or soup.find("article") or soup.body or soup
    lines: list[str] = list(iframe_notes)
    for el in root.find_all(
        ["h1", "h2", "h3", "h4", "p", "li", "a", "span", "div"],
        recursive=True,
    ):
        if el.name == "a" and el.get("href"):
            href = el["href"].strip()
            label = el.get_text(" ", strip=True)
            if label or href:
                lines.append(f"[{label}]({href})" if label else href)
            continue
        text = el.get_text(" ", strip=True)
        if not text or len(text) < 2:
            continue
        if el.name in ("h1", "h2", "h3", "h4"):
            lines.append(f"\n## {text}")
        elif el.name == "li":
            lines.append(f"- {text}")
        else:
            # Skip huge nested dumps from divs that already appear as children
            if el.name == "div" and el.find(["div", "p", "li", "h1", "h2", "h3"]):
                continue
            lines.append(text)

    # Deduplicate consecutive identical lines
    out: list[str] = []
    prev = None
    for line in lines:
        if line == prev:
            continue
        out.append(line)
        prev = line
    text = "\n".join(out)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:max_chars]


def extract_title(html: str) -> str:
    try:
        from bs4 import BeautifulSoup

        soup = BeautifulSoup(html or "", "html.parser")
        if soup.title and soup.title.string:
            return soup.title.string.strip()[:512]
    except Exception:
        pass
    m = re.search(r"<title[^>]*>(.*?)</title>", html or "", re.I | re.S)
    if m:
        return re.sub(r"\s+", " ", m.group(1)).strip()[:512]
    return ""


def extract_same_host_links(html: str, base_url: str) -> list[str]:
    try:
        from bs4 import BeautifulSoup
    except ImportError:
        return []

    soup = BeautifulSoup(html or "", "html.parser")
    found: list[str] = []
    seen: set[str] = set()
    for a in soup.find_all("a", href=True):
        href = (a.get("href") or "").strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        absolute = normalize_url(urljoin(base_url, href))
        if not absolute or not same_registrable_host(base_url, absolute):
            continue
        if absolute in seen:
            continue
        seen.add(absolute)
        found.append(absolute)
    return found


def _path_priority(url: str) -> int:
    path = (urlparse(url).path or "").lower()
    score = 0
    for kw in PRIORITY_KEYWORDS:
        if kw in path:
            score += 10
    return score


def build_seed_candidates(seed_url: str) -> list[str]:
    """
    Seed queue: the given URL, site origin, and path hints on the origin only.

    Do NOT attach multilingual hints under deep seed paths (e.g. /Partner-with-Us/orateurs)
    — many CMSes return soft-200 clones of the parent page for unknown child paths.
    """
    seed = normalize_url(seed_url)
    if not seed:
        return []
    parsed = urlparse(seed)
    origin = f"{parsed.scheme}://{parsed.netloc}"

    candidates: list[str] = []
    seen: set[str] = set()

    def add(url: str) -> None:
        u = normalize_url(url)
        if u and u not in seen:
            seen.add(u)
            candidates.append(u)

    add(seed)
    add(origin)
    # Parent of deep paths (e.g. /2026-Conference from /2026-Conference/day-1)
    path = (parsed.path or "").rstrip("/")
    if path and path.count("/") >= 2:
        parent = path.rsplit("/", 1)[0]
        if parent:
            add(f"{origin}{parent}")

    for hint in SEED_PATH_HINTS:
        add(urljoin(origin.rstrip("/") + "/", hint.lstrip("/")))
    return candidates


def extract_labeled_same_host_links(html: str, base_url: str) -> list[dict[str, str]]:
    """Same-host anchors with visible labels (for discovery / page picker)."""
    try:
        from bs4 import BeautifulSoup
    except ImportError:
        return []

    soup = BeautifulSoup(html or "", "html.parser")
    found: list[dict[str, str]] = []
    seen: set[str] = set()
    for a in soup.find_all("a", href=True):
        href = (a.get("href") or "").strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        absolute = normalize_url(urljoin(base_url, href))
        if not absolute or not same_registrable_host(base_url, absolute):
            continue
        if absolute in seen:
            continue
        label = a.get_text(" ", strip=True)[:200]
        seen.add(absolute)
        found.append({"url": absolute, "label": label})
    return found


# Binary / asset extensions to skip when reading sitemap <loc> entries
_SITEMAP_SKIP_SUFFIXES = (
    ".jpg",
    ".jpeg",
    ".png",
    ".gif",
    ".webp",
    ".svg",
    ".ico",
    ".pdf",
    ".zip",
    ".gz",
    ".css",
    ".js",
    ".map",
    ".mp4",
    ".mp3",
    ".woff",
    ".woff2",
    ".ttf",
    ".eot",
)
_SOURCE_RANK = {
    "both": 0,
    "page_link": 1,
    "sitemap": 1,
    "seed": 2,
    "path_guess": 3,
}


def _merge_discovery_source(existing: str, incoming: str) -> str:
    """Combine discovery sources; page_link + sitemap → both (equal preference)."""
    if not existing:
        return incoming
    if not incoming or incoming == existing:
        return existing
    pair = {existing, incoming}
    if pair <= {"page_link", "sitemap", "both"} and pair & {"page_link", "sitemap"}:
        return "both"
    if "both" in pair:
        return "both"
    # Sitemap / page_link upgrades a path guess
    if "path_guess" in pair:
        other = (pair - {"path_guess"}).pop()
        return other
    # Seed stays seed unless merged with stronger discovery signal
    if "seed" in pair:
        other = (pair - {"seed"}).pop()
        if other in ("page_link", "sitemap", "both"):
            return other
        return "seed"
    return incoming


def _is_probably_html_page_url(url: str) -> bool:
    path = (urlparse(url).path or "").lower()
    if not path or path.endswith("/"):
        return True
    # Nested sitemaps are handled separately, not as crawl pages
    if path.endswith(".xml") or path.endswith(".xml.gz"):
        return False
    for suffix in _SITEMAP_SKIP_SUFFIXES:
        if path.endswith(suffix):
            return False
    return True


def _extract_locs_from_sitemap_xml(xml_text: str) -> tuple[list[str], list[str]]:
    """
    Return (page_or_child_locs, nested_sitemap_locs) from sitemap / sitemapindex XML.
    """
    try:
        from xml.etree import ElementTree as ET
    except ImportError:
        return [], []

    text = (xml_text or "").strip()
    if not text:
        return [], []
    # Strip default namespaces so local tag names match
    text = re.sub(r'\sxmlns="[^"]+"', "", text, count=1)
    text = re.sub(r'\sxmlns:xsi="[^"]+"', "", text)
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        # Fallback: regex for broken / namespaced docs
        locs = re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", text, flags=re.I)
        pages, nested = [], []
        for loc in locs:
            u = normalize_url(loc.strip())
            if not u:
                continue
            if u.lower().endswith(".xml") or u.lower().endswith(".xml.gz"):
                nested.append(u)
            else:
                pages.append(u)
        return pages, nested

    tag = (root.tag or "").split("}")[-1].lower()
    pages: list[str] = []
    nested: list[str] = []

    def local(el) -> str:
        return (el.tag or "").split("}")[-1].lower()

    if tag == "sitemapindex":
        for sm in root:
            if local(sm) != "sitemap":
                continue
            for child in sm:
                if local(child) == "loc" and (child.text or "").strip():
                    u = normalize_url(child.text.strip())
                    if u:
                        nested.append(u)
        return pages, nested

    # urlset (or unknown — collect any loc under url)
    for el in root.iter():
        if local(el) != "loc":
            continue
        raw = (el.text or "").strip()
        if not raw:
            continue
        u = normalize_url(raw)
        if not u:
            continue
        low = u.lower()
        if low.endswith(".xml") or low.endswith(".xml.gz"):
            nested.append(u)
        else:
            pages.append(u)
    return pages, nested


def _sitemap_candidates_from_robots(origin: str) -> list[str]:
    """Parse robots.txt Sitemap: directives."""
    robots_url = urljoin(origin.rstrip("/") + "/", "robots.txt")
    try:
        resp = requests.get(
            robots_url,
            timeout=(5, 12),
            headers={"User-Agent": USER_AGENT},
            allow_redirects=True,
        )
        if resp.status_code >= 400:
            return []
        found: list[str] = []
        for line in (resp.text or "").splitlines():
            stripped = line.strip()
            if not stripped.lower().startswith("sitemap:"):
                continue
            loc = stripped.split(":", 1)[1].strip()
            u = normalize_url(loc)
            if u:
                found.append(u)
        return found
    except requests.RequestException:
        return []


def fetch_sitemap_urls(
    seed_url: str,
    *,
    max_urls: int = 300,
    max_sitemap_files: int = 8,
) -> dict[str, Any]:
    """
    Discover same-host page URLs from sitemap(s).

    Equal partner to page-link discovery — not a fallback. Missing sitemap is fine
    (many event / landing sites have none).
    """
    seed = normalize_url(seed_url)
    empty = {
        "urls": [],
        "sitemap_found": False,
        "sitemap_urls_tried": [],
        "sitemaps_fetched": [],
        "error": "",
        "count": 0,
    }
    if not seed:
        empty["error"] = "Invalid URL"
        return empty

    parsed = urlparse(seed)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    tried: list[str] = []
    fetched_files: list[str] = []
    queue: deque[str] = deque()
    queued: set[str] = set()

    def enqueue_sitemap(url: str) -> None:
        u = normalize_url(url)
        if not u or u in queued:
            return
        if not same_registrable_host(seed, u):
            return
        queued.add(u)
        queue.append(u)

    for loc in _sitemap_candidates_from_robots(origin):
        enqueue_sitemap(loc)
    for path in ("/sitemap.xml", "/sitemap_index.xml", "/sitemap-index.xml"):
        enqueue_sitemap(urljoin(origin.rstrip("/") + "/", path.lstrip("/")))

    page_urls: list[str] = []
    seen_pages: set[str] = set()
    files_fetched = 0
    last_error = ""

    while queue and files_fetched < max_sitemap_files and len(page_urls) < max_urls:
        sm_url = queue.popleft()
        tried.append(sm_url)
        try:
            resp = requests.get(
                sm_url,
                timeout=FETCH_TIMEOUT,
                headers={
                    "User-Agent": USER_AGENT,
                    "Accept": "application/xml,text/xml,*/*",
                },
                allow_redirects=True,
            )
            if resp.status_code >= 400:
                last_error = f"HTTP {resp.status_code} for {sm_url}"
                continue
            ctype = (resp.headers.get("Content-Type") or "").lower()
            body = resp.text or ""
            if "html" in ctype and "<urlset" not in body.lower() and "<sitemapindex" not in body.lower():
                # Soft-200 HTML error pages
                continue
            pages, nested = _extract_locs_from_sitemap_xml(body)
            files_fetched += 1
            fetched_files.append(normalize_url(resp.url) or sm_url)
            for nest in nested:
                enqueue_sitemap(nest)
            for page in pages:
                if len(page_urls) >= max_urls:
                    break
                if not same_registrable_host(seed, page):
                    continue
                if not _is_probably_html_page_url(page):
                    continue
                if page in seen_pages:
                    continue
                seen_pages.add(page)
                page_urls.append(page)
        except requests.RequestException as exc:
            last_error = str(exc)
            logger.debug("Sitemap fetch failed for %s: %s", sm_url, exc)

    # Prefer high-value paths when over cap (already capped while collecting;
    # re-rank if we want best subset — keep insertion order which follows sitemap)
    return {
        "urls": page_urls,
        "sitemap_found": bool(fetched_files),
        "sitemap_urls_tried": tried,
        "sitemaps_fetched": fetched_files,
        "error": "" if fetched_files else (last_error or ""),
        "count": len(page_urls),
    }


def discover_site_links(seed_url: str, *, use_browser: bool = True) -> dict[str, Any]:
    """
    List same-domain pages for user confirmation.

    Page links and sitemap URLs have equal preference. When a sitemap exists,
    it also validates page links (source → both) and adds sitemap-only pages.
    Path guesses remain last-resort and unchecked unless upgraded by sitemap.
    """
    seed = normalize_url(seed_url)
    if not seed:
        return {"seed_url": "", "seed": None, "candidates": [], "error": "Invalid URL"}

    blocked = scrape_target_block_reason(seed)
    if blocked:
        return {
            "seed_url": seed,
            "seed": None,
            "candidates": [],
            "error": blocked,
        }

    # Discover needs a longer budget: enterprise CDNs often stall simple GETs.
    # Prefer static first (links are usually in HTML); browser only if thin / failed.
    seed_page = fetch_page(
        seed,
        use_browser=use_browser,
        timeout=FETCH_TIMEOUT_DISCOVER,
        retries=FETCH_RETRIES,
        browser_on_static_failure=True,
    )
    if seed_page.get("error") and not seed_page.get("html"):
        kind = seed_page.get("error_kind") or ""
        raw = seed_page.get("error") or "Failed to fetch seed page"
        if kind == "timeout":
            message = (
                "Timed out loading the seed page. The site may be slow or blocking "
                "automated requests — try again, or paste a faster landing URL."
            )
        elif kind == "network":
            message = f"Could not reach the seed page: {raw}"
        else:
            message = raw
        return {
            "seed_url": seed,
            "seed": seed_page,
            "candidates": [],
            "error": message,
            "error_kind": kind or "fetch",
        }

    html = seed_page.get("html") or ""
    final_url = seed_page.get("url") or seed
    labeled = extract_labeled_same_host_links(html, final_url)
    sitemap_meta = fetch_sitemap_urls(seed)
    sitemap_set = set(sitemap_meta.get("urls") or [])

    from apps.platform.services.site_intelligence.classify import classify_page

    by_key: dict[str, dict[str, Any]] = {}

    def upsert(url: str, label: str = "", *, source: str = "link") -> None:
        u = prefer_url_variant(seed, normalize_url(url))
        if not u or not same_registrable_host(seed, u):
            return
        key = canonical_page_key(u)
        if not key:
            return
        meta = classify_page(u, title=label, text=label)
        existing = by_key.get(key)
        if existing:
            existing["source"] = _merge_discovery_source(
                existing.get("source") or "", source
            )
            if not existing.get("label") and label:
                existing["label"] = label
            existing["priority"] = max(
                int(existing.get("priority") or 0),
                _path_priority(u) + (5 if label else 0),
            )
            if (meta.get("confidence") or 0) > existing.get("confidence", 0):
                existing["suggested_type"] = meta.get("page_type") or "unknown"
                existing["confidence"] = meta.get("confidence") or 0
            existing["in_sitemap"] = bool(
                existing.get("in_sitemap")
                or any(canonical_page_key(s) == key for s in sitemap_set)
                or source == "sitemap"
            )
            return
        by_key[key] = {
            "url": u,
            "label": label or "",
            "suggested_type": meta.get("page_type") or "unknown",
            "confidence": meta.get("confidence") or 0,
            "priority": _path_priority(u) + (5 if label else 0),
            "source": source,
            "in_sitemap": bool(
                any(canonical_page_key(s) == key for s in sitemap_set)
                or source == "sitemap"
            ),
            "recommended": False,
        }

    upsert(final_url, seed_page.get("title") or "Seed page", source="seed")
    for item in labeled:
        upsert(item["url"], item.get("label") or "", source="page_link")

    for sm_url in sitemap_meta.get("urls") or []:
        upsert(sm_url, "", source="sitemap")

    # Path guesses last — only if not already known; sitemap can upgrade them
    parsed = urlparse(seed)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    for hint in SEED_PATH_HINTS:
        guess = normalize_url(urljoin(origin.rstrip("/") + "/", hint.lstrip("/")))
        gkey = canonical_page_key(prefer_url_variant(seed, guess)) if guess else ""
        if guess and gkey and gkey not in by_key:
            upsert(guess, "", source="path_guess")
        elif guess and any(canonical_page_key(s) == gkey for s in sitemap_set):
            upsert(guess, "", source="sitemap")

    # Validate page links against sitemap when one was found
    sitemap_keys = {canonical_page_key(s) for s in sitemap_set if canonical_page_key(s)}
    if sitemap_meta.get("sitemap_found"):
        for key, row in by_key.items():
            if key in sitemap_keys:
                row["in_sitemap"] = True
                if row.get("source") == "page_link":
                    row["source"] = "both"
                elif row.get("source") == "path_guess":
                    row["source"] = "sitemap"
                elif row.get("source") == "seed":
                    row["in_sitemap"] = True

    high_value_types = ("speakers", "sponsors", "exhibitors", "attendees", "agenda")
    primary_sources = ("seed", "page_link", "sitemap", "both")

    candidates = list(by_key.values())
    for row in candidates:
        ptype = row.get("suggested_type") or ""
        pri = int(row.get("priority") or 0)
        src = row.get("source") or ""
        row["recommended"] = bool(
            src in primary_sources
            and (ptype in high_value_types or pri >= 10)
        )
        if src == "path_guess":
            row["recommended"] = False
        # When sitemap exists, prefer recommending validated / sitemap-backed pages
        if sitemap_meta.get("sitemap_found") and src == "page_link" and not row.get("in_sitemap"):
            # Still recommend high-value page links (landing sites often omit them from sitemap)
            row["recommended"] = bool(
                ptype in high_value_types or pri >= 10
            )

    candidates.sort(
        key=lambda r: (
            0 if r.get("recommended") else 1,
            _SOURCE_RANK.get(r.get("source") or "", 9),
            0 if r.get("in_sitemap") else 1,
            -int(r.get("priority") or 0),
            (r.get("label") or r.get("url") or "").lower(),
        )
    )

    if sitemap_meta.get("sitemap_found"):
        note = (
            "Page links and sitemap URLs are combined with equal preference. "
            "Sitemap also validates links and adds pages not linked from the seed."
        )
    else:
        note = (
            "No sitemap found (common for event landing pages). "
            "Candidates come from same-domain links on the seed page."
        )

    return {
        "seed_url": seed,
        "seed": {
            "url": final_url,
            "title": seed_page.get("title") or "",
            "http_status": seed_page.get("http_status"),
            "fetch_mode": seed_page.get("fetch_mode") or "static",
        },
        "sitemap": {
            "found": bool(sitemap_meta.get("sitemap_found")),
            "count": int(sitemap_meta.get("count") or 0),
            "sitemaps_fetched": sitemap_meta.get("sitemaps_fetched") or [],
            "error": sitemap_meta.get("error") or "",
        },
        "candidates": candidates,
        "count": len(candidates),
        "error": "",
        "note": note,
    }


def _content_fingerprint(text: str) -> str:
    import hashlib

    # Skip leading chrome (nav/header noise) so shared shells don't collide
    normalized = re.sub(r"\s+", " ", (text or "").lower()).strip()
    if len(normalized) > 1200:
        normalized = normalized[400:8400]
    else:
        normalized = normalized[:8000]
    return hashlib.sha1(normalized.encode("utf-8", errors="ignore")).hexdigest()


def crawl_site(
    seed_url: str,
    max_pages: int = DEFAULT_MAX_PAGES,
    *,
    use_browser: bool = True,
    selected_urls: list[str] | None = None,
) -> list[dict[str, Any]]:
    """
    Crawl selected URLs, or BFS from seed with origin-only path hints.

    Soft-duplicate filtering applies only in auto-crawl (BFS) mode. When the user
    explicitly selects URLs, every distinct page is kept (www variants collapsed).
    """
    seed = normalize_url(seed_url)
    if not seed:
        return []
    if scrape_target_block_reason(seed):
        logger.warning("Refusing to crawl blocked seed URL: %s", seed)
        return []

    selected_raw = [normalize_url(u) for u in (selected_urls or []) if normalize_url(u)]
    selected_raw = [
        u
        for u in selected_raw
        if same_registrable_host(seed, u) and not scrape_target_block_reason(u)
    ]
    # Collapse www / non-www duplicates; prefer seed host style
    selected: list[str] = []
    selected_keys: set[str] = set()
    for u in selected_raw:
        preferred = prefer_url_variant(seed, u)
        key = canonical_page_key(preferred)
        if not key or key in selected_keys:
            continue
        selected_keys.add(key)
        selected.append(preferred)

    # Selected mode: crawl every chosen page (up to hard cap 30)
    if selected:
        max_pages = max(1, min(max(len(selected), int(max_pages or len(selected))), 30))
    else:
        max_pages = max(1, min(int(max_pages or DEFAULT_MAX_PAGES), 30))

    queue: deque[str] = deque()
    queued: set[str] = set()
    queued_keys: set[str] = set()

    def enqueue(url: str) -> None:
        u = prefer_url_variant(seed, normalize_url(url))
        if not u:
            return
        if not same_registrable_host(seed, u):
            return
        key = canonical_page_key(u)
        if not key or key in queued_keys or u in queued:
            return
        queued_keys.add(key)
        queued.add(u)
        queue.append(u)

    if selected:
        for u in selected:
            enqueue(u)
        # Ensure seed is included if not already in selection
        enqueue(seed)
    else:
        for candidate in build_seed_candidates(seed):
            enqueue(candidate)

    pages: list[dict[str, Any]] = []
    fetched: set[str] = set()
    fetched_keys: set[str] = set()
    browser_fetches = 0
    fingerprints: set[str] = set()
    skipped_dupes = 0
    selected_mode = bool(selected)

    while queue and len(pages) < max_pages:
        ordered = sorted(queue, key=_path_priority, reverse=True)
        queue.clear()
        queue.extend(ordered)
        url = queue.popleft()
        key = canonical_page_key(url)
        if url in fetched or (key and key in fetched_keys):
            continue
        fetched.add(url)
        if key:
            fetched_keys.add(key)

        result = fetch_page(url, use_browser=use_browser)
        if result.get("fetch_mode") == "playwright":
            browser_fetches += 1
        if result.get("error") and not result.get("text"):
            continue

        # After redirects, mark final URL key as fetched too
        final_url = normalize_url(result.get("url") or url)
        final_key = canonical_page_key(final_url)
        if final_key:
            fetched_keys.add(final_key)

        text = (result.get("text") or "").strip()
        if text:
            # Soft-dupe only for auto BFS — never drop user-selected pages
            if not selected_mode:
                fp = _content_fingerprint(text)
                if fp in fingerprints and canonical_page_key(url) != canonical_page_key(seed):
                    skipped_dupes += 1
                    continue
                fingerprints.add(fp)
            pages.append(result)
        elif result.get("http_status") and result["http_status"] < 400:
            pages.append(result)

        # Only expand link discovery when not in selected-urls mode
        if not selected_mode:
            for link in result.get("links") or []:
                if _path_priority(link) > 0 or len(queued) < max_pages * 3:
                    enqueue(link)

    if pages:
        pages[0]["_crawl_meta"] = {
            "browser_fetches": browser_fetches,
            "skipped_duplicates": skipped_dupes,
            "selected_mode": selected_mode,
            "selected_count": len(selected) if selected_mode else 0,
        }

    return pages


def _finalize_page_result(
    result: dict[str, Any],
    html: str,
    *,
    final_url: str,
    header_lang: str = "",
    fetch_mode: str = "static",
) -> dict[str, Any]:
    from apps.platform.services.site_intelligence.assets import harvest_page_assets
    from apps.platform.services.site_intelligence.language import detect_page_language

    result["url"] = final_url
    result["html"] = html
    result["title"] = extract_title(html)
    result["text"] = html_to_text(html)
    result["links"] = extract_same_host_links(html, final_url)
    result["assets"] = harvest_page_assets(html, final_url)
    result["fetch_mode"] = fetch_mode
    lang_meta = detect_page_language(
        html=html,
        text=result["text"],
        header_lang=header_lang,
    )
    result["language"] = lang_meta.get("language") or ""
    result["language_meta"] = lang_meta
    return result


def _is_timeout_error(exc: BaseException | str) -> bool:
    if isinstance(exc, (requests.Timeout, requests.exceptions.ReadTimeout, requests.exceptions.ConnectTimeout)):
        return True
    msg = str(exc).lower()
    return "timed out" in msg or "read timeout" in msg or "connect timeout" in msg


def _static_get(
    url: str,
    *,
    timeout: tuple[int, int] | int = FETCH_TIMEOUT,
    retries: int = FETCH_RETRIES,
) -> tuple[requests.Response | None, str]:
    """
    GET with retries. Returns (response, error).
    error is empty on success; set on failure (timeout / connection / etc.).
    """
    last_error = ""
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Cache-Control": "no-cache",
    }
    attempts = max(1, retries + 1)
    for attempt in range(attempts):
        try:
            response = requests.get(
                url,
                timeout=timeout,
                headers=headers,
                allow_redirects=True,
            )
            return response, ""
        except requests.RequestException as exc:
            last_error = str(exc)
            logger.debug(
                "Static GET attempt %s/%s failed for %s: %s",
                attempt + 1,
                attempts,
                url,
                exc,
            )
            if attempt + 1 >= attempts:
                break
            time.sleep(0.6 * (attempt + 1))
    return None, last_error


def fetch_page(
    url: str,
    *,
    use_browser: bool = True,
    timeout: tuple[int, int] | int | None = None,
    retries: int | None = None,
    browser_on_static_failure: bool = True,
) -> dict[str, Any]:
    """GET a page; optionally re-fetch with Playwright when static text is thin."""
    result: dict[str, Any] = {
        "url": url,
        "http_status": None,
        "html": "",
        "text": "",
        "title": "",
        "links": [],
        "assets": {"images": [], "links": []},
        "fetch_mode": "static",
        "error": "",
        "error_kind": "",
    }
    timeout = FETCH_TIMEOUT if timeout is None else timeout
    retries = FETCH_RETRIES if retries is None else retries

    response, static_error = _static_get(url, timeout=timeout, retries=retries)
    header_lang = ""
    html = ""
    final_url = url

    if response is not None:
        result["http_status"] = response.status_code
        final_url = normalize_url(response.url) or url
        if response.status_code >= 400:
            result["error"] = f"HTTP {response.status_code}"
            result["error_kind"] = "http_error"
            result["url"] = final_url
            return result
        content_type = (response.headers.get("Content-Type") or "").lower()
        if "html" not in content_type and "text" not in content_type and content_type:
            result["error"] = f"Unsupported content-type: {content_type}"
            result["error_kind"] = "content_type"
            result["url"] = final_url
            return result
        html = response.text or ""
        header_lang = response.headers.get("Content-Language") or ""
        _finalize_page_result(
            result,
            html,
            final_url=final_url,
            header_lang=header_lang,
            fetch_mode="static",
        )
    else:
        result["error"] = static_error or "Request failed"
        result["error_kind"] = "timeout" if _is_timeout_error(static_error) else "network"
        logger.debug("Fetch failed for %s: %s", url, static_error)
        if not (use_browser and browser_on_static_failure):
            return result

    if use_browser:
        from apps.platform.services.site_intelligence.browser import (
            fetch_rendered_html,
            html_looks_like_embed_shell,
            page_text_is_thin,
        )

        if response is None:
            needs_browser = True
        else:
            needs_browser = page_text_is_thin(
                result.get("text") or "", html
            ) or html_looks_like_embed_shell(html, result.get("text") or "")

        if needs_browser:
            rendered = fetch_rendered_html(final_url)
            rendered_html = rendered.get("html") or ""
            if rendered_html and not rendered.get("error"):
                rendered_url = normalize_url(rendered.get("final_url") or final_url) or final_url
                _finalize_page_result(
                    result,
                    rendered_html,
                    final_url=rendered_url,
                    header_lang=header_lang,
                    fetch_mode="playwright",
                )
                result["error"] = ""
                result["error_kind"] = ""
                if rendered.get("iframes"):
                    result["iframe_srcs"] = rendered["iframes"]
                if rendered.get("frames_harvested"):
                    result["frames_harvested"] = rendered["frames_harvested"]
            elif rendered.get("error"):
                result["browser_error"] = rendered["error"]
                if response is None:
                    if not result.get("error"):
                        result["error"] = rendered["error"]
                else:
                    from apps.platform.services.site_intelligence.browser import (
                        extract_iframe_srcs,
                    )

                    result["iframe_srcs"] = extract_iframe_srcs(html, final_url)
    return result
