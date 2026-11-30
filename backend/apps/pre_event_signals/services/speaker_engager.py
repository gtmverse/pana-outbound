"""Speaker post discovery and post engager scraping."""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from typing import Any

from django.utils import dateparse

from apps.pre_event_signals.models import SocialSignal
from apps.pre_event_signals.services.apify_payloads import (
    linkedin_profile_url_from_handle,
    normalize_linkedin_reaction,
    reaction_signal_type,
)
from apps.pre_event_signals.services.apify_service import (
    scrape_linkedin_post_engagers,
    scrape_linkedin_profile,
    scrape_linkedin_profile_posts,
    scrape_twitter_user_posts,
)
from apps.pre_event_signals.services.signal_intelligence import (
    author_kind_from_profile_url,
    company_post_eligible_for_engager_scrape,
    detect_roles,
)
from apps.pre_event_signals.services.signal_processor import process_raw_signal

logger = logging.getLogger(__name__)

SPEAKER_ENGAGEMENT_THRESHOLD = 20
HASHTAG_ENGAGEMENT_THRESHOLD = 50
SPEAKER_POSTS_LIMIT = 20
TWITTER_POSTS_LIMIT = 50
MAX_PROFILE_ENRICHMENTS_PER_POST = 10


def filter_relevant_posts(
    posts: list[dict],
    hashtags: list[str],
    event,
) -> list[dict]:
    """Keep posts mentioning event hashtags or posted within 60 days of the event."""
    event_date = event.start_date
    cutoff: date | None = None
    if event_date:
        cutoff = event_date - timedelta(days=60)

    hashtag_set = {h.lower().lstrip("#") for h in (hashtags or []) if h}

    relevant: list[dict] = []
    for post in posts:
        text = (
            post.get("text")
            or post.get("content")
            or post.get("commentary")
            or ""
        ).lower()

        if hashtag_set and any(f"#{tag}" in text or tag in text for tag in hashtag_set):
            relevant.append(post)
            continue

        if cutoff is not None:
            posted_at = post.get("postedAt") or post.get("createdAt") or post.get("date")
            post_date = _parse_post_date(posted_at)
            if post_date and post_date >= cutoff:
                relevant.append(post)

    return relevant


def _parse_post_date(value) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    dt = dateparse.parse_datetime(str(value))
    if dt:
        return dt.date()
    return dateparse.parse_date(str(value))


def _engagement_count(post: dict) -> int:
    return int(
        post.get("likesCount")
        or post.get("likeCount")
        or post.get("numLikes")
        or post.get("reactionsCount")
        or 0
    )


def _post_url(post: dict) -> str:
    return post.get("postUrl") or post.get("url") or post.get("shareUrl") or ""


def _maybe_enrich_engager_profile(flat: dict[str, Any]) -> dict[str, Any]:
    """Fill missing profile URL via profile scraper when reactions return minimal data."""
    if flat.get("profileUrl") or not flat.get("fullName"):
        return flat

    handle = flat.get("handle") or flat.get("publicIdentifier")
    if not handle:
        return flat

    profile_url = linkedin_profile_url_from_handle(handle)
    profiles = scrape_linkedin_profile(profile_url)
    if not profiles:
        return flat

    profile = profiles[0]
    flat["profileUrl"] = (
        profile.get("linkedinUrl") or profile.get("profileUrl") or profile_url
    )
    flat["headline"] = flat.get("headline") or profile.get("headline") or ""
    flat["fullName"] = (
        flat.get("fullName") or profile.get("fullName") or profile.get("name") or ""
    )
    return flat


def process_linkedin_post_engagers(
    post_url: str,
    event,
    workspace,
    *,
    speaker_context: bool = False,
    speaker_handle: str = "",
) -> tuple[int, dict | None]:
    if not post_url:
        return 0, None

    scrape_result = scrape_linkedin_post_engagers(post_url)
    engagers = scrape_result.get("items") or []
    processed = 0
    enrichments = 0

    for raw in engagers:
        flat = normalize_linkedin_reaction(raw, source_post_url=post_url)
        if not flat:
            continue

        if not flat.get("profileUrl") and enrichments < MAX_PROFILE_ENRICHMENTS_PER_POST:
            flat = _maybe_enrich_engager_profile(flat)
            if flat.get("profileUrl"):
                enrichments += 1

        if speaker_handle:
            flat["_speaker_handle"] = speaker_handle

        signal_type = reaction_signal_type(
            flat.get("reactionType", "LIKE"),
            speaker_context=speaker_context,
        )
        if process_raw_signal(flat, event, workspace, signal_type, "linkedin"):
            processed += 1

    return processed, scrape_result.get("apify_run")


def process_twitter_post_engagers(post: dict, event, workspace) -> int:
    processed = 0
    for retweeter in post.get("retweeters") or []:
        if process_raw_signal(retweeter, event, workspace, "repost", "twitter"):
            processed += 1
    for reply in post.get("replies") or []:
        if process_raw_signal(reply, event, workspace, "comment", "twitter"):
            processed += 1
    return processed


def _engager_scrape_limit(config) -> int:
    limit = getattr(config, "max_engager_scrapes_per_run", None)
    if limit is None or limit <= 0:
        return 20
    return limit


def run_speaker_post_engager_scrape(config) -> dict:
    """Discover speaker posts and scrape engagers on high-engagement posts."""
    event = config.event
    workspace = config.workspace
    max_engager_scrapes = _engager_scrape_limit(config)
    engager_scrapes = 0
    apify_runs: list[dict] = []
    total_compute_units = 0.0

    stats = {
        "speaker_posts": 0,
        "speaker_engagers": 0,
        "twitter_engagers": 0,
        "engager_scrapes_run": 0,
        "engager_scrapes_skipped": 0,
        "apify_compute_units": 0.0,
        "apify_runs": apify_runs,
    }

    for speaker in config.speaker_handles or []:
        if not isinstance(speaker, dict):
            continue
        platform = speaker.get("platform", "linkedin")
        handle = (speaker.get("handle") or "").strip()
        if not handle:
            continue

        if platform == "twitter":
            posts = scrape_twitter_user_posts(handle, limit=TWITTER_POSTS_LIMIT)
            relevant = filter_relevant_posts(posts, config.hashtags, event)
            for post in relevant:
                process_raw_signal(
                    post,
                    event,
                    workspace,
                    SocialSignal.SignalType.SPEAKER_POST,
                    "twitter",
                )
                stats["speaker_posts"] += 1
                stats["twitter_engagers"] += process_twitter_post_engagers(
                    post, event, workspace
                )
            continue

        if platform != "linkedin":
            continue

        profile_url = linkedin_profile_url_from_handle(handle)
        posts = scrape_linkedin_profile_posts(profile_url, limit=SPEAKER_POSTS_LIMIT)
        relevant_posts = filter_relevant_posts(posts, config.hashtags, event)

        for post in relevant_posts:
            process_raw_signal(
                post,
                event,
                workspace,
                SocialSignal.SignalType.SPEAKER_POST,
                "linkedin",
            )
            stats["speaker_posts"] += 1

            engagement = _engagement_count(post)
            post_url = _post_url(post)
            if engagement >= SPEAKER_ENGAGEMENT_THRESHOLD and post_url:
                if engager_scrapes >= max_engager_scrapes:
                    stats["engager_scrapes_skipped"] += 1
                    logger.warning(
                        "Hit engager scrape limit (%s) for config %s",
                        max_engager_scrapes,
                        config.id,
                    )
                    continue
                processed, apify_run = process_linkedin_post_engagers(
                    post_url,
                    event,
                    workspace,
                    speaker_context=True,
                    speaker_handle=handle,
                )
                stats["speaker_engagers"] += processed
                engager_scrapes += 1
                stats["engager_scrapes_run"] = engager_scrapes
                if apify_run:
                    apify_runs.append(apify_run)
                    if apify_run.get("compute_units"):
                        total_compute_units += float(apify_run["compute_units"])

    stats["apify_compute_units"] = round(total_compute_units, 4)
    return stats


def collect_high_engagement_hashtag_posts(
    raw_posts: list[dict],
    *,
    platform: str = "linkedin",
    threshold: int = HASHTAG_ENGAGEMENT_THRESHOLD,
) -> list[dict]:
    candidates = []
    for raw in raw_posts:
        engagement = _engagement_count(raw)
        post_url = _post_url(raw)
        if engagement < threshold or not post_url:
            continue

        profile_url = raw.get("profileUrl") or ""
        author_kind = author_kind_from_profile_url(profile_url)
        if author_kind == "company":
            text = raw.get("text") or raw.get("content") or ""
            roles = detect_roles(text, author_kind="company")
            if not company_post_eligible_for_engager_scrape(roles):
                continue

        candidates.append({"post_url": post_url, "platform": platform})
    return candidates


def _engager_posts_already_scraped(config, post_url: str) -> bool:
    payload = config.raw_payload or {}
    scraped = payload.get("engager_scraped_posts") or []
    return post_url in scraped


def _mark_engager_post_scraped(config, post_url: str) -> None:
    payload = dict(config.raw_payload or {})
    scraped = list(payload.get("engager_scraped_posts") or [])
    if post_url not in scraped:
        scraped.append(post_url)
    payload["engager_scraped_posts"] = scraped[-200:]
    config.raw_payload = payload
    config.save(update_fields=["raw_payload"])


def run_hashtag_post_engager_scrape(config, posts: list[dict]) -> dict:
    """Scrape engagers for high-engagement hashtag posts (async follow-up)."""
    event = config.event
    workspace = config.workspace
    max_engager_scrapes = _engager_scrape_limit(config)
    engager_scrapes = 0
    processed = 0
    apify_runs: list[dict] = []
    total_compute_units = 0.0
    skipped = 0

    for post in posts:
        if engager_scrapes >= max_engager_scrapes:
            skipped += 1
            continue
        post_url = post.get("post_url") or _post_url(post)
        platform = post.get("platform", "linkedin")
        if platform != "linkedin" or not post_url:
            continue
        if _engager_posts_already_scraped(config, post_url):
            continue
        count, apify_run = process_linkedin_post_engagers(
            post_url,
            event,
            workspace,
            speaker_context=False,
        )
        _mark_engager_post_scraped(config, post_url)
        processed += count
        engager_scrapes += 1
        if apify_run:
            apify_runs.append(apify_run)
            if apify_run.get("compute_units"):
                total_compute_units += float(apify_run["compute_units"])

    if skipped:
        logger.warning(
            "Skipped %s hashtag engager scrapes (limit %s) for config %s",
            skipped,
            max_engager_scrapes,
            config.id,
        )

    return {
        "engagers_processed": processed,
        "engager_scrapes_run": engager_scrapes,
        "engager_scrapes_skipped": skipped,
        "apify_compute_units": round(total_compute_units, 4),
        "apify_runs": apify_runs,
    }
