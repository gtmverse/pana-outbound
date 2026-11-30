"""Public business card media — stream S3 images without exposing presigned URLs."""

from __future__ import annotations

import logging
import mimetypes
import os
from django.http import Http404, StreamingHttpResponse
from django.urls import reverse

from apps.users.models import BusinessCardTemplate
from apps.users.services.public_card_resolve import resolve_public_business_card

logger = logging.getLogger(__name__)

PUBLIC_MEDIA_ASSETS = frozenset(
    {
        "banner",
        "company_logo",
        "company_badge",
        "avatar",
        "card_avatar",
        "image",
        "profile_avatar",
    }
)


def _bucket_name() -> str:
    return os.getenv("AWS_S3_BUCKET_NAME", "mathiverse")


def is_our_s3_url(url: str | None) -> bool:
    if not url or not isinstance(url, str):
        return False
    cleaned = url.split("?")[0].strip()
    if ".amazonaws.com/" not in cleaned:
        return False
    bucket = _bucket_name()
    return (
        f"https://{bucket}.s3." in cleaned
        or f"http://{bucket}.s3." in cleaned
        or cleaned.startswith(f"https://s3.") and f"/{bucket}/" in cleaned
    )


def parse_s3_url(url: str) -> tuple[str, str]:
    """Return (bucket, key) from a virtual-hosted-style S3 HTTPS URL."""
    cleaned = url.split("?")[0].strip()
    if ".amazonaws.com/" not in cleaned:
        raise ValueError("Not an S3 URL")
    host_and_path = cleaned.split("://", 1)[-1]
    host, _, key = host_and_path.partition("/")
    if ".s3." not in host:
        raise ValueError("Unsupported S3 URL format")
    bucket = host.split(".s3.")[0]
    if not key:
        raise ValueError("Missing S3 object key")
    return bucket, key


def is_key_allowed_for_workspace(key: str, workspace_id, *, user_id=None) -> bool:
    ws = str(workspace_id)
    allowed_prefixes = (
        f"mathiverse/{ws}/",
        f"business-cards/",  # legacy card renders
    )
    if any(key.startswith(prefix) for prefix in allowed_prefixes):
        return True
    # Profile photos are uploaded under the member's active workspace at upload time,
    # which may differ from the card's workspace.
    if user_id:
        uid = str(user_id)
        marker = f"/attachments/profile-picture/{uid}/"
        if key.startswith("mathiverse/") and marker in key:
            return True
    return False


def _template_for_card(card):
    tpl = getattr(card, "template", None)
    if tpl is not None:
        return tpl
    if not card.template_id:
        return None
    return BusinessCardTemplate.objects.filter(pk=card.template_id).only(
        "banner_image_url",
        "sample_company_logo_url",
        "sample_badge_logo_url",
        "sample_avatar_image_url",
    ).first()


def resolve_card_media_source_url(card, asset: str) -> str | None:
    from apps.users.api.business_card import (
        resolve_business_card_avatar_url,
        user_profile_avatar_url_for_business_card,
    )

    tpl = _template_for_card(card)

    if asset == "banner":
        colors = card.colors if isinstance(getattr(card, "colors", None), dict) else {}
        raw = str(colors.get("_banner_url") or "").strip()
        if not raw and tpl is not None:
            raw = str(getattr(tpl, "banner_image_url", None) or "").strip()
        return raw or None

    if asset == "company_logo":
        logo = (getattr(card, "company_logo", None) or "").strip()
        if not logo and tpl is not None:
            sample = getattr(tpl, "sample_company_logo_url", None)
            if sample and str(sample).strip():
                logo = str(sample).strip()
        if not logo and card.workspace and card.workspace.logo:
            logo = (getattr(card.workspace.logo, "preview_url", None) or "").strip()
        return logo or None

    if asset == "company_badge":
        if tpl is None:
            return None
        sample = getattr(tpl, "sample_badge_logo_url", None)
        return str(sample).strip() if sample and str(sample).strip() else None

    if asset == "avatar":
        return resolve_business_card_avatar_url(card, tpl)

    if asset == "card_avatar":
        raw = getattr(card, "card_avatar_url", None)
        return str(raw).strip() if raw and str(raw).strip() else None

    if asset == "image":
        raw = getattr(card, "image_url", None)
        return str(raw).strip() if raw and str(raw).strip() else None

    if asset == "profile_avatar":
        return user_profile_avatar_url_for_business_card(card)

    return None


def build_public_media_url(request, identifier: str, asset: str) -> str:
    from apps.qr.utils import get_api_public_base_url

    path = reverse(
        "public-business-card-media",
        kwargs={"identifier": identifier, "asset": asset},
    )
    return f"{get_api_public_base_url()}{path}"


def public_image_field_url(request, identifier: str, asset: str, raw_url: str | None) -> str | None:
    """Return a safe URL for a public API field — proxy for our S3, passthrough for external."""
    if not raw_url or not str(raw_url).strip():
        return None
    cleaned = str(raw_url).strip().split("?")[0]
    if not is_our_s3_url(cleaned):
        return cleaned
    if not request:
        return None
    return build_public_media_url(request, identifier, asset)


def stream_public_card_media(request, identifier: str, asset: str) -> StreamingHttpResponse:
    if asset not in PUBLIC_MEDIA_ASSETS:
        raise Http404

    card = resolve_public_business_card(identifier)
    from apps.workspaces.services.tenant_public import assert_public_resource_tenant

    assert_public_resource_tenant(request, card.workspace)

    source_url = resolve_card_media_source_url(card, asset)
    if not source_url:
        raise Http404

    cleaned = source_url.split("?")[0].strip()
    if not is_our_s3_url(cleaned):
        raise Http404

    bucket, key = parse_s3_url(cleaned)
    if bucket != _bucket_name():
        raise Http404
    if not is_key_allowed_for_workspace(
        key, card.workspace_id, user_id=getattr(card, "user_id", None)
    ):
        raise Http404

    from apps.users.services.business_card_image_service import business_card_image_service

    s3_client = business_card_image_service._get_s3_client()
    try:
        obj = s3_client.get_object(Bucket=bucket, Key=key)
    except Exception as exc:
        logger.warning("Public card media S3 get failed for %s: %s", key, exc)
        raise Http404 from exc

    content_type = obj.get("ContentType") or mimetypes.guess_type(key)[0] or "application/octet-stream"
    body = obj["Body"]

    response = StreamingHttpResponse(
        streaming_content=body.iter_chunks(chunk_size=8192),
        content_type=content_type,
    )
    response["Cache-Control"] = "public, max-age=3600"
    content_length = obj.get("ContentLength")
    if content_length is not None:
        response["Content-Length"] = str(content_length)
    return response
