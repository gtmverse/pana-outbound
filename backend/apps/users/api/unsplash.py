"""Server-side Unsplash search so the access key stays off the client."""

import logging
import re

import requests
from django.conf import settings
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

logger = logging.getLogger(__name__)

UNSPLASH_API = "https://api.unsplash.com"
PHOTO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
UTM = "utm_source=pana&utm_medium=referral"


def _headers():
    key = (getattr(settings, "UNSPLASH_ACCESS_KEY", "") or "").strip()
    if not key:
        return None
    return {"Authorization": f"Client-ID {key}", "Accept-Version": "v1"}


def map_unsplash_photo(photo):
    urls = photo.get("urls") or {}
    user = photo.get("user") or {}
    links = user.get("links") or {}
    raw = urls.get("raw") or urls.get("full") or urls.get("regular") or ""
    image = raw
    if raw and "images.unsplash.com" in raw:
        sep = "&" if "?" in raw else "?"
        image = f"{raw}{sep}w=1920&h=1080&fit=crop&q=80"
    thumb = urls.get("small") or urls.get("thumb") or image
    name = (user.get("name") or "Unsplash").strip() or "Unsplash"
    profile = (links.get("html") or "https://unsplash.com").split("?")[0]
    return {
        "id": photo.get("id"),
        "alt": photo.get("alt_description") or photo.get("description") or "Background",
        "imageUrl": image,
        "thumbUrl": thumb,
        "photographerName": name,
        "photographerUrl": f"{profile}?{UTM}",
        "unsplashUrl": f"https://unsplash.com/?{UTM}",
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def unsplash_photos_view(request):
    headers = _headers()
    if headers is None:
        return Response({"configured": False, "results": []})

    query = (request.GET.get("query") or "").strip()
    try:
        page = max(1, int(request.GET.get("page") or "1"))
    except (TypeError, ValueError):
        page = 1

    try:
        if query:
            response = requests.get(
                f"{UNSPLASH_API}/search/photos",
                headers=headers,
                params={
                    "query": query,
                    "page": page,
                    "per_page": 24,
                    "orientation": "landscape",
                },
                timeout=12,
            )
            response.raise_for_status()
            payload = response.json()
            photos = payload.get("results") if isinstance(payload, dict) else []
        else:
            response = requests.get(
                f"{UNSPLASH_API}/search/photos",
                headers=headers,
                params={
                    "query": "landscape",
                    "page": page,
                    "per_page": 24,
                    "orientation": "landscape",
                },
                timeout=12,
            )
            response.raise_for_status()
            payload = response.json()
            photos = payload.get("results") if isinstance(payload, dict) else []
    except requests.RequestException as exc:
        logger.warning("Unsplash request failed: %s", exc)
        return Response(
            {"configured": True, "results": [], "error": "Unsplash is unavailable"},
            status=502,
        )

    results = [
        map_unsplash_photo(photo)
        for photo in (photos or [])
        if isinstance(photo, dict) and photo.get("id")
    ]
    return Response({"configured": True, "results": results})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def unsplash_download_track_view(request, photo_id):
    if not PHOTO_ID_RE.match(photo_id or ""):
        return Response({"error": "Invalid photo"}, status=400)

    headers = _headers()
    if headers is None:
        return Response({"ok": True, "tracked": False})

    try:
        requests.get(
            f"{UNSPLASH_API}/photos/{photo_id}/download",
            headers=headers,
            timeout=8,
        )
    except requests.RequestException as exc:
        logger.info("Unsplash download tracking failed: %s", exc)
        return Response({"ok": True, "tracked": False})

    return Response({"ok": True, "tracked": True})
