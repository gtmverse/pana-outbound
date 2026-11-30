"""Optional Playwright fetch for JS-rendered event pages (incl. iframe embeds)."""

from __future__ import annotations

import logging
import re
from typing import Any
from urllib.parse import urljoin, urlparse

logger = logging.getLogger(__name__)

RENDER_TIMEOUT_MS = 35000
THIN_TEXT_CHARS = 280
IFRAME_WAIT_MS = 18000

# Event sites often embed agenda/speakers/sponsors via these providers
EMBED_HOST_HINTS = (
    "whova.com",
    "whova.",
    "sched.com",
    "sessionize.com",
    "swapcard.com",
    "eventbrite.",
    "hopin.",
    "swoogo.",
    "cvent.",
    "eventsair.",
    "mapyourshow.",
    "expocad.",
    "certain.com",
)

EMBED_SHELL_MARKERS = (
    "powered by whova",
    "powered by**whova",
    "whova",
    "loading...",
    "loading…",
)


def extract_iframe_srcs(html: str, base_url: str = "") -> list[str]:
    """Collect iframe/srcdoc embed URLs from HTML (absolute when base_url given)."""
    if not html:
        return []
    try:
        from bs4 import BeautifulSoup
    except ImportError:
        srcs = re.findall(r'<iframe[^>]+src=["\']([^"\']+)["\']', html, flags=re.I)
        out = []
        for s in srcs:
            abs_u = urljoin(base_url, s) if base_url else s
            if abs_u and abs_u not in out:
                out.append(abs_u)
        return out

    soup = BeautifulSoup(html or "", "html.parser")
    found: list[str] = []
    for iframe in soup.find_all("iframe"):
        src = (iframe.get("src") or iframe.get("data-src") or "").strip()
        if not src or src.startswith(("javascript:", "about:blank", "data:")):
            continue
        abs_u = urljoin(base_url, src) if base_url else src
        if abs_u and abs_u not in found:
            found.append(abs_u)
    return found


def html_looks_like_embed_shell(html: str, text: str = "") -> bool:
    """True when the page is mostly a host shell waiting on an embed/iframe."""
    raw = (html or "").lower()
    body = (text or "").lower()
    combined = f"{raw}\n{body}"
    if not raw:
        return False

    has_iframe = "<iframe" in raw
    has_embed_host = any(h in combined for h in EMBED_HOST_HINTS)
    has_loading = any(m in combined for m in ("loading...", "loading…", ">loading<"))
    has_whova = "whova" in combined

    if has_iframe and (has_embed_host or has_whova):
        return True
    if has_whova and has_loading:
        return True
    if has_iframe and has_loading and len((text or "").strip()) < 2500:
        # Menu-heavy hosts still look "long"; still treat as embed shell
        # if Loading + iframe and little unique content beyond nav.
        return True
    return False


def page_text_is_thin(text: str, html: str = "") -> bool:
    """Heuristic: static HTML likely missing dynamic list / iframe content."""
    body = (text or "").strip()
    if html_looks_like_embed_shell(html, body):
        return True
    if len(body) < THIN_TEXT_CHARS:
        return True
    raw = (html or "").lower()
    # Common SPA shells / framework roots with little server HTML
    if len(body) < 800 and any(
        marker in raw
        for marker in (
            'id="__next"',
            'id="root"',
            'id="app"',
            "ng-version",
            "__nuxt",
            "data-reactroot",
        )
    ):
        return True
    # Explicit empty embed placeholder
    if re.search(r"loading[.….]{0,3}\s*$", body, re.I | re.M) and "<iframe" in raw:
        return True
    return False


def _frame_is_interesting(frame_url: str, main_url: str) -> bool:
    if not frame_url or frame_url in ("about:blank", "about:srcdoc"):
        return False
    # Skip chrome-extension / data
    if frame_url.startswith(("chrome", "devtools:", "data:")):
        return False
    main_host = (urlparse(main_url).hostname or "").lower()
    frame_host = (urlparse(frame_url).hostname or "").lower()
    if frame_host and main_host and frame_host == main_host:
        # Same-host iframe can still hold the agenda widget
        return True
    if any(h in frame_url.lower() for h in EMBED_HOST_HINTS):
        return True
    # Other cross-origin frames (ads, chat) — skip tiny/unrelated hosts later by text length
    return bool(frame_host and frame_host != main_host)


def _harvest_frames(page, main_url: str) -> list[dict[str, str]]:
    """Read text/HTML from child frames (Whova etc.)."""
    harvested: list[dict[str, str]] = []
    try:
        frames = list(page.frames)
    except Exception:
        return harvested

    for frame in frames:
        try:
            if frame == page.main_frame:
                continue
            frame_url = frame.url or ""
            if not _frame_is_interesting(frame_url, main_url):
                continue
            # Wait briefly for embed content
            try:
                frame.wait_for_load_state("domcontentloaded", timeout=8000)
            except Exception:
                pass
            try:
                frame.wait_for_selector("body", timeout=5000)
            except Exception:
                pass
            # Extra settle for Whova-style SPAs inside the iframe
            try:
                frame.wait_for_timeout(1500)
            except Exception:
                pass

            text = ""
            html = ""
            try:
                text = frame.locator("body").inner_text(timeout=8000) or ""
            except Exception:
                try:
                    text = frame.evaluate("() => document.body ? document.body.innerText : ''") or ""
                except Exception:
                    text = ""
            try:
                html = frame.content() or ""
            except Exception:
                html = ""

            text = (text or "").strip()
            # Ignore empty / still-loading frames
            if len(text) < 40 and "loading" in text.lower():
                continue
            if len(text) < 40 and len(html) < 200:
                continue
            harvested.append(
                {
                    "url": frame_url,
                    "text": text[:100000],
                    "html": html[:400000],
                }
            )
        except Exception as exc:
            logger.debug("Frame harvest skipped: %s", exc)
            continue
    return harvested


def _merge_iframe_into_html(main_html: str, frames: list[dict[str, str]]) -> str:
    """Append harvested iframe bodies so html_to_text / extractors can see them."""
    if not frames:
        return main_html or ""
    parts = [main_html or ""]
    for i, fr in enumerate(frames, start=1):
        src = fr.get("url") or f"frame-{i}"
        body_html = fr.get("html") or ""
        body_text = fr.get("text") or ""
        if body_html and len(body_html) > 80:
            parts.append(
                f'\n<section data-site-scrape-iframe="{src}">'
                f"<h2>Embedded content from {src}</h2>{body_html}</section>\n"
            )
        elif body_text:
            # Escape-ish: plain text block when HTML inaccessible (cross-origin lock)
            safe = (
                body_text.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
            )
            parts.append(
                f'\n<section data-site-scrape-iframe="{src}">'
                f"<h2>Embedded content from {src}</h2>"
                f"<pre>{safe}</pre></section>\n"
            )
    return "".join(parts)


def fetch_rendered_html(url: str, *, timeout_ms: int = RENDER_TIMEOUT_MS) -> dict[str, Any]:
    """
    Load URL in headless Chromium, wait for embeds, harvest iframe frames.

    Returns {html, error, mode, final_url, iframes, frames_harvested}.
    Never raises.
    """
    result: dict[str, Any] = {
        "html": "",
        "error": "",
        "mode": "playwright",
        "final_url": url,
        "iframes": [],
        "frames_harvested": 0,
    }
    try:
        from playwright.sync_api import sync_playwright
    except Exception as exc:
        result["error"] = f"playwright_unavailable: {exc}"
        logger.info("Playwright not available for site scrape: %s", exc)
        return result

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                context = browser.new_context(
                    user_agent=(
                        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                        "AppleWebKit/537.36 (KHTML, like Gecko) "
                        "Chrome/122.0.0.0 Safari/537.36"
                    ),
                    viewport={"width": 1400, "height": 1000},
                    java_script_enabled=True,
                )
                page = context.new_page()
                page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
                try:
                    page.wait_for_load_state("networkidle", timeout=min(15000, timeout_ms))
                except Exception:
                    pass

                # Wait for iframes to appear (Whova injects late)
                try:
                    page.wait_for_selector("iframe", timeout=IFRAME_WAIT_MS)
                except Exception:
                    pass

                # Nudge lazy loaders / intersection observers
                try:
                    page.evaluate(
                        """async () => {
                          for (let i = 0; i < 5; i++) {
                            window.scrollBy(0, Math.min(900, document.body.scrollHeight));
                            await new Promise(r => setTimeout(r, 400));
                          }
                          window.scrollTo(0, 0);
                        }"""
                    )
                except Exception:
                    pass

                # Give embeds more time after scroll
                try:
                    page.wait_for_timeout(2500)
                except Exception:
                    pass

                main_html = page.content() or ""
                final_url = page.url or url
                iframe_srcs = extract_iframe_srcs(main_html, final_url)
                result["iframes"] = iframe_srcs

                frames = _harvest_frames(page, final_url)

                # If iframes exist but frames yielded nothing, open each embed src
                if iframe_srcs and not frames:
                    for src in iframe_srcs[:4]:
                        if not any(h in src.lower() for h in EMBED_HOST_HINTS):
                            # Still try first couple of cross-origin iframes
                            if len(frames) >= 2:
                                continue
                        try:
                            embed_page = context.new_page()
                            try:
                                embed_page.goto(
                                    src,
                                    wait_until="domcontentloaded",
                                    timeout=min(20000, timeout_ms),
                                )
                                try:
                                    embed_page.wait_for_load_state(
                                        "networkidle", timeout=10000
                                    )
                                except Exception:
                                    pass
                                try:
                                    embed_page.wait_for_timeout(2000)
                                except Exception:
                                    pass
                                text = ""
                                try:
                                    text = (
                                        embed_page.locator("body").inner_text(timeout=8000)
                                        or ""
                                    )
                                except Exception:
                                    text = ""
                                html = embed_page.content() or ""
                                if len((text or "").strip()) >= 40 or len(html) > 500:
                                    frames.append(
                                        {
                                            "url": src,
                                            "text": (text or "").strip()[:100000],
                                            "html": html[:400000],
                                        }
                                    )
                            finally:
                                embed_page.close()
                        except Exception as exc:
                            logger.debug("Embed src fetch failed %s: %s", src, exc)

                result["frames_harvested"] = len(frames)
                result["html"] = _merge_iframe_into_html(main_html, frames)
                result["final_url"] = final_url
                context.close()
            finally:
                browser.close()
    except Exception as exc:
        result["error"] = str(exc)[:500]
        logger.warning("Playwright fetch failed for %s: %s", url, exc)

    return result
