import logging
import time
from typing import Any

import requests
from django.conf import settings

from apps.pre_event_signals.services.apify_payloads import (
    normalize_linkedin_post,
    normalize_linkedin_profile,
    normalize_twitter_post,
)
from apps.pre_event_signals.services.apify_validation import (
    LINKEDIN_POST_RAW_FIELDS,
    TWITTER_POST_RAW_FIELDS,
    validate_actor_output,
)

logger = logging.getLogger(__name__)

APIFY_BASE = "https://api.apify.com/v2"
TERMINAL_FAILURE_STATUSES = frozenset({"FAILED", "ABORTED", "TIMED-OUT"})

# Inputs below are built for these exact actors; an override must accept the same input.
# The apify/* LinkedIn and Twitter actors used before were removed from the Apify Store
# (checked Nov 2026), so every call to them failed with record-not-found.
DEFAULT_ACTORS = {
    "linkedin_posts": "apimaestro/linkedin-posts-search-scraper-no-cookies",
    "linkedin_profile": "harvestapi/linkedin-profile-scraper",
    "linkedin_profile_search": "harvestapi/linkedin-profile-search",
    "linkedin_profile_posts": "harvestapi/linkedin-profile-posts",
    "twitter_search": "apidojo/tweet-scraper",
    "twitter_profile": "apidojo/tweet-scraper",
    "linkedin_reactions": "harvestapi/linkedin-post-reactions",
    # No maintained LinkedIn event speaker actor exists. Empty = skipped; speakers are
    # found from the event website plus profile search instead.
    "linkedin_events": "",
}

HARVEST_PROFILE_MODE = "Profile details no email ($4 per 1k)"


class ApifyRunFailed(Exception):
    def __init__(self, run_id: str, status: str, detail: str | None = None):
        self.run_id = run_id
        self.status = status
        self.detail = detail
        message = f"Apify run {run_id} ended with {status}"
        if detail:
            message = f"{message}: {detail}"
        super().__init__(message)


def _actors() -> dict:
    overrides = getattr(settings, "APIFY_ACTOR_OVERRIDES", None) or {}
    merged = dict(DEFAULT_ACTORS)
    merged.update(overrides)
    return merged


def _run_timeout(default: int = 600) -> int:
    return int(getattr(settings, "APIFY_RUN_TIMEOUT", default))


def _poll_interval(default: int = 5) -> int:
    return int(getattr(settings, "APIFY_POLL_INTERVAL", default))


def _apify_token() -> str | None:
    token = (getattr(settings, "APIFY_API_TOKEN", "") or "").strip()
    return token or None


def _encode_actor_id(actor_id: str) -> str:
    return actor_id.replace("/", "~")


def _extract_compute_units(run_data: dict) -> float | None:
    stats = run_data.get("stats") or {}
    usage = run_data.get("usage") or {}
    for key in ("computeUnits", "ACTOR_COMPUTE_UNITS"):
        if key in stats:
            return float(stats[key])
        if key in usage:
            return float(usage[key])
    return None


def _extract_usage_total_usd(run_data: dict):
    value = run_data.get("usageTotalUsd")
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _run_meta(run_data: dict, actor_id: str) -> dict[str, Any]:
    return {
        "actor": actor_id,
        "run_id": run_data.get("id"),
        "status": run_data.get("status"),
        "compute_units": _extract_compute_units(run_data),
        "usage_total_usd": _extract_usage_total_usd(run_data),
        "items_returned": None,
    }


def start_actor_run(actor_id: str, input_data: dict) -> dict[str, Any]:
    """Start an Apify actor run and return {run_id, ...} or {error}."""
    token = _apify_token()
    if not token:
        logger.warning("APIFY_API_TOKEN not configured — skipping actor %s", actor_id)
        return {"error": "missing_api_token"}

    url = f"{APIFY_BASE}/acts/{_encode_actor_id(actor_id)}/runs"
    try:
        response = requests.post(
            url,
            params={"token": token},
            json=input_data,
            timeout=30,
        )
        if response.status_code >= 400:
            return {
                "error": f"http_{response.status_code}",
                "detail": response.text[:500],
            }
        run_data = response.json().get("data") or {}
        run_id = run_data.get("id")
        if not run_id:
            return {"error": "missing_run_id", "detail": response.text[:500]}
        return {"run_id": run_id, "run": run_data}
    except requests.RequestException as exc:
        logger.exception("Apify start run failed for %s: %s", actor_id, exc)
        return {"error": "request_failed", "detail": str(exc)}


def fetch_actor_run(run_id: str) -> dict[str, Any]:
    token = _apify_token()
    if not token:
        return {"error": "missing_api_token"}

    url = f"{APIFY_BASE}/actor-runs/{run_id}"
    try:
        response = requests.get(url, params={"token": token}, timeout=15)
        if response.status_code >= 400:
            return {
                "error": f"http_{response.status_code}",
                "detail": response.text[:500],
            }
        return {"run": response.json().get("data") or {}}
    except requests.RequestException as exc:
        logger.exception("Apify fetch run failed for %s: %s", run_id, exc)
        return {"error": "request_failed", "detail": str(exc)}


def fetch_dataset_items(dataset_id: str) -> list[dict]:
    token = _apify_token()
    if not token:
        return []

    url = f"{APIFY_BASE}/datasets/{dataset_id}/items"
    try:
        response = requests.get(url, params={"token": token}, timeout=60)
        if response.status_code >= 400:
            logger.warning(
                "Apify dataset fetch HTTP %s: %s",
                response.status_code,
                response.text[:300],
            )
            return []
        data = response.json()
        return data if isinstance(data, list) else []
    except requests.RequestException as exc:
        logger.exception("Apify dataset fetch failed: %s", exc)
        return []


def poll_actor_run(run_id: str) -> list[dict] | None:
    """
    Return dataset items when the run succeeded.

    Raises ApifyRunFailed on terminal failure. Returns None while still running.
    """
    fetched = fetch_actor_run(run_id)
    if fetched.get("error"):
        raise ApifyRunFailed(run_id, "FETCH_FAILED", fetched.get("detail"))

    run_data = fetched["run"]
    status = run_data.get("status")
    if status == "SUCCEEDED":
        dataset_id = run_data.get("defaultDatasetId")
        if not dataset_id:
            return []
        return fetch_dataset_items(dataset_id)
    if status in TERMINAL_FAILURE_STATUSES:
        raise ApifyRunFailed(run_id, status, run_data.get("statusMessage"))
    return None


def wait_for_actor_run(
    run_id: str,
    *,
    timeout: int | None = None,
    poll_interval: int | None = None,
) -> dict[str, Any]:
    deadline = time.time() + (timeout if timeout is not None else _run_timeout())
    interval = poll_interval if poll_interval is not None else _poll_interval()
    last_run: dict[str, Any] = {}

    while time.time() < deadline:
        fetched = fetch_actor_run(run_id)
        if fetched.get("error"):
            return {
                "items": [],
                "error": fetched["error"],
                "detail": fetched.get("detail"),
                "run_id": run_id,
                "run": last_run,
            }

        last_run = fetched["run"]
        status = last_run.get("status")
        if status == "SUCCEEDED":
            dataset_id = last_run.get("defaultDatasetId")
            items = fetch_dataset_items(dataset_id) if dataset_id else []
            return {
                "items": items,
                "error": None,
                "run_id": run_id,
                "run": last_run,
                "status": status,
                "compute_units": _extract_compute_units(last_run),
                "usage_total_usd": _extract_usage_total_usd(last_run),
            }
        if status in TERMINAL_FAILURE_STATUSES:
            return {
                "items": [],
                "error": "run_failed",
                "detail": last_run.get("statusMessage") or status,
                "run_id": run_id,
                "run": last_run,
                "status": status,
                "compute_units": _extract_compute_units(last_run),
                "usage_total_usd": _extract_usage_total_usd(last_run),
            }
        time.sleep(interval)

    return {
        "items": [],
        "error": "timeout",
        "detail": f"Run {run_id} did not finish within {timeout or _run_timeout()}s",
        "run_id": run_id,
        "run": last_run,
        "status": last_run.get("status"),
        "compute_units": _extract_compute_units(last_run) if last_run else None,
        "usage_total_usd": _extract_usage_total_usd(last_run) if last_run else None,
    }


def run_actor(
    actor_id: str,
    input_data: dict,
    timeout: int | None = None,
) -> dict[str, Any]:
    """Start actor run, poll until complete, return items + cost metadata."""
    started = start_actor_run(actor_id, input_data)
    if started.get("error"):
        return {
            "items": [],
            "error": started["error"],
            "detail": started.get("detail"),
            "actor": actor_id,
        }

    run_id = started["run_id"]
    result = wait_for_actor_run(run_id, timeout=timeout)
    run_data = result.get("run") or {}
    meta = _run_meta(run_data, actor_id)
    meta["items_returned"] = len(result.get("items") or [])
    if result.get("compute_units") is not None:
        meta["compute_units"] = result["compute_units"]

    try:
        from apps.billing.services.credits.providers import record_apify_compute_units

        record_apify_compute_units(
            run_id=run_id,
            compute_units=result.get("compute_units"),
            actor=actor_id,
            usage_total_usd=result.get("usage_total_usd"),
        )
    except Exception:
        logger.exception("Failed to record Apify credits for run %s", run_id)

    return {
        "items": result.get("items") or [],
        "error": result.get("error"),
        "detail": result.get("detail"),
        "run_id": run_id,
        "status": result.get("status") or run_data.get("status"),
        "compute_units": result.get("compute_units"),
        "usage_total_usd": result.get("usage_total_usd"),
        "actor": actor_id,
        "apify_run": meta,
    }


def _twitter_result_code(result: dict) -> str | None:
    error = result.get("error")
    if error in ("request_failed", "run_failed", "timeout", "missing_api_token"):
        return "twitter_unavailable"
    if error and str(error).startswith("http_"):
        code = str(error)
        if code in ("http_403", "http_429", "http_502", "http_503"):
            return "twitter_unavailable"
    raw_count = result.get("raw_count", 0)
    if not error and raw_count == 0:
        return "twitter_no_results"
    return None


def scrape_linkedin_hashtag(hashtag: str) -> dict:
    """Returns {items, raw_count, error, validation, apify_run}."""
    tag = (hashtag or "").strip().lstrip("#")
    if not tag:
        return {"items": [], "raw_count": 0, "error": "empty_hashtag", "keyword": ""}

    keyword = f"#{tag}"
    actor_id = _actors()["linkedin_posts"]
    result = run_actor(
        actor_id,
        {
            "keyword": keyword,
            "sort_type": "date_posted",
            "total_posts": 100,
        },
        timeout=max(_run_timeout(), 300),
    )
    raw_items = result.get("items") or []
    validation = validate_actor_output(
        raw_items,
        LINKEDIN_POST_RAW_FIELDS,
        actor_id,
    )
    if raw_items and not validation["valid"]:
        logger.warning(
            "LinkedIn actor %s low field coverage: %s",
            actor_id,
            validation["low_coverage_fields"],
        )

    normalized = []
    for item in raw_items:
        flat = normalize_linkedin_post(item)
        if flat:
            normalized.append(flat)

    return {
        "items": normalized,
        "raw_count": len(raw_items),
        "normalized_count": len(normalized),
        "error": result.get("error"),
        "detail": result.get("detail"),
        "keyword": keyword,
        "actor": actor_id,
        "validation": validation,
        "run_id": result.get("run_id"),
        "compute_units": result.get("compute_units"),
        "apify_run": result.get("apify_run"),
    }


def scrape_twitter_hashtag(term: str) -> dict:
    """Returns {items, raw_count, error, result_code, apify_run}."""
    query = (term or "").strip()
    if not query:
        return {"items": [], "raw_count": 0, "error": "empty_term", "keyword": ""}

    if not query.startswith("#") and " " not in query:
        search = f"#{query.lstrip('#')}"
    else:
        search = query

    actor_id = _actors()["twitter_search"]
    result = run_actor(
        actor_id,
        {
            "searchTerms": [search],
            "maxItems": 100,
            "sort": "Latest",
        },
        timeout=max(_run_timeout(), 180),
    )
    raw_items = result.get("items") or []
    validation = validate_actor_output(
        raw_items,
        TWITTER_POST_RAW_FIELDS,
        actor_id,
    )

    normalized = []
    for item in raw_items:
        flat = normalize_twitter_post(item)
        if flat:
            normalized.append(flat)

    payload = {
        "items": normalized,
        "raw_count": len(raw_items),
        "normalized_count": len(normalized),
        "error": result.get("error"),
        "detail": result.get("detail"),
        "keyword": search,
        "actor": actor_id,
        "validation": validation,
        "run_id": result.get("run_id"),
        "compute_units": result.get("compute_units"),
        "apify_run": result.get("apify_run"),
    }
    payload["result_code"] = _twitter_result_code(payload)
    return payload


def scrape_linkedin_post_engagers(post_url: str) -> dict[str, Any]:
    """Get people who liked/commented on a specific post."""
    result = run_actor(
        _actors()["linkedin_reactions"],
        {
            "posts": [post_url],
            "maxItems": 500,
            # "short" already returns name, headline, profile URL and photo.
            "profileScraperMode": "short",
        },
        timeout=180,
    )
    return result


def scrape_linkedin_profile_posts(profile_url: str, limit: int = 20) -> list[dict]:
    """Recent posts by one profile, flattened like hashtag posts for process_raw_signal."""
    result = run_actor(
        _actors()["linkedin_profile_posts"],
        {"targetUrls": [profile_url], "maxPosts": limit},
        timeout=180,
    )
    items = result.get("items") or []
    return [n for item in items if item.get("type") in (None, "post") and (n := normalize_linkedin_post(item))]


def scrape_linkedin_profile(profile_url: str) -> list[dict]:
    result = run_actor(
        _actors()["linkedin_profile"],
        {"queries": [profile_url], "profileScraperMode": HARVEST_PROFILE_MODE},
    )
    items = result.get("items") or []
    return [n for item in items if (n := normalize_linkedin_profile(item))]


def scrape_twitter_user_posts(handle: str, limit: int = 50) -> list[dict]:
    username = handle.lstrip("@").strip()
    result = run_actor(
        _actors()["twitter_profile"],
        {
            "twitterHandles": [username],
            "maxItems": limit,
            "sort": "Latest",
        },
        timeout=180,
    )
    items = result.get("items") or []
    return [n for item in items if (n := normalize_twitter_post(item))]


def scrape_linkedin_event_speakers(linkedin_event_url: str, limit: int = 100) -> list[dict]:
    actor_id = _actors().get("linkedin_events")
    if not actor_id:
        logger.info("No LinkedIn events actor configured — skipping %s", linkedin_event_url)
        return []
    result = run_actor(
        actor_id,
        {
            "eventUrl": linkedin_event_url,
            "scrapeAttendees": False,
            "scrapeSpeakers": True,
            "resultsLimit": limit,
        },
        timeout=180,
    )
    return result.get("items") or []


def search_linkedin_profiles(query: str, limit: int = 3) -> list[dict]:
    result = run_actor(
        _actors()["linkedin_profile_search"],
        # "Short" returns name, headline and profile URL, which is all discovery needs.
        {"searchQuery": query, "maxItems": limit, "profileScraperMode": "Short"},
        timeout=120,
    )
    items = result.get("items") or []
    return [n for item in items if (n := normalize_linkedin_profile(item))]
