"""Mirror external profile photos (e.g. Apollo / LinkedIn CDN) into workspace S3."""

from __future__ import annotations

import logging
import os
import uuid
from io import BytesIO
from urllib.parse import urlparse

import boto3
import requests
from botocore.config import Config
from django.conf import settings

logger = logging.getLogger(__name__)

_MAX_IMAGE_BYTES = 2 * 1024 * 1024
_ALLOWED_CONTENT_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
_HOTLINK_HOST_SUFFIXES = (
    "licdn.com",
    "linkedin.com",
    "media.licdn.com",
)
# LinkedIn CDN rejects non-browser User-Agents and missing Referer.
_DOWNLOAD_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.linkedin.com/",
}


def _s3_client():
    return boto3.client(
        "s3",
        region_name=os.getenv("AWS_REGION", "us-east-1"),
        config=Config(signature_version="s3v4"),
    )


def _public_s3_url(bucket: str, key: str) -> str:
    region = os.getenv("AWS_REGION", "us-east-1")
    return f"https://{bucket}.s3.{region}.amazonaws.com/{key}"


def is_hotlink_blocked_profile_url(url: str | None) -> bool:
    """True for LinkedIn CDN URLs that browsers cannot use as <img src>."""
    raw = (url or "").strip()
    if not raw:
        return False
    try:
        host = (urlparse(raw).hostname or "").lower()
    except Exception:
        return False
    return any(
        host == suffix or host.endswith(f".{suffix}")
        for suffix in _HOTLINK_HOST_SUFFIXES
    )


def is_durable_profile_image_url(url: str | None) -> bool:
    """True when the stored URL can be shown in the app (not a blocked CDN)."""
    raw = (url or "").strip()
    if not raw or not raw.startswith(("http://", "https://")):
        return False
    return not is_hotlink_blocked_profile_url(raw)


def _looks_like_image(content: bytes) -> bool:
    if not content or len(content) < 8:
        return False
    if content[:3] == b"\xff\xd8\xff":
        return True
    if content[:8] == b"\x89PNG\r\n\x1a\n":
        return True
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return True
    if content[:3] == b"GIF":
        return True
    return False


def mirror_profile_image_to_s3(
    *,
    workspace_id,
    lead_id,
    source_url: str,
) -> str | None:
    """
    Download an external profile image and store it under the workspace lead path.
    Returns the permanent S3 URL, or None on failure.
    """
    url = (source_url or "").strip()
    if not url or not url.startswith(("http://", "https://")):
        return None

    bucket = os.getenv("AWS_S3_BUCKET_NAME") or getattr(
        settings, "AWS_S3_BUCKET_NAME", None
    )
    if not bucket:
        logger.warning("AWS_S3_BUCKET_NAME not configured; skipping profile image mirror")
        return None

    try:
        response = requests.get(
            url,
            timeout=15,
            headers=_DOWNLOAD_HEADERS,
        )
        response.raise_for_status()
    except requests.RequestException as exc:
        logger.warning("Failed to download profile image from %s: %s", url[:80], exc)
        return None

    content = response.content
    if not _looks_like_image(content):
        logger.warning(
            "Profile image download was not an image for lead %s (%s)",
            lead_id,
            url[:80],
        )
        return None
    if not content or len(content) > _MAX_IMAGE_BYTES:
        logger.warning(
            "Profile image empty or too large (%s bytes) for lead %s",
            len(content or b""),
            lead_id,
        )
        return None

    content_type = (response.headers.get("Content-Type") or "image/jpeg").split(";")[0].strip().lower()
    ext = _ALLOWED_CONTENT_TYPES.get(content_type, ".jpg")

    key = (
        f"mathiverse/{workspace_id}/leads/profile-images/"
        f"{lead_id}/{uuid.uuid4()}{ext}"
    )

    try:
        _s3_client().put_object(
            Bucket=bucket,
            Key=key,
            Body=BytesIO(content),
            ContentType=content_type if content_type in _ALLOWED_CONTENT_TYPES else "image/jpeg",
        )
        return _public_s3_url(bucket, key)
    except Exception as exc:
        logger.exception("Failed to upload profile image for lead %s: %s", lead_id, exc)
        return None
