"""Normalize Apify payloads for signal processing."""

from __future__ import annotations

from datetime import datetime, timezone as dt_timezone
from typing import Any
from urllib.parse import urlparse

from apps.pre_event_signals.services.post_text import normalize_post_text

_LINKEDIN_ORG_PROFILE_PREFIXES = frozenset({"company", "school", "showcase"})


def linkedin_profile_path_prefix(url: str) -> str:
    path = urlparse((url or "").strip()).path.lower().strip("/")
    if not path:
        return ""
    return path.split("/")[0]


def is_linkedin_company_profile_url(url: str) -> bool:
    return linkedin_profile_path_prefix(url) in _LINKEDIN_ORG_PROFILE_PREFIXES


def is_linkedin_person_profile_url(url: str) -> bool:
    return linkedin_profile_path_prefix(url) in ("in", "pub")


def should_skip_linkedin_company_author(
    profile_url: str = "",
    author: dict | None = None,
) -> bool:
    """Return True when the author is a LinkedIn company/org page, not a person."""
    if profile_url and is_linkedin_company_profile_url(profile_url):
        return True
    if not author:
        return False
    for key in ("type", "authorType", "profileType"):
        value = (author.get(key) or "").strip().lower()
        if value in ("company", "organization", "school", "org"):
            return True
    return bool(author.get("isCompany") or author.get("is_company"))


def linkedin_profile_url_from_handle(handle: str) -> str:
    value = (handle or "").strip()
    if not value:
        return ""
    if value.startswith("http://") or value.startswith("https://"):
        return value
    if value.startswith("linkedin.com") or value.startswith("www.linkedin.com"):
        return f"https://{value.lstrip('/')}"
    clean = value.lstrip("@").strip("/")
    if clean.startswith("in/"):
        return f"https://www.linkedin.com/{clean}"
    return f"https://www.linkedin.com/in/{clean}"


def handle_from_linkedin_profile_url(profile_url: str) -> str:
    url = (profile_url or "").strip()
    if not url:
        return ""
    path = urlparse(url).path.strip("/")
    if path.startswith("in/"):
        return path.split("/", 1)[1].split("/")[0]
    parts = path.split("/")
    return parts[-1] if parts else ""


def _posted_at_value(value: Any) -> Any:
    """
    apimaestro sends posted_at as {"display_text", "date", "timestamp"}. Return an
    ISO string the signal processor can parse instead of the dict's repr.
    """
    if not isinstance(value, dict):
        return value
    ts = value.get("timestamp")
    if isinstance(ts, (int, float)) and ts > 0:
        seconds = ts / 1000 if ts > 1e11 else ts
        return datetime.fromtimestamp(seconds, tz=dt_timezone.utc).isoformat()
    return value.get("date") or None


def _picture_url(value: Any) -> str:
    """Avatar fields arrive as a URL string or as {"url": …}."""
    if isinstance(value, dict):
        return value.get("url") or ""
    return value if isinstance(value, str) else ""


def _int_or_zero(value: Any) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def normalize_linkedin_post(raw: dict[str, Any]) -> dict[str, Any] | None:
    """
    Flatten LinkedIn post-search actor items for process_raw_signal().
    Supports apimaestro, benjarapi, and legacy flat payloads.
    """
    if not raw or raw.get("type") == "summary":
        return None

    author = raw.get("author") or raw.get("authorDetails") or raw.get("author_info") or {}
    if not isinstance(author, dict):
        author = {}

    profile_url = (
        raw.get("profileUrl")
        or raw.get("authorProfileUrl")
        or raw.get("author_profile_url")
        or author.get("profile_url")
        or author.get("profileUrl")
        or author.get("linkedinUrl")
        or author.get("url")
        or ""
    )
    # harvestapi appends ?miniProfileUrn=… to author URLs; keep the canonical profile URL.
    profile_url = profile_url.split("?", 1)[0] if isinstance(profile_url, str) else ""
    handle = (
        raw.get("publicIdentifier")
        or raw.get("handle")
        or raw.get("username")
        or author.get("publicIdentifier")
        or author.get("public_identifier")
        or author.get("username")
        or handle_from_linkedin_profile_url(profile_url)
    )
    if not handle and not profile_url:
        return None

    name = (
        raw.get("fullName")
        or raw.get("name")
        or raw.get("authorName")
        or author.get("name")
        or author.get("fullName")
        or ""
    )
    headline = (
        raw.get("headline")
        or raw.get("authorHeadline")
        or author.get("headline")
        or author.get("title")
        or author.get("info")
        or author.get("position")
        or ""
    )
    post_url = (
        raw.get("postUrl")
        or raw.get("url")
        or raw.get("post_url")
        or raw.get("linkedinUrl")
        or ""
    )
    content = raw.get("content")
    text = normalize_post_text(
        raw.get("text")
        or (content if isinstance(content, str) else None)
        or raw.get("commentary")
        or raw.get("post_text")
        or raw.get("postText")
    )
    posted_at = _posted_at_value(
        raw.get("postedAt")
        or raw.get("createdAt")
        or raw.get("posted_at")
        or raw.get("publishedAt")
        or raw.get("date")
    )
    stats = raw.get("stats") if isinstance(raw.get("stats"), dict) else {}
    # harvestapi: engagement.likes / comments / shares.
    engagement = raw.get("engagement") if isinstance(raw.get("engagement"), dict) else {}
    # apimaestro: stats.total_reactions / comments / shares. Count all three as engagement.
    stats_engagement = (
        _int_or_zero(stats.get("total_reactions"))
        + _int_or_zero(stats.get("comments"))
        + _int_or_zero(stats.get("shares"))
        + _int_or_zero(engagement.get("likes"))
        + _int_or_zero(engagement.get("comments"))
        + _int_or_zero(engagement.get("shares"))
    )
    likes = (
        stats_engagement
        or raw.get("likesCount")
        or raw.get("likeCount")
        or raw.get("numLikes")
        or raw.get("reactionsCount")
        or (raw.get("reactions") if isinstance(raw.get("reactions"), (int, float)) else None)
        or raw.get("likes")
        or 0
    )
    avatar = (
        raw.get("avatarUrl")
        or author.get("avatarUrl")
        or author.get("image_url")
        or author.get("pictureUrl")
        or _picture_url(author.get("avatar"))
        or author.get("profile_picture")
        or author.get("profilePicture")
        or ""
    )

    return {
        "handle": handle or handle_from_linkedin_profile_url(profile_url),
        "username": handle,
        "publicIdentifier": handle,
        "fullName": name,
        "name": name,
        "headline": headline,
        "profileUrl": profile_url,
        "avatarUrl": avatar,
        "postUrl": post_url,
        "url": post_url,
        "text": text,
        "content": text,
        "postedAt": posted_at,
        "createdAt": posted_at,
        "likesCount": likes,
        "likeCount": likes,
    }


def normalize_twitter_post(raw: dict[str, Any]) -> dict[str, Any] | None:
    """Flatten Twitter/X scraper items for process_raw_signal()."""
    if not raw or raw.get("type") not in (None, "tweet"):
        return None

    author = raw.get("author") if isinstance(raw.get("author"), dict) else {}
    handle = (
        raw.get("userName")
        or raw.get("username")
        or raw.get("handle")
        or raw.get("authorUsername")
        or author.get("userName")
        or author.get("username")
    )
    if not handle:
        return None

    name = raw.get("name") or raw.get("fullName") or author.get("name") or ""
    return {
        "handle": str(handle).lstrip("@"),
        "username": str(handle).lstrip("@"),
        "authorUsername": str(handle).lstrip("@"),
        "fullName": name,
        "name": name,
        "headline": author.get("description") or "",
        "profileUrl": (
            raw.get("profileUrl")
            or author.get("url")
            or author.get("twitterUrl")
            or (raw.get("twitterUrl") if not author else "")
            or f"https://x.com/{str(handle).lstrip('@')}"
        ),
        "text": raw.get("text") or raw.get("fullText") or raw.get("content") or "",
        "content": raw.get("text") or raw.get("fullText") or "",
        "tweetUrl": raw.get("url") or raw.get("tweetUrl") or "",
        "url": raw.get("url") or raw.get("tweetUrl") or "",
        "createdAt": raw.get("createdAt") or raw.get("created_at"),
        "likesCount": (
            _int_or_zero(raw.get("likeCount") or raw.get("likes"))
            + _int_or_zero(raw.get("retweetCount"))
            + _int_or_zero(raw.get("replyCount"))
            + _int_or_zero(raw.get("quoteCount"))
        ),
        "avatarUrl": raw.get("profilePicture") or raw.get("avatarUrl") or author.get("profilePicture") or "",
    }


def normalize_linkedin_reaction(
    raw: dict[str, Any],
    *,
    source_post_url: str = "",
) -> dict[str, Any] | None:
    """
    Flatten linkedin-post-reactions actor items for process_raw_signal.

    Actors typically nest profile data under `reactor` with profile_url, name,
    and headline. Summary rows are skipped.
    """
    if raw.get("type") == "summary":
        return None

    metadata = raw.get("_metadata") or {}
    post_url = (
        source_post_url
        or metadata.get("post_url")
        or raw.get("postUrl")
        or raw.get("url")
        or ""
    )

    reactor = raw.get("reactor")
    if not (isinstance(reactor, dict) and reactor) and isinstance(raw.get("actor"), dict):
        # harvestapi/linkedin-post-reactions: actor {id, name, linkedinUrl, position, pictureUrl}
        actor = raw["actor"]
        reactor = {
            "linkedinUrl": actor.get("linkedinUrl") or "",
            "name": actor.get("name") or "",
            "headline": actor.get("position") or actor.get("headline") or "",
            "id": actor.get("id") or "",
            "profile_picture": actor.get("pictureUrl") or _picture_url(actor.get("picture")),
        }
    if isinstance(reactor, dict) and reactor:
        profile_url = (
            reactor.get("profile_url")
            or reactor.get("linkedinUrl")
            or reactor.get("profileUrl")
            or ""
        )
        name = reactor.get("name") or reactor.get("fullName") or ""
        headline = reactor.get("headline") or ""
        urn = reactor.get("urn") or reactor.get("id") or ""
        handle = handle_from_linkedin_profile_url(profile_url) or urn or name
        if should_skip_linkedin_company_author(profile_url, reactor):
            return None
        pictures = reactor.get("profile_pictures") or {}
        avatar = (
            reactor.get("profile_picture")
            or pictures.get("small")
            or pictures.get("medium")
            or ""
        )
        return {
            "handle": handle,
            "username": handle,
            "publicIdentifier": handle,
            "fullName": name,
            "name": name,
            "headline": headline,
            "profileUrl": profile_url,
            "avatarUrl": avatar,
            "postUrl": post_url,
            "_source_post_url": post_url,
            "reactionType": raw.get("reaction_type") or raw.get("reactionType") or "LIKE",
        }

    normalized = dict(raw)
    if post_url:
        normalized.setdefault("postUrl", post_url)
        normalized["_source_post_url"] = post_url
    flat_author = raw.get("author") if isinstance(raw.get("author"), dict) else {}
    flat_profile_url = (
        normalized.get("profileUrl")
        or normalized.get("profile_url")
        or flat_author.get("profileUrl")
        or flat_author.get("profile_url")
        or ""
    )
    if should_skip_linkedin_company_author(flat_profile_url, flat_author):
        return None
    return normalized


def reaction_signal_type(reaction_type: str, *, speaker_context: bool) -> str:
    rt = (reaction_type or "LIKE").upper()
    if speaker_context:
        return "speaker_engagement"
    if rt in ("COMMENT", "REPLY"):
        return "comment"
    if rt in ("REPOST", "SHARE"):
        return "repost"
    return "like"


def normalize_linkedin_profile(raw: dict[str, Any]) -> dict[str, Any] | None:
    """
    Flatten harvestapi profile scraper / profile search items into the fields
    speaker discovery and engager enrichment read (fullName, linkedinUrl, headline).
    """
    if not raw:
        return None
    profile_url = (raw.get("linkedinUrl") or raw.get("profileUrl") or raw.get("url") or "").split("?", 1)[0]
    name = (
        raw.get("fullName")
        or raw.get("name")
        or " ".join(p for p in (raw.get("firstName"), raw.get("lastName")) if p)
    ).strip()
    if not name and not profile_url:
        return None
    positions = raw.get("currentPosition") or raw.get("experience") or []
    first_position = positions[0] if isinstance(positions, list) and positions and isinstance(positions[0], dict) else {}
    location = raw.get("location") if isinstance(raw.get("location"), dict) else {}
    return {
        **raw,
        "fullName": name,
        "name": name,
        "linkedinUrl": profile_url,
        "profileUrl": profile_url,
        "publicIdentifier": raw.get("publicIdentifier") or handle_from_linkedin_profile_url(profile_url),
        "headline": raw.get("headline") or "",
        "company": raw.get("company") or first_position.get("companyName") or "",
        "avatarUrl": _picture_url(raw.get("photo")) or _picture_url(raw.get("profilePicture")) or "",
        "location": location.get("linkedinText") or "",
    }
