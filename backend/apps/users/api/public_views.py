import logging

from django.http import Http404
from rest_framework import generics, permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
from rest_framework.views import APIView
from ..models import (
    BusinessCard,
    BusinessCardScan,
    BusinessCardView,
    BusinessCardContactDownload,
    BusinessCardLinkTap,
)
from .business_card import BusinessCardSerializer
from ..services.lead_capture import (
    map_capture_values_to_lead,
    merge_lead_capture_config,
    validate_lead_submission,
)
from ..services.public_card_resolve import resolve_public_business_card
from ..services.public_card_media import stream_public_card_media
from apps.workspaces.services.tenant_public import assert_public_resource_tenant
from apps.leads.services.person_merge import get_or_create_person_by_email
from common.decorators import safe_ratelimit
from common.utils import get_client_ip

logger = logging.getLogger(__name__)


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def public_business_card_lead_capture_view(request, identifier):
    """
    Public merged lead-capture schema only (mobile / native form rendering).
    """
    try:
        card = resolve_public_business_card(identifier)
    except Http404:
        return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
    assert_public_resource_tenant(request, card.workspace)
    merged = merge_lead_capture_config(card.template, card)
    return Response({"lead_capture": merged})


class PublicBusinessCardDetailView(generics.RetrieveAPIView):
    """
    Public view for business card details, accessible without authentication.
    Used for QR codes and shareable links. Lookup by UUID or public_slug.
    """
    serializer_class = BusinessCardSerializer
    permission_classes = [permissions.AllowAny]
    queryset = BusinessCard.objects.all()

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["use_public_media_proxy"] = True
        return context

    def get_object(self):
        card = resolve_public_business_card(self.kwargs["identifier"])
        assert_public_resource_tenant(self.request, card.workspace)
        return card


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def public_business_card_media_view(request, identifier, asset):
    """Stream a business card image from S3 without exposing AWS credentials."""
    return stream_public_card_media(request, identifier, asset)


class RecordBusinessCardScanView(APIView):
    """
    Records a scan event for a business card.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request, identifier):
        try:
            card = resolve_public_business_card(identifier)
        except Http404:
            return Response(
                {"error": "Card not found"}, status=status.HTTP_404_NOT_FOUND
            )
        visitor_id = request.data.get("visitor_id")

        if not visitor_id:
            return Response(
                {"error": "visitor_id is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        already_scanned = BusinessCardScan.objects.filter(
            business_card=card,
            visitor_id=visitor_id,
        ).exists()

        BusinessCardScan.objects.create(
            business_card=card,
            visitor_id=visitor_id,
            ip_address=get_client_ip(request),
            user_agent=request.META.get("HTTP_USER_AGENT", ""),
        )

        return Response(
            {"status": "success", "is_new_scan": not already_scanned},
            status=status.HTTP_201_CREATED,
        )


class RecordBusinessCardViewEventView(APIView):
    """Records an anonymous view of the public business-card page."""

    permission_classes = [permissions.AllowAny]

    def post(self, request, identifier):
        try:
            card = resolve_public_business_card(identifier)
        except Http404:
            return Response(
                {"error": "Card not found"}, status=status.HTTP_404_NOT_FOUND
            )
        visitor_id = request.data.get("visitor_id")
        if not visitor_id:
            return Response(
                {"error": "visitor_id is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        source = (request.data.get("source") or "unknown").lower()
        allowed = {c for c, _ in BusinessCardView.SOURCE_CHOICES}
        if source not in allowed:
            source = "unknown"
        BusinessCardView.objects.create(
            business_card=card,
            visitor_id=visitor_id,
            source=source,
            ip_address=get_client_ip(request),
            user_agent=request.META.get("HTTP_USER_AGENT", "")[:1024],
            referrer=(request.data.get("referrer") or "")[:2048],
        )
        return Response({"status": "success"}, status=status.HTTP_201_CREATED)


class RecordBusinessCardContactDownloadView(APIView):
    """Records a contact save / vCard download for a business card."""

    permission_classes = [permissions.AllowAny]

    def post(self, request, identifier):
        try:
            card = resolve_public_business_card(identifier)
        except Http404:
            return Response(
                {"error": "Card not found"}, status=status.HTTP_404_NOT_FOUND
            )
        visitor_id = request.data.get("visitor_id")
        if not visitor_id:
            return Response(
                {"error": "visitor_id is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        BusinessCardContactDownload.objects.create(
            business_card=card,
            visitor_id=visitor_id,
            ip_address=get_client_ip(request),
            user_agent=request.META.get("HTTP_USER_AGENT", "")[:1024],
        )
        return Response({"status": "success"}, status=status.HTTP_201_CREATED)


class RecordBusinessCardLinkTapView(APIView):
    """Records a tap on a single link (URL / email / phone / social) on a card."""

    permission_classes = [permissions.AllowAny]

    def post(self, request, identifier):
        try:
            card = resolve_public_business_card(identifier)
        except Http404:
            return Response(
                {"error": "Card not found"}, status=status.HTTP_404_NOT_FOUND
            )
        visitor_id = request.data.get("visitor_id")
        if not visitor_id:
            return Response(
                {"error": "visitor_id is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        link_type = (request.data.get("link_type") or "url").lower()
        allowed = {c for c, _ in BusinessCardLinkTap.LINK_TYPE_CHOICES}
        if link_type not in allowed:
            link_type = "url"
        BusinessCardLinkTap.objects.create(
            business_card=card,
            visitor_id=visitor_id,
            link_url=(request.data.get("link_url") or "")[:2048],
            link_label=(request.data.get("link_label") or "")[:255],
            link_type=link_type,
            ip_address=get_client_ip(request),
            user_agent=request.META.get("HTTP_USER_AGENT", "")[:1024],
        )
        return Response({"status": "success"}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@safe_ratelimit(key='ip', rate='30/h', method='POST')
def public_business_card_lead_view(request, identifier):
    """
    Submit lead capture for a public business card (no auth).
    Body: { "values": { "field_id": "..." } } or flat { "field_id": "..." }.
    """
    from apps.leads.models import Lead
    from apps.leads.services.ip_geo import apply_capture_ip_to_lead

    try:
        card = resolve_public_business_card(identifier)
    except Http404:
        return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
    merged = merge_lead_capture_config(card.template, card)
    payload = request.data
    values = payload.get("values") if isinstance(payload, dict) else None
    if values is None:
        values = payload if isinstance(payload, dict) else {}
    if not isinstance(values, dict):
        return Response({"detail": "Invalid payload."}, status=status.HTTP_400_BAD_REQUEST)

    ok, err, normalized, primary_email = validate_lead_submission(merged, values)
    if not ok:
        return Response({"detail": err}, status=status.HTTP_400_BAD_REQUEST)

    hidden = merged.get("hidden_fields") or {}
    if not isinstance(hidden, dict):
        hidden = {}
    raw = {**normalized, **hidden}

    mapped = map_capture_values_to_lead(
        merged,
        normalized,
        workspace_id=card.workspace_id,
        primary_email=primary_email,
    )

    person, _ = get_or_create_person_by_email(
        primary_email,
        defaults={
            "full_name": mapped["display_name"][:255],
            "current_company": (mapped.get("company") or "")[:255],
            "current_title": (mapped.get("job_title") or "")[:255],
        },
    )

    lead = Lead(
        workspace=card.workspace,
        workspace_assignment_source='explicit',
        business_card=card,
        person=person,
        event=None,
        team=None,
        source="business_card",
        captured_by=card.user,
        first_name=mapped["first_name"],
        last_name=mapped["last_name"],
        display_name=mapped["display_name"],
        company=mapped.get("company") or "",
        job_title=mapped.get("job_title") or "",
        email=mapped.get("email") or primary_email,
        phone=mapped.get("phone"),
        website=mapped.get("website") or "",
        linkedin_url=mapped.get("linkedin_url") or "",
        city=mapped.get("city") or "",
        state=mapped.get("state") or "",
        country=mapped.get("country") or "",
        notes=mapped.get("notes") or "",
        custom_fields_data=mapped.get("custom_fields_data") or {},
        raw_payload=raw,
        consent_given=bool(mapped.get("consent_given")),
    )
    if not merged.get("follow_up_email_enabled", True):
        lead._skip_email_trigger = True
    lead.save()
    apply_capture_ip_to_lead(lead, request)
    try:
        from apps.leads.services.lifecycle import promote_from_lead

        promote_from_lead(lead, source="business_card")
    except Exception:
        logger.exception(
            "Failed to add business card lead %s to contacts",
            lead.id,
        )

    if merged.get("connection_follow_up_enabled"):
        from datetime import timedelta

        from django.utils import timezone

        from apps.users.tasks import send_connection_follow_up_email_task

        delay_min = int(merged.get("connection_follow_up_delay_minutes") or 0)
        eta = timezone.now() + timedelta(minutes=max(0, delay_min))
        send_connection_follow_up_email_task.apply_async(args=[str(lead.id)], eta=eta)

    return Response(
        {"status": "ok", "lead_id": str(lead.id)},
        status=status.HTTP_201_CREATED,
    )
