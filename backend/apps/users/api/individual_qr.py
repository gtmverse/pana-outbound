import html
import os
import secrets
import string
import uuid
from datetime import datetime, timedelta

from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.users.models import IndividualQrLink, IndividualQrScan
from apps.workspaces.models import WorkspaceMembership


def _member_workspace(request, workspace_id):
    membership = (
        WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        )
        .select_related("workspace")
        .first()
    )
    return membership.workspace if membership else None


def _new_slug():
    alphabet = string.ascii_lowercase + string.digits
    for _ in range(8):
        slug = "".join(secrets.choice(alphabet) for _ in range(10))
        if not IndividualQrLink.objects.filter(slug=slug).exists():
            return slug
    raise RuntimeError("Could not allocate a link")


def _clean_links(raw):
    if not isinstance(raw, list):
        return []
    cleaned = []
    for item in raw[:20]:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        label = str(item.get("label") or "").strip()[:80]
        if url:
            cleaned.append({"label": label or url, "url": url[:2000]})
    return cleaned


HOSTED_KINDS = {
    IndividualQrLink.KIND_WEBSITE,
    IndividualQrLink.KIND_FILE,
    IndividualQrLink.KIND_IMAGES,
    IndividualQrLink.KIND_VCARD,
    IndividualQrLink.KIND_VIDEO,
    IndividualQrLink.KIND_MULTI,
    IndividualQrLink.KIND_SOCIALS,
    IndividualQrLink.KIND_APP,
}


def _text(value, limit):
    return str(value or "").strip()[:limit]


def _clean_content(raw):
    raw = raw if isinstance(raw, dict) else {}
    countries = []
    for item in (raw.get("countries") or [])[:20]:
        if not isinstance(item, dict):
            continue
        country = _text(item.get("country"), 40)
        url = _text(item.get("url"), 2000)
        if country or url:
            countries.append({"country": country, "url": url})
    images = []
    for item in (raw.get("images") or [])[:12]:
        if not isinstance(item, dict):
            continue
        url = _text(item.get("url"), 2000)
        if url:
            images.append({"url": url, "name": _text(item.get("name"), 120)})
    socials = []
    for item in (raw.get("socials") or [])[:12]:
        if not isinstance(item, dict):
            continue
        url = _text(item.get("url"), 2000)
        if url:
            socials.append({"network": _text(item.get("network"), 40), "url": url})
    vcard_raw = raw.get("vcard") if isinstance(raw.get("vcard"), dict) else {}
    limit = raw.get("scanLimit")
    try:
        scan_limit = int(limit) if limit not in (None, "") else None
    except (TypeError, ValueError):
        scan_limit = None
    if scan_limit is not None and scan_limit < 1:
        scan_limit = None
    return {
        "url": _text(raw.get("url"), 2000),
        "multiCountry": bool(raw.get("multiCountry")),
        "countries": countries,
        "scheduleEnabled": bool(raw.get("scheduleEnabled")),
        "scheduleStart": _text(raw.get("scheduleStart"), 5) or "09:00",
        "scheduleEnd": _text(raw.get("scheduleEnd"), 5) or "18:00",
        "startDate": _text(raw.get("startDate"), 10),
        "scanLimit": scan_limit,
        "password": _text(raw.get("password"), 80),
        "images": images,
        "videoUrl": _text(raw.get("videoUrl"), 2000),
        "socials": socials,
        "appIos": _text(raw.get("appIos"), 2000),
        "appAndroid": _text(raw.get("appAndroid"), 2000),
        "vcard": {
            "fullName": _text(vcard_raw.get("fullName"), 120),
            "company": _text(vcard_raw.get("company"), 120),
            "jobTitle": _text(vcard_raw.get("jobTitle"), 120),
            "phone": _text(vcard_raw.get("phone"), 40),
            "email": _text(vcard_raw.get("email"), 120),
            "website": _text(vcard_raw.get("website"), 2000),
            "address": _text(vcard_raw.get("address"), 200),
        },
    }


def _unavailable(link: IndividualQrLink):
    content = link.content or {}
    limit = content.get("scanLimit")
    if isinstance(limit, int) and limit > 0 and link.scans.count() >= limit:
        return "scan_limit"
    start = str(content.get("startDate") or "")
    if start:
        try:
            start_day = datetime.strptime(start, "%Y-%m-%d").date()
            if timezone.localdate() < start_day:
                return "scheduled"
        except ValueError:
            pass
    if content.get("scheduleEnabled"):
        now_t = timezone.localtime().strftime("%H:%M")
        start_t = str(content.get("scheduleStart") or "00:00")
        end_t = str(content.get("scheduleEnd") or "23:59")
        if start_t <= end_t:
            open_now = start_t <= now_t <= end_t
        else:
            open_now = now_t >= start_t or now_t <= end_t
        if not open_now:
            return "hours"
    return None


def _public_body(link: IndividualQrLink, unlocked=False):
    content = link.content or {}
    locked = bool(content.get("password")) and not unlocked
    unavailable = _unavailable(link)
    payload = {
        "slug": link.slug,
        "kind": link.kind,
        "title": link.title,
        "trackGps": link.track_gps,
        "locked": locked,
        "unavailable": unavailable,
    }
    if locked or unavailable:
        return payload
    payload.update(
        {
            "url": content.get("url") or "",
            "multiCountry": bool(content.get("multiCountry")),
            "countries": content.get("countries") or [],
            "fileUrl": link.file_url,
            "fileName": link.file_name,
            "links": link.links or [],
            "images": content.get("images") or [],
            "videoUrl": content.get("videoUrl") or "",
            "socials": content.get("socials") or [],
            "appIos": content.get("appIos") or "",
            "appAndroid": content.get("appAndroid") or "",
            "vcard": content.get("vcard") or {},
        }
    )
    return payload


def _serialize(link: IndividualQrLink):
    return {
        "slug": link.slug,
        "kind": link.kind,
        "title": link.title,
        "fileUrl": link.file_url,
        "fileName": link.file_name,
        "links": link.links or [],
        "trackGps": link.track_gps,
    }


def _share_card_html(title, image_url, page_url):
    safe_title = html.escape(title or "QR code")
    safe_image = html.escape(image_url or "", quote=True)
    safe_page = html.escape(page_url or "", quote=True)
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>{safe_title}</title>
<meta property="og:type" content="website">
<meta property="og:url" content="{safe_page}">
<meta property="og:title" content="{safe_title}">
<meta property="og:image" content="{safe_image}">
<meta property="og:image:secure_url" content="{safe_image}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{safe_title}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{safe_title}">
<meta name="twitter:image" content="{safe_image}">
</head>
<body>
<img src="{safe_image}" alt="{safe_title}" width="1200">
</body>
</html>
"""


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@parser_classes([MultiPartParser, FormParser])
def individual_qr_share_card(request, workspace_id):
    if _member_workspace(request, workspace_id) is None:
        return Response({"error": "Workspace not found"}, status=404)
    upload = request.FILES.get("image")
    if upload is None:
        return Response({"error": "QR image is required."}, status=400)
    if upload.size > 2 * 1024 * 1024:
        return Response({"error": "QR image is too large."}, status=400)
    if (upload.content_type or "").lower() != "image/png":
        return Response({"error": "QR image must be a PNG."}, status=400)

    title = str(request.POST.get("title") or "QR code").strip()[:120] or "QR code"

    bucket = os.getenv("AWS_S3_BUCKET_NAME")
    region = os.getenv("AWS_REGION", "us-east-1")
    if not bucket:
        return Response({"error": "S3 bucket not configured."}, status=500)

    from apps.attachments.models import get_s3_client

    token = uuid.uuid4().hex
    folder = f"mathiverse/{workspace_id}/workspace/attachments/individual-qr"
    image_key = f"{folder}/{token}.png"
    page_key = f"{folder}/{token}.html"
    image_url = f"https://{bucket}.s3.{region}.amazonaws.com/{image_key}"
    page_url = f"https://{bucket}.s3.{region}.amazonaws.com/{page_key}"
    client = get_s3_client()
    client.put_object(
        Bucket=bucket,
        Key=image_key,
        Body=upload.read(),
        ContentType="image/png",
        CacheControl="public, max-age=31536000",
    )
    client.put_object(
        Bucket=bucket,
        Key=page_key,
        Body=_share_card_html(title, image_url, page_url).encode("utf-8"),
        ContentType="text/html; charset=utf-8",
        CacheControl="public, max-age=300",
    )
    return Response({"imageUrl": image_url, "pageUrl": page_url})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def save_individual_qr_link(request, workspace_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)

    kind = (request.data.get("kind") or "").strip()
    if kind not in HOSTED_KINDS:
        return Response({"error": "Unsupported link type"}, status=400)
    content = _clean_content(request.data.get("content"))

    slug = (request.data.get("slug") or "").strip()
    link = None
    if slug:
        link = IndividualQrLink.objects.filter(
            slug=slug,
            workspace=workspace,
            owner=request.user,
        ).first()
    if link is None:
        slug = _new_slug()
        link = IndividualQrLink(
            workspace=workspace,
            owner=request.user,
            slug=slug,
            kind=kind,
        )

    link.kind = kind
    link.title = str(request.data.get("title") or "")[:200]
    link.file_url = str(request.data.get("fileUrl") or "")[:2000]
    link.file_name = str(request.data.get("fileName") or "")[:255]
    link.links = _clean_links(request.data.get("links"))
    link.content = content
    link.track_gps = bool(request.data.get("trackGps"))
    if kind == IndividualQrLink.KIND_FILE and not link.file_url:
        return Response({"error": "Upload a file first"}, status=400)
    if kind == IndividualQrLink.KIND_MULTI and not link.links:
        return Response({"error": "Add at least one link"}, status=400)
    if kind == IndividualQrLink.KIND_WEBSITE and not content["url"]:
        return Response({"error": "Add a website address"}, status=400)
    if kind == IndividualQrLink.KIND_IMAGES and not content["images"]:
        return Response({"error": "Upload an image first"}, status=400)
    if kind == IndividualQrLink.KIND_VIDEO and not content["videoUrl"]:
        return Response({"error": "Add a video link"}, status=400)
    if kind == IndividualQrLink.KIND_VCARD and not content["vcard"]["fullName"]:
        return Response({"error": "Add a name"}, status=400)
    if kind == IndividualQrLink.KIND_SOCIALS and not content["socials"]:
        return Response({"error": "Add at least one social link"}, status=400)
    if kind == IndividualQrLink.KIND_APP and not (content["appIos"] or content["appAndroid"]):
        return Response({"error": "Add an app store link"}, status=400)
    link.save()
    return Response(_serialize(link))


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_individual_qr_link(request, workspace_id, slug):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)
    IndividualQrLink.objects.filter(
        slug=slug,
        workspace=workspace,
        owner=request.user,
    ).delete()
    return Response(status=204)


def _owned_link(request, workspace, slug):
    return IndividualQrLink.objects.filter(
        slug=slug,
        workspace=workspace,
        owner=request.user,
    ).first()


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def individual_qr_analytics_summary(request, workspace_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)

    today = timezone.localdate()
    week = today - timedelta(days=6)
    rows = (
        IndividualQrLink.objects.filter(workspace=workspace, owner=request.user)
        .annotate(
            total=Count("scans", distinct=True),
            today_count=Count(
                "scans",
                filter=Q(scans__created_at__date=today),
                distinct=True,
            ),
            last7=Count(
                "scans",
                filter=Q(scans__created_at__date__gte=week),
                distinct=True,
            ),
        )
        .values("slug", "total", "today_count", "last7")
    )
    return Response(
        {
            "items": [
                {
                    "slug": row["slug"],
                    "total": row["total"],
                    "today": row["today_count"],
                    "last7": row["last7"],
                }
                for row in rows
            ]
        }
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def individual_qr_analytics(request, workspace_id, slug):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)
    link = _owned_link(request, workspace, slug)
    if link is None:
        return Response({"error": "QR code not found"}, status=404)

    now = timezone.now()
    start = now.date() - timedelta(days=29)
    scans = link.scans.all()
    grouped = {}
    for row in (
        scans.filter(created_at__date__gte=start)
        .annotate(day=TruncDate("created_at"))
        .values("day")
        .annotate(count=Count("id"))
    ):
        day = row["day"]
        if isinstance(day, datetime):
            day = day.date()
        grouped[day] = row["count"]
    days = []
    for offset in range(30):
        day = start + timedelta(days=offset)
        days.append({"date": day.isoformat(), "count": grouped.get(day, 0)})

    recent = [
        {
            "createdAt": scan.created_at.isoformat(),
            "latitude": scan.latitude,
            "longitude": scan.longitude,
        }
        for scan in scans[:25]
    ]
    locations = [
        {
            "latitude": row["latitude"],
            "longitude": row["longitude"],
            "count": row["count"],
        }
        for row in scans.exclude(latitude__isnull=True)
        .exclude(longitude__isnull=True)
        .values("latitude", "longitude")
        .annotate(count=Count("id"))
        .order_by("-count")[:12]
    ]
    return Response(
        {
            "total": scans.count(),
            "today": scans.filter(created_at__date=now.date()).count(),
            "last7": scans.filter(created_at__date__gte=now.date() - timedelta(days=6)).count(),
            "last30": scans.filter(created_at__date__gte=start).count(),
            "trackGps": link.track_gps,
            "days": days,
            "locations": locations,
            "recent": recent,
        }
    )


@api_view(["GET"])
@permission_classes([AllowAny])
def public_individual_qr_link(request, slug):
    link = get_object_or_404(IndividualQrLink, slug=slug)
    return Response(_public_body(link))


@api_view(["POST"])
@permission_classes([AllowAny])
def public_individual_qr_unlock(request, slug):
    link = get_object_or_404(IndividualQrLink, slug=slug)
    expected = str((link.content or {}).get("password") or "")
    given = str(request.data.get("password") or "")
    if not expected or given != expected:
        return Response({"error": "Incorrect password"}, status=403)
    return Response(_public_body(link, unlocked=True))


@api_view(["POST"])
@permission_classes([AllowAny])
def public_individual_qr_scan(request, slug):
    link = get_object_or_404(IndividualQrLink, slug=slug)
    lat_n = None
    lng_n = None
    if link.track_gps:
        lat = request.data.get("latitude")
        lng = request.data.get("longitude")
        try:
            lat_n = float(lat) if lat is not None and lat != "" else None
            lng_n = float(lng) if lng is not None and lng != "" else None
        except (TypeError, ValueError):
            lat_n = None
            lng_n = None
    IndividualQrScan.objects.create(link=link, latitude=lat_n, longitude=lng_n)
    return Response({"ok": True, "tracked": bool(link.track_gps and lat_n is not None)})
