"""
Phase 1 Discover validation: LLM proposes; website proves; deterministic rules verify.

Statuses:
  verified     — strong evidence for name (+ dates when extractable)
  needs_review — event likely real but important fields lack evidence / mismatch
  rejected     — hard fail (no source, unreachable, name absent from page)

JEV is intentionally out of scope here (Phase 3).
"""

from __future__ import annotations

import ipaddress
import json
import logging
import re
import socket
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from html import unescape
from typing import Any
from urllib.parse import urljoin, urlparse

import requests
from django.conf import settings
from django.utils import timezone

logger = logging.getLogger(__name__)

_METADATA_HOSTS = frozenset(
    {
        "metadata.google.internal",
        "metadata.google.com",
        "metadata",
    }
)


class BlockedDiscoveryURL(Exception):
    """URL scheme or address is not safe to fetch."""


def _unwrap_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address):
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return _unwrap_ip(ip.ipv4_mapped)
        if ip in ipaddress.IPv6Network("64:ff9b::/96"):
            return ipaddress.IPv4Address(ip.packed[-4:])
        if ip in ipaddress.IPv6Network("2002::/16"):
            return ipaddress.IPv4Address(ip.packed[2:6])
    return ip


def _ip_is_blocked(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    ip = _unwrap_ip(ip)
    return not bool(getattr(ip, "is_global", False))


def _literal_ip(host: str):
    text = (host or "").strip().lower()
    if text.isdigit():
        try:
            return ipaddress.IPv4Address(int(text))
        except (ValueError, OSError):
            return None
    try:
        return ipaddress.ip_address(text)
    except ValueError:
        return None


def discovery_url_is_public(url: str) -> bool:
    """False for non-http(s) URLs and for private, loopback, link-local, or metadata targets.

    A hostname that does not resolve is treated as public here so a DNS blip
    does not drop an event. The fetch itself still refuses a resolved blocked IP.
    """
    parsed = urlparse((url or "").strip())
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host or host in _METADATA_HOSTS:
        return False
    literal = _literal_ip(host)
    if literal is not None:
        return not _ip_is_blocked(literal)
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return True
    if not infos:
        return False
    for info in infos:
        try:
            addr = ipaddress.ip_address(info[4][0])
        except ValueError:
            return False
        if _ip_is_blocked(addr):
            return False
    return True


def _cap_response_body(resp, limit: int) -> None:
    if not isinstance(resp, requests.Response):
        return
    try:
        chunks = []
        size = 0
        for chunk in resp.iter_content(65536):
            if not chunk:
                continue
            chunks.append(chunk)
            size += len(chunk)
            if size >= limit:
                break
        resp._content = b"".join(chunks)[:limit]
    except Exception:
        return
    finally:
        try:
            resp.close()
        except Exception:
            pass


def _hostname_resolves(url: str) -> None:
    """Raise socket.gaierror when the hostname does not exist.

    The request URL keeps the original hostname so TLS can check the certificate.
    Each hop is still refused when it resolves to a blocked address.
    """
    host = (urlparse(url).hostname or "").strip().lower().rstrip(".")
    if not host or _literal_ip(host) is not None:
        return
    socket.getaddrinfo(host, None)


def public_http_request(method: str, url: str, **kwargs):
    """Request a public http(s) URL and refuse redirects onto blocked addresses.

    TODO: check the connected peer address after connect (DNS rebinding).
    The hostname must stay in the URL so SNI and the Host header stay correct.
    """
    timeout = kwargs.pop("timeout", 10)
    headers = kwargs.pop("headers", None)
    stream = kwargs.pop("stream", False)
    kwargs.pop("allow_redirects", None)
    current = url
    for _hop in range(5):
        if not discovery_url_is_public(current):
            raise BlockedDiscoveryURL(current)
        _hostname_resolves(current)
        resp = requests.request(
            method,
            current,
            allow_redirects=False,
            timeout=timeout,
            headers=headers,
            stream=True,
            **kwargs,
        )
        if resp.status_code in (301, 302, 303, 307, 308):
            location = resp.headers.get("Location") or ""
            resp.close()
            if not location:
                return resp
            current = urljoin(current, location)
            if resp.status_code in (301, 302, 303):
                method = "GET"
            continue
        _cap_response_body(resp, 2 * 1024 * 1024)
        return resp
    raise BlockedDiscoveryURL(current)


STATUS_VERIFIED = "verified"
STATUS_NEEDS_REVIEW = "needs_review"
STATUS_REJECTED = "rejected"

_FETCH_TIMEOUT = 12
_MAX_BODY_CHARS = 400_000
_EXCERPT_CHARS = 12_000
_UA = (
    "Mozilla/5.0 (compatible; PanaEventsDiscovery/1.0; +https://pana.space) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)

_MONTHS = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

_STOP_NAME_TOKENS = frozenset(
    {
        "the",
        "and",
        "or",
        "of",
        "for",
        "in",
        "at",
        "to",
        "a",
        "an",
        "on",
        "by",
        "with",
        "from",
        "event",
        "events",
        "conference",
        "summit",
        "expo",
        "forum",
        "annual",
        "world",
        "global",
        "edition",
    }
)

_AGGREGATOR_HOST_FRAGMENTS = frozenset(
    {
        "linkedin.com",
        "facebook.com",
        "twitter.com",
        "x.com",
        "instagram.com",
        "youtube.com",
        "medium.com",
        "wikipedia.org",
        "google.com",
        "bing.com",
        "eventbrite.com",
        "meetup.com",
        "ticketmaster.com",
        "crunchbase.com",
        "bloomberg.com",
        "techcrunch.com",
    }
)


@dataclass
class PageEvidence:
    url_original: str
    url_final: str = ""
    http_status: int | None = None
    title: str = ""
    text: str = ""
    text_excerpt: str = ""
    # Absolute hrefs found on the page (capped).
    links: list[str] = field(default_factory=list)
    fetched_at: str = ""
    error: str = ""
    meta_title: str = ""
    meta_description: str = ""
    og_title: str = ""
    og_description: str = ""
    og_image: str = ""
    twitter_image: str = ""
    og_site_name: str = ""
    jsonld: list = field(default_factory=list)


@dataclass
class CorroborationResult:
    status: str
    issues: list[dict[str, Any]] = field(default_factory=list)
    corrections: dict[str, Any] = field(default_factory=dict)
    evidence: dict[str, Any] = field(default_factory=dict)
    checks: dict[str, Any] = field(default_factory=dict)
    # Applied field values after corrections (None = keep claim).
    start_date: date | None = None
    end_date: date | None = None
    event_url: str = ""
    registration_url: str = ""
    page: PageEvidence | None = None


def page_corroborate_enabled() -> bool:
    return bool(getattr(settings, "DISCOVERY_PAGE_CORROBORATE", True))


def require_source_url() -> bool:
    return bool(getattr(settings, "DISCOVERY_REQUIRE_SOURCE_URL", True))


def _meta_attrs(tag: str) -> dict[str, str]:
    attrs = {}
    for match in re.finditer(
        r"""([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')""",
        tag,
        re.I,
    ):
        attrs[match.group(1).lower()] = unescape(match.group(2) or match.group(3) or "").strip()
    return attrs


def extract_page_metadata(html: str) -> dict[str, Any]:
    """Read meta and JSON-LD before the visible-text strip drops them."""
    raw = html or ""
    meta = {
        "meta_title": "",
        "meta_description": "",
        "og_title": "",
        "og_description": "",
        "og_image": "",
        "twitter_image": "",
        "og_site_name": "",
        "jsonld": [],
    }
    for match in re.finditer(r"<meta\b([^>]*)>", raw, re.I):
        attrs = _meta_attrs(match.group(1))
        content = attrs.get("content") or ""
        if not content:
            continue
        key = (attrs.get("property") or attrs.get("name") or "").lower()
        if key == "description" and not meta["meta_description"]:
            meta["meta_description"] = content
        elif key == "og:title":
            meta["og_title"] = content
        elif key == "og:description":
            meta["og_description"] = content
        elif key == "og:image":
            meta["og_image"] = content
        elif key == "twitter:image":
            meta["twitter_image"] = content
        elif key == "og:site_name":
            meta["og_site_name"] = content
    title_match = re.search(r"<title[^>]*>(.*?)</title>", raw, re.I | re.S)
    if title_match:
        meta["meta_title"] = unescape(re.sub(r"\s+", " ", title_match.group(1))).strip()
    blocks = []
    for match in re.finditer(
        r'<script[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
        raw,
        re.I | re.S,
    ):
        try:
            parsed = json.loads(match.group(1).strip())
        except (json.JSONDecodeError, ValueError):
            continue
        blocks.extend(_flatten_jsonld(parsed))
    meta["jsonld"] = blocks
    return meta


def _flatten_jsonld(data) -> list[dict]:
    if isinstance(data, list):
        rows = []
        for item in data:
            rows.extend(_flatten_jsonld(item))
        return rows
    if not isinstance(data, dict):
        return []
    graph = data.get("@graph")
    if isinstance(graph, list):
        return _flatten_jsonld(graph)
    return [data]


def _strip_html(html: str) -> tuple[str, str]:
    """Return (title, visible_text)."""
    raw = html or ""
    title = ""
    m = re.search(r"<title[^>]*>(.*?)</title>", raw, re.I | re.S)
    if m:
        title = unescape(re.sub(r"\s+", " ", m.group(1))).strip()
    # Drop script/style/noscript
    cleaned = re.sub(
        r"<(script|style|noscript|svg)\b[^>]*>.*?</\1>",
        " ",
        raw,
        flags=re.I | re.S,
    )
    cleaned = re.sub(r"<!--.*?-->", " ", cleaned, flags=re.S)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    text = unescape(re.sub(r"\s+", " ", cleaned)).strip()
    return title, text


_TICKET_PATH_HINTS = (
    "register",
    "registration",
    "ticket",
    "tickets",
    "buy",
    "attend",
    "signup",
    "sign-up",
    "get-tickets",
    "gettickets",
)


def _normalize_url_key(url: str) -> str:
    try:
        p = urlparse((url or "").strip())
    except Exception:
        return (url or "").strip().lower().rstrip("/")
    host = (p.netloc or "").lower()
    if host.startswith("www."):
        host = host[4:]
    path = (p.path or "/").rstrip("/").lower() or "/"
    return f"{host}{path}"


def extract_page_links(html: str, base_url: str) -> list[str]:
    """Collect absolute http(s) hrefs from an HTML document."""
    from urllib.parse import urljoin

    raw = html or ""
    out: list[str] = []
    seen: set[str] = set()
    for m in re.finditer(r"""href\s*=\s*["']([^"']+)["']""", raw, re.I):
        href = unescape(m.group(1).strip())
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        abs_url = urljoin(base_url or "", href)
        if not abs_url.startswith(("http://", "https://")):
            continue
        key = _normalize_url_key(abs_url)
        if key in seen:
            continue
        seen.add(key)
        out.append(abs_url)
        if len(out) >= 80:
            break
    return out


def extract_registration_candidates(links: list[str], *, page_url: str = "") -> list[str]:
    """Prefer same-host links whose path looks like tickets/register."""
    try:
        page_host = urlparse(page_url).netloc.lower().lstrip("www.")
    except Exception:
        page_host = ""
    scored: list[tuple[int, str]] = []
    for link in links or []:
        try:
            p = urlparse(link)
        except Exception:
            continue
        host = (p.netloc or "").lower().lstrip("www.")
        path = (p.path or "").lower()
        if not any(h in path for h in _TICKET_PATH_HINTS):
            continue
        score = 2 if page_host and host == page_host else 1
        if any(h in path for h in ("ticket", "register", "registration")):
            score += 1
        scored.append((score, link))
    scored.sort(key=lambda x: (-x[0], len(x[1])))
    return [u for _, u in scored]


def resolve_registration_url(
    *,
    claimed: str,
    event_url: str,
    page_links: list[str],
) -> tuple[str, dict[str, Any] | None, bool]:
    """
    Keep a registration URL only when the event page links to it (or it is the
    event URL itself). Otherwise clear hallucinated /register paths.

    Returns (url, correction_or_None, accepted).
    """
    claim = (claimed or "").strip()
    event = (event_url or "").strip()
    page_keys = {_normalize_url_key(u) for u in (page_links or [])}
    if event:
        page_keys.add(_normalize_url_key(event))

    candidates = extract_registration_candidates(page_links or [], page_url=event)
    if claim:
        claim_key = _normalize_url_key(claim)
        if claim_key == _normalize_url_key(event):
            return claim, None, True
        if claim_key in page_keys:
            return claim, None, True
        # Claimed URL not on the page — do not trust LLM-invented ticket paths.
        if candidates:
            best = candidates[0]
            return (
                best,
                {"from": claim, "to": best, "reason": "not_linked_from_event_page"},
                True,
            )
        return (
            "",
            {"from": claim, "to": "", "reason": "not_linked_from_event_page"},
            False,
        )

    if candidates:
        return candidates[0], {"from": "", "to": candidates[0], "reason": "from_event_page"}, True
    return "", None, True


def fetch_discovery_page(url: str) -> PageEvidence:
    """GET an event/source page and return title + cleaned text excerpt."""
    evidence = PageEvidence(
        url_original=url,
        fetched_at=timezone.now().isoformat(),
    )
    if not url:
        evidence.error = "empty_url"
        return evidence
    if not discovery_url_is_public(url):
        evidence.error = "blocked_url"
        logger.info("Discovery blocked non-public URL: %s", url)
        return evidence
    try:
        resp = public_http_request(
            "GET",
            url,
            timeout=_FETCH_TIMEOUT,
            headers={"User-Agent": _UA, "Accept": "text/html,application/xhtml+xml"},
        )
        evidence.http_status = resp.status_code
        evidence.url_final = str(resp.url or url)
        if resp.status_code in (404, 410):
            evidence.error = "not_found"
            return evidence
        if resp.status_code >= 400:
            evidence.error = f"http_{resp.status_code}"
            # Still try to parse body if any — useful for soft review.
        body = (resp.text or "")[:_MAX_BODY_CHARS]
        meta = extract_page_metadata(body)
        evidence.meta_title = meta["meta_title"]
        evidence.meta_description = meta["meta_description"]
        evidence.og_title = meta["og_title"]
        evidence.og_description = meta["og_description"]
        evidence.og_image = meta["og_image"]
        evidence.twitter_image = meta["twitter_image"]
        evidence.og_site_name = meta["og_site_name"]
        evidence.jsonld = meta["jsonld"]
        title, text = _strip_html(body)
        evidence.title = title
        evidence.text = text
        evidence.text_excerpt = text[:_EXCERPT_CHARS]
        evidence.links = extract_page_links(body, evidence.url_final or url)
    except BlockedDiscoveryURL as exc:
        evidence.error = "blocked_url"
        logger.info("Discovery blocked non-public URL: %s", exc)
    except requests.RequestException as exc:
        evidence.error = type(exc).__name__
        logger.info("Discovery page fetch failed for %s: %s", url, exc)
    except OSError:
        evidence.error = "dns_error"
        logger.info("Discovery page DNS failed for %s", url)
    return evidence


def _name_tokens(name: str) -> list[str]:
    parts = re.findall(r"[a-z0-9]+", (name or "").lower())
    out: list[str] = []
    for p in parts:
        if p.isdigit() and len(p) == 4:
            continue  # year — too common
        if len(p) < 3 and p not in {"hr", "ai", "uk", "eu", "us"}:
            continue
        if p in _STOP_NAME_TOKENS:
            continue
        out.append(p)
    return out


_GEO_NAME_TOKENS = frozenset(
    {
        "india",
        "china",
        "japan",
        "korea",
        "asia",
        "europe",
        "america",
        "africa",
        "london",
        "paris",
        "berlin",
        "dubai",
        "singapore",
        "mumbai",
        "delhi",
        "bangkok",
        "tokyo",
        "usa",
        "uk",
    }
)


def name_matches_page(event_name: str, title: str, text: str) -> tuple[bool, float]:
    """
    Return (strong_enough, match_score).

    Requires a phrase/bigram hit or a high share of *distinctive* tokens so that
    listicles like "Best HR conferences in India" do not verify "HR Tech India".
    """
    tokens = _name_tokens(event_name)
    if not tokens:
        return False, 0.0
    hay = f"{title or ''} {text or ''}".lower()
    compact_hay = re.sub(r"[^a-z0-9]+", "", hay)

    phrase = " ".join(tokens)
    compact_name = "".join(tokens)
    if phrase in hay or compact_name in compact_hay:
        return True, 1.0

    # Title contains most of the event name (without year stopwords already dropped).
    title_l = (title or "").lower()
    if title_l and phrase in title_l:
        return True, 1.0

    bigrams = [f"{tokens[i]} {tokens[i + 1]}" for i in range(len(tokens) - 1)]
    bigram_hits = sum(
        1
        for b in bigrams
        if b in hay or b.replace(" ", "") in compact_hay
    )
    if bigram_hits >= 1:
        return True, round(bigram_hits / max(len(bigrams), 1), 3)

    distinctive = [
        t for t in tokens if len(t) >= 4 and t not in _GEO_NAME_TOKENS and t not in {"tech", "technology"}
    ]
    # "tech" alone is too weak; keep if paired with another distinctive token.
    soft_distinctive = [t for t in tokens if len(t) >= 4 and t not in _GEO_NAME_TOKENS]
    hits = sum(
        1
        for t in tokens
        if re.search(rf"\b{re.escape(t)}\b", hay) or t in compact_hay
    )
    ratio = hits / len(tokens)

    if distinctive:
        d_hits = sum(
            1
            for t in distinctive
            if re.search(rf"\b{re.escape(t)}\b", hay) or t in compact_hay
        )
        if d_hits >= max(1, (len(distinctive) + 1) // 2) and ratio >= 0.6:
            return True, round(ratio, 3)
        return False, round(ratio, 3)

    if soft_distinctive and ratio >= 0.75:
        s_hits = sum(
            1
            for t in soft_distinctive
            if re.search(rf"\b{re.escape(t)}\b", hay) or t in compact_hay
        )
        if s_hits >= 2:
            return True, round(ratio, 3)

    return False, round(ratio, 3)


def _parse_month_day_year(month: str, day: str, year: str) -> date | None:
    m = _MONTHS.get(month.lower().rstrip("."))
    if not m:
        return None
    try:
        return date(int(year), m, int(day))
    except ValueError:
        return None


def extract_dates_from_text(text: str) -> list[date]:
    """Pull plausible event dates from page text (ISO + Month D, YYYY ranges)."""
    found: list[date] = []
    seen: set[date] = set()

    def add(d: date | None) -> None:
        if d and d not in seen:
            seen.add(d)
            found.append(d)

    blob = text or ""
    for m in re.finditer(r"\b(20\d{2})-(\d{2})-(\d{2})\b", blob):
        try:
            add(date(int(m.group(1)), int(m.group(2)), int(m.group(3))))
        except ValueError:
            pass

    # November 18–19, 2026 / Nov 18-19 2026
    range_re = re.compile(
        r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2})\s*[–—\-]\s*(\d{1,2}),?\s+(20\d{2})\b",
        re.I,
    )
    for m in range_re.finditer(blob):
        add(_parse_month_day_year(m.group(1), m.group(2), m.group(4)))
        add(_parse_month_day_year(m.group(1), m.group(3), m.group(4)))

    # November 18, 2026
    single_re = re.compile(
        r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(20\d{2})\b",
        re.I,
    )
    for m in single_re.finditer(blob):
        add(_parse_month_day_year(m.group(1), m.group(2), m.group(3)))

    # 18–19 November 2026
    euro_re = re.compile(
        r"\b(\d{1,2})\s*[–—\-]\s*(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(20\d{2})\b",
        re.I,
    )
    for m in euro_re.finditer(blob):
        add(_parse_month_day_year(m.group(3), m.group(1), m.group(4)))
        add(_parse_month_day_year(m.group(3), m.group(2), m.group(4)))

    return found


def _nearest_date(claimed: date, candidates: list[date], *, tolerance_days: int = 1) -> date | None:
    if not claimed or not candidates:
        return None
    best = None
    best_delta = None
    for c in candidates:
        delta = abs((c - claimed).days)
        if best_delta is None or delta < best_delta:
            best = c
            best_delta = delta
    if best is not None and best_delta is not None and best_delta <= tolerance_days:
        return best
    return None


def _best_date_correction(
    claimed: date | None, candidates: list[date], *, window_days: int = 45
) -> date | None:
    """If claimed is wrong but a nearby page date exists, suggest correction."""
    if not claimed or not candidates:
        return None
    # Prefer same-year candidates closest to claimed within window.
    same_year = [c for c in candidates if c.year == claimed.year] or candidates
    best = min(same_year, key=lambda c: abs((c - claimed).days))
    if abs((best - claimed).days) <= window_days and best != claimed:
        return best
    return None


def venue_matches_page(venue: dict, text: str) -> bool | None:
    """True/False when we can judge; None if no venue claim."""
    city = str((venue or {}).get("city") or "").strip().lower()
    country = str((venue or {}).get("country") or "").strip().lower()
    if not city and not country:
        return None
    hay = (text or "").lower()
    if city and city in hay:
        return True
    if country and len(country) >= 3 and country in hay:
        return True
    # Common aliases
    aliases = {
        "usa": ("united states", "u.s.", "us,"),
        "uk": ("united kingdom", "u.k."),
        "uae": ("united arab emirates", "dubai"),
    }
    for key, alts in aliases.items():
        if country in (key, *alts) or city in alts:
            if any(a in hay for a in (key, *alts)):
                return True
    if city or country:
        return False
    return None


def looks_like_event_page(title: str, text: str) -> bool:
    hay = f"{title or ''} {text or ''}".lower()
    if not hay.strip():
        return False
    signals = (
        "conference",
        "summit",
        "expo",
        "exhibition",
        "event",
        "register",
        "registration",
        "agenda",
        "speakers",
        "venue",
        "tickets",
        "attendees",
        "sponsor",
    )
    hits = sum(1 for s in signals if s in hay)
    return hits >= 2


def official_host_heuristic(event_name: str, url: str) -> bool | None:
    """
    Weak signal: host shares a significant token with the event name.
    Aggregator hosts → False. Unknown → None.
    """
    if not url:
        return None
    try:
        host = (urlparse(url).hostname or "").lower()
    except Exception:
        return None
    if not host:
        return None
    if any(frag in host for frag in _AGGREGATOR_HOST_FRAGMENTS):
        return False
    tokens = [t for t in _name_tokens(event_name) if len(t) >= 4]
    if not tokens:
        return None
    host_compact = host.replace(".", "").replace("-", "")
    if any(t in host or t in host_compact for t in tokens):
        return True
    return None


def corroborate_candidate(
    *,
    event_name: str,
    start_date: date | None,
    end_date: date | None,
    event_url: str,
    citations: list[str] | None,
    venue: dict | None,
    registration_url: str = "",
) -> CorroborationResult:
    """
    Fetch source page and compare claimed fields to evidence.

    Rejects when there is no usable source or the name is absent from the page.
    Registration/ticket URLs are kept only when linked from the event page.
    """
    issues: list[dict[str, Any]] = []
    corrections: dict[str, Any] = {}
    checks: dict[str, Any] = {
        "name_match": False,
        "date_match": None,
        "venue_match": None,
        "official_host": None,
        "event_page_signal": False,
        "name_token_ratio": 0.0,
        "registration_url_on_page": None,
    }

    source = (event_url or "").strip()
    if not source:
        for c in citations or []:
            if str(c).strip():
                source = str(c).strip()
                break

    if not source:
        return CorroborationResult(
            status=STATUS_REJECTED,
            issues=[{"code": "no_source_url", "field": "event_url", "detail": "No event_url or citation"}],
            checks=checks,
        )

    page = fetch_discovery_page(source)
    evidence = {
        "event_url_original": page.url_original,
        "event_url_final": page.url_final or page.url_original,
        "http_status": page.http_status,
        "title": page.title,
        "text_excerpt": page.text_excerpt,
        "fetched_at": page.fetched_at,
        "fetch_error": page.error or "",
        "link_count": len(page.links or []),
    }

    result = CorroborationResult(
        status=STATUS_NEEDS_REVIEW,
        issues=issues,
        corrections=corrections,
        evidence=evidence,
        checks=checks,
        start_date=start_date,
        end_date=end_date,
        event_url=page.url_final or source,
        registration_url=(registration_url or "").strip(),
        page=page,
    )

    if page.error == "not_found" or page.http_status in (404, 410):
        issues.append({"code": "source_not_found", "field": "event_url", "detail": page.error})
        result.status = STATUS_REJECTED
        return result

    if page.error and not page.text and not page.title:
        issues.append({"code": "source_unreachable", "field": "event_url", "detail": page.error})
        # Soft: keep for review — bot blocks are common.
        result.status = STATUS_NEEDS_REVIEW
        return result

    hay = f"{page.title} {page.text_excerpt}"
    checks["event_page_signal"] = looks_like_event_page(page.title, page.text_excerpt)
    if not checks["event_page_signal"]:
        issues.append(
            {
                "code": "weak_event_page_signal",
                "field": "event_url",
                "detail": "Page lacks typical event keywords",
            }
        )

    name_ok, ratio = name_matches_page(event_name, page.title, page.text_excerpt)
    checks["name_match"] = name_ok
    checks["name_token_ratio"] = round(ratio, 3)
    if not name_ok:
        issues.append(
            {
                "code": "name_not_on_page",
                "field": "event_name",
                "detail": f"token_ratio={ratio:.2f}",
            }
        )
        # Soft when the URL looks like a real event page (acronyms, rebrands,
        # or partial titles). Hard-reject only clear non-event / wrong pages.
        if checks.get("event_page_signal"):
            result.status = STATUS_NEEDS_REVIEW
        else:
            result.status = STATUS_REJECTED
            return result

    page_dates = extract_dates_from_text(f"{page.title} {page.text_excerpt}")
    if start_date:
        if _nearest_date(start_date, page_dates, tolerance_days=1):
            checks["date_match"] = True
        elif page_dates:
            corrected = _best_date_correction(start_date, page_dates)
            if corrected:
                corrections["start_date"] = {
                    "from": start_date.isoformat(),
                    "to": corrected.isoformat(),
                }
                result.start_date = corrected
                # Try to pair end date: same delta as claimed range if possible.
                if end_date and start_date:
                    span = (end_date - start_date).days
                    if span >= 0:
                        new_end = corrected + timedelta(days=span)
                        corrections["end_date"] = {
                            "from": end_date.isoformat() if end_date else None,
                            "to": new_end.isoformat(),
                        }
                        result.end_date = new_end
                checks["date_match"] = False
                issues.append(
                    {
                        "code": "date_mismatch",
                        "field": "start_date",
                        "detail": f"claimed={start_date.isoformat()} page≈{corrected.isoformat()}",
                    }
                )
            else:
                checks["date_match"] = False
                issues.append(
                    {
                        "code": "date_not_found_near_claim",
                        "field": "start_date",
                        "detail": "Page has dates but none near the claim",
                    }
                )
        else:
            checks["date_match"] = None
            issues.append(
                {
                    "code": "date_not_found_on_page",
                    "field": "start_date",
                    "detail": "Could not extract dates from page",
                }
            )

    vm = venue_matches_page(venue or {}, hay)
    checks["venue_match"] = vm
    if vm is False:
        issues.append(
            {
                "code": "venue_mismatch",
                "field": "venue",
                "detail": "Claimed city/country not found on page",
            }
        )

    oh = official_host_heuristic(event_name, result.event_url)
    checks["official_host"] = oh
    if oh is False:
        issues.append(
            {
                "code": "aggregator_or_unrelated_host",
                "field": "event_url",
                "detail": "Host looks like aggregator / social, not official event site",
            }
        )

    resolved_reg, reg_correction, reg_ok = resolve_registration_url(
        claimed=registration_url or "",
        event_url=result.event_url,
        page_links=page.links or [],
    )
    checks["registration_url_on_page"] = reg_ok if (registration_url or "").strip() else None
    result.registration_url = resolved_reg
    if reg_correction:
        corrections["registration_url"] = reg_correction
        if not resolved_reg and (registration_url or "").strip():
            issues.append(
                {
                    "code": "registration_url_unverified",
                    "field": "registration_url",
                    "detail": reg_correction.get("reason") or "cleared",
                }
            )
        elif resolved_reg and (registration_url or "").strip() and resolved_reg != (registration_url or "").strip():
            issues.append(
                {
                    "code": "registration_url_replaced",
                    "field": "registration_url",
                    "detail": f"from_page={resolved_reg}",
                }
            )

    # Status decision
    critical = {i["code"] for i in issues}
    soft_only = critical <= {
        "date_mismatch",  # corrected
        "weak_event_page_signal",
        "venue_mismatch",
        "aggregator_or_unrelated_host",
        "date_not_found_on_page",
        "date_not_found_near_claim",
        "registration_url_unverified",
        "registration_url_replaced",
    }

    if name_ok and checks.get("date_match") is True and oh is not False:
        # Strong path — ignore weak_event_page_signal if name+date solid.
        result.status = STATUS_VERIFIED
        # Drop weak_event_page_signal from blocking
        issues[:] = [i for i in issues if i["code"] != "weak_event_page_signal"]
    elif name_ok and "date_mismatch" in critical and "start_date" in corrections:
        # We corrected dates from the page — treat as verified after correction
        # unless host is clearly wrong.
        if oh is False:
            result.status = STATUS_NEEDS_REVIEW
        else:
            result.status = STATUS_VERIFIED
            issues[:] = [
                i
                for i in issues
                if i["code"] not in ("weak_event_page_signal",)
            ]
    elif name_ok and soft_only:
        result.status = STATUS_NEEDS_REVIEW
    elif name_ok:
        result.status = STATUS_NEEDS_REVIEW
    elif checks.get("event_page_signal"):
        # Name weak/absent but page still looks like an event — keep for review.
        result.status = STATUS_NEEDS_REVIEW
    else:
        result.status = STATUS_REJECTED

    result.issues = issues
    result.corrections = corrections
    result.checks = checks
    return result


def build_validation_payload(
    result: CorroborationResult,
    *,
    claimed: dict[str, Any],
) -> dict[str, Any]:
    """Shape stored under payload.validation."""
    return {
        "status": result.status,
        "issues": result.issues,
        "corrections": result.corrections,
        "claimed": claimed,
        "evidence": result.evidence,
        "checks": result.checks,
        "validated_at": timezone.now().isoformat(),
    }
