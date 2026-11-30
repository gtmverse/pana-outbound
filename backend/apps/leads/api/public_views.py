from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.leads.models import Lead
from apps.leads.services.attendee_pass import build_attendee_pass_payload
from apps.leads.services.badge_qr import render_badge_qr_png


def _lead_for_badge(event_id: str, slug: str) -> Lead:
    return get_object_or_404(
        Lead.objects.select_related("event", "workspace"),
        slug=(slug or "").strip(),
        event_id=(event_id or "").strip(),
    )


class PublicBadgeView(APIView):
    """Public attendee pass lookup by event id + lead slug."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, event_id, slug):
        lead = _lead_for_badge(event_id, slug)
        payload = build_attendee_pass_payload(lead)
        if not payload:
            return Response({"detail": "Pass unavailable."}, status=404)
        payload["workspace_name"] = (
            lead.workspace.name if getattr(lead, "workspace", None) else ""
        )
        return Response(payload)


class PublicBadgeQrView(APIView):
    """Public PNG QR for an attendee pass (for email <img src>)."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, event_id, slug):
        lead = _lead_for_badge(event_id, slug)
        payload = build_attendee_pass_payload(lead)
        if not payload:
            return Response({"detail": "Pass unavailable."}, status=404)
        qr_value = payload.get("qr_value") or ""
        if not qr_value:
            return Response({"detail": "Pass unavailable."}, status=404)
        png = render_badge_qr_png(qr_value)
        response = HttpResponse(png, content_type="image/png")
        response["Cache-Control"] = "private, max-age=3600"
        return response
