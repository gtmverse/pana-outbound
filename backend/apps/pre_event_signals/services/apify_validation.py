"""Validate raw Apify actor output before normalization."""

from __future__ import annotations

from typing import Any


def _has_author_signal(raw: dict[str, Any]) -> bool:
    author = raw.get("author") or raw.get("authorDetails") or raw.get("author_info")
    if isinstance(author, dict) and (
        author.get("name")
        or author.get("profile_url")
        or author.get("profileUrl")
        or author.get("publicIdentifier")
        or author.get("userName")
        or author.get("linkedinUrl")
    ):
        return True
    return bool(
        raw.get("profileUrl")
        or raw.get("authorProfileUrl")
        or raw.get("authorName")
        or raw.get("publicIdentifier")
        or raw.get("handle")
        or raw.get("userName")
    )


def validate_actor_output(
    raw_items: list[dict],
    required_fields: list[str],
    actor_id: str,
    *,
    min_coverage: float = 0.5,
) -> dict[str, Any]:
    """Check field coverage on raw actor rows before normalization."""
    if not raw_items:
        return {
            "valid": False,
            "reason": "empty_results",
            "coverage": {},
            "low_coverage_fields": {},
            "actor_id": actor_id,
            "sample_size": 0,
        }

    coverage: dict[str, float] = {}
    for field in required_fields:
        if field == "author":
            filled = sum(1 for row in raw_items if _has_author_signal(row))
        else:
            filled = sum(1 for row in raw_items if row.get(field))
        coverage[field] = round(filled / len(raw_items), 2)

    low_coverage = {
        field: pct for field, pct in coverage.items() if pct < min_coverage
    }
    return {
        "valid": not low_coverage,
        "coverage": coverage,
        "low_coverage_fields": low_coverage,
        "actor_id": actor_id,
        "sample_size": len(raw_items),
    }


LINKEDIN_POST_RAW_FIELDS = ["text", "author"]
# apidojo/tweet-scraper nests userName under author, so check for any author signal.
TWITTER_POST_RAW_FIELDS = ["text", "author"]
