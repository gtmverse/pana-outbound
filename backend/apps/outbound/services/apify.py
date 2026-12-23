"""Apify client for LinkedIn hashtag scraping (event prospecting).

Ported from event-management's pre_event_signals Apify service: start a run,
poll until it ends, read the dataset, record compute units in the credit ledger.
"""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone as dt_timezone
from typing import Any
from urllib.parse import urlparse

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

APIFY_BASE = "https://api.apify.com/v2"
TERMINAL_FAILURE_STATUSES = frozenset({"FAILED", "ABORTED", "TIMED-OUT"})

# Inputs below are built for these exact actors; an override must accept the same input.
DEFAULT_ACTORS = {
    "linkedin_posts": "apimaestro/linkedin-posts-search-scraper-no-cookies",
}

_LINKEDIN_ORG_PREFIXES = frozenset({"company", "school", "showcase"})


class ApifyError(Exception):
    pass


def is_configured() -> bool:
    return bool(_token())


def _token() -> str:
    return (getattr(settings, "APIFY_API_TOKEN", "") or "").strip()


def _actors() -> dict:
    merged = dict(DEFAULT_ACTORS)
    merged.update(getattr(settings, "APIFY_ACTOR_OVERRIDES", None) or {})
    return merged


def _run_timeout() -> int:
    return int(getattr(settings, "APIFY_RUN_TIMEOUT", 600))


def _poll_interval() -> int:
    return int(getattr(settings, "APIFY_POLL_INTERVAL", 5))


def _compute_units(run: dict) -> float | None:
    for source in (run.get("stats") or {}, run.get("usage") or {}):
        for key in ("computeUnits", "ACTOR_COMPUTE_UNITS"):
            if key in source:
                try:
                    return float(source[key])
                except (TypeError, ValueError):
                    return None
    return None


def _usage_usd(run: dict) -> float | None:
    try:
        return float(run["usageTotalUsd"]) if run.get("usageTotalUsd") is not None else None
    except (TypeError, ValueError):
        return None


def run_actor(actor_id: str, input_data: dict, *, timeout: int | None = None) -> list[dict]:
    """Run an actor to completion and return its dataset items. Raises ApifyError."""
    token = _token()
    if not token:
        raise ApifyError("LinkedIn search is not configured. Set APIFY_API_TOKEN.")

    try:
        response = requests.post(
            f"{APIFY_BASE}/acts/{actor_id.replace('/', '~')}/runs",
            params={"token": token},
            json=input_data,
            timeout=30,
        )
    except requests.RequestException as exc:
        raise ApifyError("Could not reach Apify.") from exc
    if response.status_code >= 400:
        logger.warning("Apify start %s HTTP %s: %s", actor_id, response.status_code, response.text[:300])
        raise ApifyError(f"Apify refused the LinkedIn search (HTTP {response.status_code}).")
    run = (response.json() or {}).get("data") or {}
    run_id = run.get("id")
    if not run_id:
        raise ApifyError("Apify did not start the LinkedIn search.")

    deadline = time.time() + (timeout or _run_timeout())
    try:
        while True:
            status = run.get("status")
            if status == "SUCCEEDED":
                break
            if status in TERMINAL_FAILURE_STATUSES:
                raise ApifyError(f"The LinkedIn search ended with {status}: {run.get('statusMessage') or ''}".strip())
            if time.time() >= deadline:
                raise ApifyError("The LinkedIn search took too long.")
            time.sleep(_poll_interval())
            try:
                polled = requests.get(f"{APIFY_BASE}/actor-runs/{run_id}", params={"token": token}, timeout=15)
            except requests.RequestException as exc:
                raise ApifyError("Lost contact with Apify during the LinkedIn search.") from exc
            if polled.status_code >= 400:
                raise ApifyError(f"Apify run check failed (HTTP {polled.status_code}).")
            run = (polled.json() or {}).get("data") or {}

        dataset_id = run.get("defaultDatasetId")
        if not dataset_id:
            return []
        try:
            items = requests.get(f"{APIFY_BASE}/datasets/{dataset_id}/items", params={"token": token}, timeout=60)
        except requests.RequestException as exc:
            raise ApifyError("Could not read the LinkedIn search results.") from exc
        if items.status_code >= 400:
            raise ApifyError(f"Could not read the LinkedIn search results (HTTP {items.status_code}).")
        data = items.json()
        return data if isinstance(data, list) else []
    finally:
        try:
            from apps.billing.services.credits.providers import record_apify_compute_units

            record_apify_compute_units(
                run_id=run_id,
                compute_units=_compute_units(run),
                actor=actor_id,
                usage_total_usd=_usage_usd(run),
            )
        except Exception:
            logger.exception("Failed to record Apify usage for run %s", run_id)


# ------------------------------------------------------------- LinkedIn posts


def _path_prefix(url: str) -> str:
    path = urlparse((url or "").strip()).path.lower().strip("/")
    return path.split("/")[0] if path else ""


def _is_company_author(profile_url: str, author: dict) -> bool:
    if profile_url and _path_prefix(profile_url) in _LINKEDIN_ORG_PREFIXES:
        return True
    for key in ("type", "authorType", "profileType"):
        if str(author.get(key) or "").strip().lower() in ("company", "organization", "school", "org"):
            return True
    return bool(author.get("isCompany") or author.get("is_company"))


def _handle_from_url(url: str) -> str:
    path = urlparse((url or "").strip()).path.strip("/")
    if path.startswith("in/"):
        return path.split("/", 1)[1].split("/")[0]
    return path.split("/")[-1] if path else ""


def _int(value: Any) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _posted_at(value: Any) -> str:
    if isinstance(value, dict):
        ts = value.get("timestamp")
        if isinstance(ts, (int, float)) and ts > 0:
            seconds = ts / 1000 if ts > 1e11 else ts
            return datetime.fromtimestamp(seconds, tz=dt_timezone.utc).isoformat()
        return str(value.get("date") or "")
    return str(value or "")


def normalize_linkedin_post(raw: dict) -> dict | None:
    """One post-search item -> {name, headline, profile_url, handle, post_url, text, posted_at, engagement}.

    None for summary rows, items without an author, and company/school pages.
    """
    if not isinstance(raw, dict) or raw.get("type") == "summary":
        return None
    author = raw.get("author") or raw.get("authorDetails") or raw.get("author_info") or {}
    if not isinstance(author, dict):
        author = {}

    profile_url = (
        raw.get("profileUrl")
        or raw.get("authorProfileUrl")
        or author.get("profile_url")
        or author.get("profileUrl")
        or author.get("linkedinUrl")
        or author.get("url")
        or ""
    )
    profile_url = profile_url.split("?", 1)[0] if isinstance(profile_url, str) else ""
    handle = (
        raw.get("publicIdentifier")
        or author.get("publicIdentifier")
        or author.get("public_identifier")
        or author.get("username")
        or _handle_from_url(profile_url)
    )
    if not profile_url and handle:
        profile_url = f"https://www.linkedin.com/in/{handle}"
    if not profile_url or _is_company_author(profile_url, author):
        return None

    stats = raw.get("stats") if isinstance(raw.get("stats"), dict) else {}
    engagement = raw.get("engagement") if isinstance(raw.get("engagement"), dict) else {}
    content = raw.get("content")
    return {
        "name": str(
            raw.get("fullName") or raw.get("name") or raw.get("authorName") or author.get("name") or author.get("fullName") or ""
        ).strip(),
        "headline": str(
            raw.get("headline")
            or raw.get("authorHeadline")
            or author.get("headline")
            or author.get("title")
            or author.get("info")
            or author.get("position")
            or ""
        ).strip(),
        "profile_url": profile_url,
        "handle": handle or "",
        "post_url": str(raw.get("postUrl") or raw.get("url") or raw.get("post_url") or ""),
        "text": str(raw.get("text") or (content if isinstance(content, str) else "") or raw.get("commentary") or "")[:2000],
        "posted_at": _posted_at(raw.get("postedAt") or raw.get("posted_at") or raw.get("createdAt")),
        "engagement": sum(
            _int(v)
            for v in (
                stats.get("total_reactions"),
                stats.get("comments"),
                stats.get("shares"),
                engagement.get("likes"),
                engagement.get("comments"),
                engagement.get("shares"),
            )
        ),
    }


def scrape_linkedin_hashtag(hashtag: str, *, max_posts: int = 100) -> list[dict]:
    """Recent LinkedIn posts for one hashtag, normalized, people only. Raises ApifyError."""
    tag = (hashtag or "").strip().lstrip("#")
    if not tag:
        return []
    raw_items = run_actor(
        _actors()["linkedin_posts"],
        {"keyword": f"#{tag}", "sort_type": "date_posted", "total_posts": max_posts},
        timeout=max(_run_timeout(), 300),
    )
    return [post for post in (normalize_linkedin_post(item) for item in raw_items) if post]
