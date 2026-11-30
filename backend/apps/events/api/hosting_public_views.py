"""Public (no account) endpoints for owned events.

- Attendee portal: /api/public/attendee/{ticket_code}/ — the code is the credential.
- Door staff: /api/public/staff/{checkin_code}/ — the private link is the credential.
"""

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.agenda import EventAgendaDay, EventAgendaSession
from apps.events.models.hosting import EventHostingSettings, EventParticipant
from apps.events.services import hosting, ticketing
from apps.workspaces.services.tenant_public import assert_public_resource_tenant
from common.decorators import safe_ratelimit

from .hosting_views import _check_in_response, _checkin_summary, parse_uuid


def _event_summary(event) -> dict:
    return {
        "id": str(event.id),
        "name": event.name,
        "description": event.description or "",
        "cover_image": event.cover_image or "",
        "start_date": event.start_date,
        "start_time": event.start_time,
        "end_date": event.end_date,
        "end_time": event.end_time,
        "timezone": event.timezone or "UTC",
        "venue_name": event.venue_name or "",
        "address": event.address or "",
        "city": event.city or "",
        "country": event.country or "",
        "map_link": event.map_link or "",
        "workspace_name": getattr(event.workspace, "name", "") or "",
    }


def _session_payload(session) -> dict:
    return {
        "id": str(session.id),
        "title": session.title,
        "description": session.description or "",
        "start_time": session.start_time,
        "end_time": session.end_time,
        "location": session.location or "",
        "speakers": [
            {
                "name": a.speaker.name,
                "company": a.speaker.company or "",
                "position": a.speaker.position or "",
                "image_url": a.speaker.image_url or "",
                "talk_title": a.talk_title or "",
            }
            for a in session.session_speakers.all()
        ],
    }


def _agenda(event) -> list[dict]:
    days = EventAgendaDay.objects.filter(event=event).prefetch_related(
        "sessions__session_speakers__speaker"
    )
    out = [
        {
            "label": day.label,
            "date": day.date,
            "sessions": [_session_payload(s) for s in day.sessions.all()],
        }
        for day in days
    ]
    loose = EventAgendaSession.objects.filter(event=event, day__isnull=True).prefetch_related(
        "session_speakers__speaker"
    )
    if loose:
        out.append({"label": "", "date": None, "sessions": [_session_payload(s) for s in loose]})
    return [d for d in out if d["sessions"]]


def _portal_participant(request, code: str) -> EventParticipant:
    participant = get_object_or_404(
        EventParticipant.objects.select_related(
            "event", "event__workspace", "ticket_type", "lead", "order"
        ),
        ticket_code__iexact=(code or "").strip(),
    )
    assert_public_resource_tenant(request, participant.event.workspace)
    return participant


def _portal_payload(participant: EventParticipant) -> dict:
    event = participant.event
    settings_row = EventHostingSettings.objects.filter(event=event).first()
    allow_self_cancel = bool(settings_row.allow_self_cancel) if settings_row else True
    is_free = participant.order_id is None or participant.order.total_cents == 0
    can_cancel = (
        allow_self_cancel
        and is_free
        and participant.status
        in (
            EventParticipant.Status.REGISTERED,
            EventParticipant.Status.WAITLISTED,
            EventParticipant.Status.PENDING,
        )
    )
    refund_request = ticketing.pending_refund_request(participant) or (
        participant.refund_requests.order_by("-created_at").first()
    )
    return {
        "participant": {
            "display_name": participant.display_name,
            "first_name": participant.first_name,
            "company": participant.company,
            "job_title": participant.job_title,
            "role": participant.role,
            "status": participant.status,
            "ticket_code": participant.ticket_code,
            "ticket_type_name": participant.ticket_type.name if participant.ticket_type_id else "",
            "checked_in_at": participant.checked_in_at,
        },
        "event": _event_summary(event),
        "agenda": _agenda(event),
        "portal_url": hosting.portal_url(participant),
        "can_cancel": can_cancel,
        "can_transfer": ticketing.can_transfer(participant),
        # One request per ticket: a declined request is the organiser's answer.
        "can_request_refund": refund_request is None and ticketing.can_request_refund(participant),
        "refund_estimate": (
            {
                "amount_cents": ticketing.ticket_refund_amount(participant),
                "currency": participant.order.currency,
            }
            if participant.order_id and participant.order.total_cents
            else None
        ),
        "refund_request": (
            {
                "status": refund_request.status,
                "amount_cents": refund_request.amount_cents,
                "note": refund_request.decision_note,
                "created_at": refund_request.created_at,
            }
            if refund_request is not None
            else None
        ),
    }


class PublicAttendeePortalView(APIView):
    """GET /api/public/attendee/{code}/"""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @method_decorator(safe_ratelimit(key="ip", rate="120/h", method="GET"))
    def get(self, request, code):
        participant = _portal_participant(request, code)
        return Response(_portal_payload(participant))


class PublicAttendeeCancelView(APIView):
    """POST /api/public/attendee/{code}/cancel/ — free registrations only."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @method_decorator(safe_ratelimit(key="ip", rate="20/h", method="POST"))
    def post(self, request, code):
        participant = _portal_participant(request, code)
        if not _portal_payload(participant)["can_cancel"]:
            return Response(
                {"detail": "This registration can't be cancelled here. Please contact the organiser."},
                status=status.HTTP_409_CONFLICT,
            )
        hosting.cancel(participant)
        participant.refresh_from_db()
        return Response(_portal_payload(participant))


class PublicAttendeeTransferView(APIView):
    """POST /api/public/attendee/{code}/transfer/ {first_name, last_name, email, company, job_title}

    The old code stops working; the response carries the new holder's portal link.
    """

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @method_decorator(safe_ratelimit(key="ip", rate="10/h", method="POST"))
    def post(self, request, code):
        participant = _portal_participant(request, code)
        email = str(request.data.get("email") or "").strip()
        try:
            validate_email(email)
        except ValidationError:
            return Response({"detail": "Enter a valid email address.", "field": "email"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            participant = ticketing.transfer_ticket(
                participant,
                first_name=str(request.data.get("first_name") or ""),
                last_name=str(request.data.get("last_name") or ""),
                email=email,
                company=str(request.data.get("company") or ""),
                job_title=str(request.data.get("job_title") or ""),
            )
        except ticketing.TicketingError as exc:
            body = {"detail": exc.message, "code": exc.code}
            if exc.field:
                body["field"] = exc.field
            return Response(body, status=status.HTTP_400_BAD_REQUEST)
        return Response({"transferred_to": participant.display_name, "email": participant.email})


class PublicAttendeeRefundRequestView(APIView):
    """POST /api/public/attendee/{code}/refund-request/ {reason} — ask the organiser for a refund."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @method_decorator(safe_ratelimit(key="ip", rate="10/h", method="POST"))
    def post(self, request, code):
        participant = _portal_participant(request, code)
        if not _portal_payload(participant)["can_request_refund"]:
            return Response(
                {"detail": "Refunds for this ticket can't be requested here. Please contact the organiser."},
                status=status.HTTP_409_CONFLICT,
            )
        try:
            ticketing.request_refund(participant, str(request.data.get("reason") or ""))
        except ticketing.TicketingError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=status.HTTP_409_CONFLICT)
        participant.refresh_from_db()
        return Response(_portal_payload(participant))


# ── Door staff ──────────────────────────────────────────────────────────────


def _staff_event(request, checkin_code: str):
    settings_row = get_object_or_404(
        EventHostingSettings.objects.select_related("event", "event__workspace"),
        checkin_code=(checkin_code or "").strip(),
    )
    assert_public_resource_tenant(request, settings_row.event.workspace)
    return settings_row.event


class PublicStaffCheckinView(APIView):
    """GET /api/public/staff/{code}/ — event summary and live counters."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @method_decorator(safe_ratelimit(key="ip", rate="600/h", method="GET"))
    def get(self, request, code):
        event = _staff_event(request, code)
        stats = hosting.hosting_stats(event)
        return Response(
            {
                "event": _event_summary(event),
                "stats": {
                    "registered": stats["registered"],
                    "checked_in": stats["checked_in"],
                    "capacity": stats["capacity"],
                },
            }
        )


class PublicStaffGuestListView(APIView):
    """GET /api/public/staff/{code}/guests/?q= — search for manual check-in."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @method_decorator(safe_ratelimit(key="ip", rate="1200/h", method="GET"))
    def get(self, request, code):
        event = _staff_event(request, code)
        q = (request.query_params.get("q") or "").strip()
        qs = EventParticipant.objects.filter(
            event=event,
            status__in=[EventParticipant.Status.REGISTERED, EventParticipant.Status.CHECKED_IN],
        ).select_related("ticket_type")
        if q:
            qs = qs.filter(
                Q(first_name__icontains=q)
                | Q(last_name__icontains=q)
                | Q(email__icontains=q)
                | Q(company__icontains=q)
                | Q(ticket_code__iexact=q)
            )
        rows = qs.order_by("first_name", "last_name")[:50]
        return Response({"results": [_checkin_summary(p) for p in rows]})


class PublicStaffCheckInActionView(APIView):
    """POST /api/public/staff/{code}/check-in/ {code | participant_id}"""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @method_decorator(safe_ratelimit(key="ip", rate="1200/h", method="POST"))
    def post(self, request, code):
        event = _staff_event(request, code)
        payload, http_status = _check_in_response(event, request.data)
        return Response(payload, status=http_status)


class PublicStaffUndoCheckInView(APIView):
    """POST /api/public/staff/{code}/undo/ {participant_id}"""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @method_decorator(safe_ratelimit(key="ip", rate="300/h", method="POST"))
    def post(self, request, code):
        event = _staff_event(request, code)
        participant_id = parse_uuid(request.data.get("participant_id"))
        if participant_id is None:
            return Response({"detail": "Choose someone to undo."}, status=status.HTTP_400_BAD_REQUEST)
        participant = get_object_or_404(EventParticipant, event=event, id=participant_id)
        was_in = participant.status == EventParticipant.Status.CHECKED_IN
        hosting.undo_check_in(participant)
        if was_in:
            hosting.record_scan(
                event, result="undone", channel="door_staff", participant=participant,
            )
        return Response({"participant": _checkin_summary(participant)})
