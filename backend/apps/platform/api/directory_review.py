"""Platform review queue for AI-found and agent-found directory drafts."""

import logging

from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.platform.models.event_directory import (
    DirectoryEntrySource,
    DirectoryReviewStatus,
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdminRole
from common.platform_mixins import PlatformAdminMixin

logger = logging.getLogger(__name__)

_REVIEW_SOURCES = {
    DirectoryEntrySource.AI_DISCOVERY,
    DirectoryEntrySource.EXTERNAL_AGENT,
}


def _review_payload(entry: EventDirectoryEntry) -> dict:
    payload = entry.payload if isinstance(entry.payload, dict) else {}
    verification = payload.get("verification") if isinstance(payload.get("verification"), dict) else {}
    return {
        "id": str(entry.id),
        "name": entry.name,
        "slug": entry.slug,
        "status": entry.status,
        "source": entry.source,
        "source_url": entry.source_url or entry.event_url,
        "event_url": entry.event_url,
        "industry": entry.industry,
        "location": entry.location,
        "start_date": entry.start_date.isoformat() if entry.start_date else None,
        "end_date": entry.end_date.isoformat() if entry.end_date else None,
        "confidence": entry.confidence,
        "verification_status": entry.verification_status,
        "verification": verification,
        "review_status": entry.review_status,
        "rejection_reason": entry.rejection_reason,
        "duplicate_warning": payload.get("duplicate_warning") or "",
        "duplicate_of": payload.get("duplicate_of") or "",
        "agent_proposed": payload.get("agent_proposed") or {},
        "ai_proposed": payload.get("ai_proposed") or {},
        "short_description": entry.short_description or payload.get("short_description") or "",
        "event_description": payload.get("event_description") or "",
        "organiser_name": entry.organiser_name or "",
        "format": entry.format or payload.get("format") or "",
        "logo_url": entry.logo_url or payload.get("logo_url") or payload.get("image_url") or "",
        "venue_name": payload.get("venue_name") or "",
        "who_should_attend": payload.get("who_should_attend") or "",
        "projected_attendees": payload.get("projected_attendees"),
        "ticket_price_entry": payload.get("ticket_price_entry") or "",
        "ticket_price_detail": payload.get("ticket_price_detail") or "",
        "speaker_detail": payload.get("speaker_detail") or "",
    }


class _BadConfidence(ValueError):
    pass


def _confidence_bound(raw):
    if raw in (None, ""):
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        raise _BadConfidence("confidence_min and confidence_max must be numbers")


def _filtered_queue(request):
    qs = EventDirectoryEntry.objects.filter(
        review_status=DirectoryReviewStatus.PENDING,
        source__in=_REVIEW_SOURCES,
    )
    source = (request.query_params.get("source") or "").strip()
    if source:
        qs = qs.filter(source=source)
    industry = (request.query_params.get("industry") or "").strip()
    if industry:
        qs = qs.filter(industry__icontains=industry)
    date_from = (request.query_params.get("date_from") or "").strip()
    date_to = (request.query_params.get("date_to") or "").strip()
    if date_from:
        qs = qs.filter(Q(start_date__gte=date_from) | Q(start_date__isnull=True))
    if date_to:
        qs = qs.filter(Q(start_date__lte=date_to) | Q(start_date__isnull=True))
    low = _confidence_bound(request.query_params.get("confidence_min"))
    high = _confidence_bound(request.query_params.get("confidence_max"))
    if low is not None:
        qs = qs.filter(confidence__gte=low)
    if high is not None:
        qs = qs.filter(confidence__lte=high)
    return qs.order_by("-confidence", "name")


def _approve(entry: EventDirectoryEntry, user, *, publish: bool) -> None:
    previous_status = entry.status
    entry.review_status = DirectoryReviewStatus.APPROVED
    entry.reviewed_by = user
    entry.reviewed_at = timezone.now()
    update_fields = ["review_status", "reviewed_by", "reviewed_at", "updated_at"]
    if publish:
        entry.status = EventDirectoryStatus.PUBLISHED
        update_fields.append("status")
    entry.save(update_fields=update_fields)
    if publish:
        from django.db import transaction

        from apps.events.services.owned_event_public_listing import (
            on_directory_entry_status_changed,
        )
        from apps.platform.tasks import embed_directory_entry_task

        entry_id = str(entry.id)
        transaction.on_commit(lambda: embed_directory_entry_task.delay(entry_id))
        try:
            on_directory_entry_status_changed(
                entry,
                previous_status=previous_status,
                reviewer=user,
            )
        except Exception:
            logger.exception("Directory publish side effect failed for %s", entry.id)
    try:
        from apps.platform.services.agent_notify import on_agent_entry_reviewed

        on_agent_entry_reviewed(entry, published=publish)
    except Exception:
        pass


def _reject(entry: EventDirectoryEntry, user, reason: str) -> None:
    entry.review_status = DirectoryReviewStatus.REJECTED
    entry.rejection_reason = (reason or "")[:2000]
    entry.reviewed_by = user
    entry.reviewed_at = timezone.now()
    entry.save(
        update_fields=[
            "review_status",
            "rejection_reason",
            "reviewed_by",
            "reviewed_at",
            "updated_at",
        ]
    )
    try:
        from apps.platform.services.agent_notify import on_agent_entry_reviewed

        on_agent_entry_reviewed(entry, published=False)
    except Exception:
        pass


class DirectoryReviewListView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        try:
            qs = _filtered_queue(request)
        except _BadConfidence as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        total = qs.count()
        rows = [_review_payload(entry) for entry in qs[:200]]
        return Response({"results": rows, "count": total})


class DirectoryReviewApproveView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request, entry_id):
        entry = get_object_or_404(EventDirectoryEntry, id=entry_id)
        publish = request.data.get("publish") in (True, "true", "1", "yes")
        _approve(entry, request.user, publish=publish)
        entry.refresh_from_db()
        return Response(_review_payload(entry))


class DirectoryReviewRejectView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request, entry_id):
        reason = (request.data.get("reason") or "").strip()
        if not reason:
            return Response(
                {"error": "reason is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        entry = get_object_or_404(EventDirectoryEntry, id=entry_id)
        _reject(entry, request.user, reason)
        entry.refresh_from_db()
        return Response(_review_payload(entry))


class DirectoryReviewBulkView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request):
        action = (request.data.get("action") or "").strip()
        ids = request.data.get("ids") or []
        if action not in ("approve", "reject") or not isinstance(ids, list) or not ids:
            return Response(
                {"error": "action and ids are required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        reason = (request.data.get("reason") or "").strip()
        if action == "reject" and not reason:
            return Response(
                {"error": "reason is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        publish = request.data.get("publish") in (True, "true", "1", "yes")
        updated = 0
        for entry in EventDirectoryEntry.objects.filter(id__in=ids):
            if action == "approve":
                _approve(entry, request.user, publish=publish)
            else:
                _reject(entry, request.user, reason)
            updated += 1
        return Response({"ok": True, "updated": updated})
