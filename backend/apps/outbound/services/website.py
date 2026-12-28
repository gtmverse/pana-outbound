"""Fetch a customer's public website as plain text for AI analysis.

Reads the homepage plus a handful of high-signal same-site pages (about,
product, pricing, customers). Blocks private/internal targets, including
hostnames that resolve to private addresses, and follows no redirects off-site.
"""

from __future__ import annotations

import ipaddress
import logging
import re
import socket
from urllib.parse import urljoin, urlparse, urlunparse

import requests

logger = logging.getLogger(__name__)

USER_AGENT = "Mozilla/5.0 (compatible; OutboundProfileBot/1.0)"
MAX_PAGES = 6
MAX_BYTES = 1_500_000
PER_PAGE_CHARS = 12_000
TOTAL_CHARS = 45_000
PRIORITY_HINTS = (
    "about", "product", "platform", "solution", "pricing", "customer",
    "case-stud", "features", "why", "company",
)


class WebsiteFetchError(Exception):
    pass


def normalize_url(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    if not re.match(r"^https?://", raw, re.I):
        raw = f"https://{raw}"
    parsed = urlparse(raw)
    return urlunparse(parsed._replace(fragment="")).rstrip("/")


def _host(url: str) -> str:
    return (urlparse(url).hostname or "").lower().strip(".")


def _ip_is_public(value: str) -> bool:
    try:
        ip = ipaddress.ip_address(value)
    except ValueError:
        return False
    return not (
        ip.is_private or ip.is_loopback or ip.is_link_local
        or ip.is_reserved or ip.is_multicast or ip.is_unspecified
    )


def block_reason(url: str) -> str:
    """Human-readable reason this URL must not be fetched, else ''."""
    u = normalize_url(url)
    if not u:
        return "Website URL is required."
    parsed = urlparse(u)
    if parsed.scheme not in ("http", "https"):
        return "Only http(s) URLs are supported."
    host = _host(u)
    if not host or "." not in host:
        return "Enter a public website, e.g. https://example.com."
    if host == "localhost" or host.endswith(".localhost") or host.endswith(".internal"):
        return "That address is not a public website."
    if parsed.port and parsed.port not in (80, 443):
        return "Only standard web ports are supported."
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return "That website could not be found."
    addresses = {info[4][0] for info in infos}
    if not addresses or not all(_ip_is_public(a) for a in addresses):
        return "That address is not a public website."
    return ""


def html_to_text(html: str) -> str:
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html or "", "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "iframe", "form"]):
        tag.decompose()
    lines: list[str] = []
    title = soup.title.string.strip() if soup.title and soup.title.string else ""
    if title:
        lines.append(f"# {title}")
    meta = soup.find("meta", attrs={"name": "description"})
    if meta and meta.get("content"):
        lines.append(meta["content"].strip())
    root = soup.find("main") or soup.body or soup
    for el in root.find_all(["h1", "h2", "h3", "p", "li"]):
        text = el.get_text(" ", strip=True)
        if len(text) < 3:
            continue
        if el.name in ("h1", "h2", "h3"):
            lines.append(f"\n## {text}")
        elif el.name == "li":
            lines.append(f"- {text}")
        else:
            lines.append(text)
    out: list[str] = []
    for line in lines:
        if not out or out[-1] != line:
            out.append(line)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()


def _get(url: str) -> str:
    if block_reason(url):
        return ""
    resp = requests.get(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "text/html"},
        timeout=12,
        allow_redirects=False,
        stream=True,
    )
    # Follow at most a few redirects, re-checking every hop.
    hops = 0
    while resp.is_redirect and hops < 3:
        nxt = urljoin(url, resp.headers.get("Location", ""))
        resp.close()
        if block_reason(nxt):
            return ""
        url = nxt
        resp = requests.get(
            url,
            headers={"User-Agent": USER_AGENT, "Accept": "text/html"},
            timeout=12,
            allow_redirects=False,
            stream=True,
        )
        hops += 1
    if resp.status_code != 200 or "html" not in resp.headers.get("Content-Type", ""):
        resp.close()
        return ""
    body = resp.raw.read(MAX_BYTES, decode_content=True)
    resp.close()
    return body.decode(resp.encoding or "utf-8", errors="replace")


def _same_site_links(html: str, base_url: str) -> list[str]:
    from bs4 import BeautifulSoup

    base_host = _host(base_url).removeprefix("www.")
    soup = BeautifulSoup(html or "", "html.parser")
    seen: set[str] = set()
    ranked: list[tuple[int, str]] = []
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        absolute = normalize_url(urljoin(base_url + "/", href))
        if _host(absolute).removeprefix("www.") != base_host or absolute in seen:
            continue
        seen.add(absolute)
        path = urlparse(absolute).path.lower()
        score = next((i for i, hint in enumerate(PRIORITY_HINTS) if hint in path), None)
        if score is not None and path.count("/") <= 2:
            ranked.append((score, absolute))
    ranked.sort()
    return [url for _, url in ranked]


def find_logo_url(html: str, base_url: str) -> str:
    """Best icon/logo the site declares for itself ("" when none).

    Prefers apple-touch-icon (square, high-res), then SVG or large declared
    icons, then any icon link, then /favicon.ico. Only http(s) URLs; the
    server never downloads it (the browser shows it), so no DNS check here.
    """
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html or "", "html.parser")
    best: tuple[int, str] | None = None

    def consider(href: str, score: int) -> None:
        nonlocal best
        href = (href or "").strip()
        if not href or href.startswith("data:"):
            return
        absolute = urljoin(base_url + "/", href)
        if urlparse(absolute).scheme not in ("http", "https") or len(absolute) > 1000:
            return
        if best is None or score > best[0]:
            best = (score, absolute)

    for link in soup.find_all("link", href=True):
        rel = " ".join(link.get("rel") or []).lower()
        if "icon" not in rel:
            continue
        size = 0
        for token in (link.get("sizes") or "").lower().split():
            w = token.split("x")[0]
            if w.isdigit():
                size = max(size, int(w))
        if "apple-touch-icon" in rel:
            consider(link["href"], 1000 + (size or 180))
        elif (link.get("type") or "").endswith("svg") or link["href"].lower().split("?")[0].endswith(".svg"):
            consider(link["href"], 900)
        else:
            consider(link["href"], size or 32)
    meta = soup.find("meta", attrs={"property": "og:logo"}) or soup.find("meta", attrs={"itemprop": "logo"})
    if meta and meta.get("content"):
        consider(meta["content"], 950)
    if best is None:
        consider("/favicon.ico", 1)
    return best[1] if best else ""


def fetch_site_text(
    url: str,
    meta: dict | None = None,
    *,
    max_pages: int = MAX_PAGES,
    total_chars: int = TOTAL_CHARS,
) -> str:
    """Return cleaned text from the homepage and key pages, or raise WebsiteFetchError.

    meta: when given, filled with {"logo_url": ...} found on the homepage.
    """
    start = normalize_url(url)
    reason = block_reason(start)
    if reason:
        raise WebsiteFetchError(reason)
    try:
        home = _get(start)
    except requests.RequestException as exc:
        raise WebsiteFetchError("Could not reach that website.") from exc
    if not home:
        raise WebsiteFetchError("Could not read that website (no HTML returned).")

    if meta is not None:
        try:
            meta["logo_url"] = find_logo_url(home, start)
        except Exception:  # never fail the crawl over a logo
            meta["logo_url"] = ""
    sections = [f"[Page] {start}\n{html_to_text(home)[:PER_PAGE_CHARS]}"]
    for link in _same_site_links(home, start)[: max_pages - 1]:
        try:
            html = _get(link)
        except requests.RequestException:
            continue
        text = html_to_text(html)[:PER_PAGE_CHARS] if html else ""
        if text:
            sections.append(f"[Page] {link}\n{text}")
        if sum(len(s) for s in sections) >= total_chars:
            break
    return "\n\n".join(sections)[:total_chars]


SITE_ICON_TTL = 7 * 24 * 3600
SITE_ICON_MISS_TTL = 24 * 3600


def site_icon(host: str) -> str:
    """The icon a site declares for itself, cached ("" when it can't be read).

    Many sites have no /favicon.ico and only link their icon from the page,
    so read the home page once and remember the answer.
    """
    from django.core.cache import cache

    host = (host or "").strip().lower()
    if not host or block_reason(f"https://{host}"):
        return ""
    key = f"outbound:site-icon:{host}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    try:
        html = _get(f"https://{host}")
    except Exception:  # noqa: BLE001 - an unreachable site just has no icon
        html = ""
    icon = find_logo_url(html, f"https://{host}") if html else ""
    cache.set(key, icon, SITE_ICON_TTL if icon else SITE_ICON_MISS_TTL)
    return icon


def site_icons(hosts: list[str]) -> dict[str, str]:
    """site_icon for several hosts at once."""
    from concurrent.futures import ThreadPoolExecutor

    unique = list(dict.fromkeys(h for h in hosts if h))
    if not unique:
        return {}
    with ThreadPoolExecutor(max_workers=min(6, len(unique))) as pool:
        return dict(zip(unique, pool.map(site_icon, unique)))
