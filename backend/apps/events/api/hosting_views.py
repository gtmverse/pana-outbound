"""Organiser APIs for hosting owned events: settings, attendees and check-in."""

import csv
import uuid

from django.db.models import F, Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models import Event
from apps.events.models.hosting import EventCheckInScan, EventParticipant, generate_checkin_code
from apps.events.services import hosting
from common.mixins import EventContentPermissionMixin

from .hosting_serializers import (
    EventHostingSettingsSerializer,
    EventParticipantSerializer,
    ParticipantBulkSerializer,
    ParticipantCreateSerializer,
)

NOT_OWNED_MESSAGE = "Attendee tools are only available for events you host."


def _owned_event(workspace_id, event_id) -> Event:
    event = get_object_or_404(Event, id=event_id, workspace_id=workspace_id)
    if not hosting.event_is_owned(event):
        raise ValidationError({"detail": NOT_OWNED_MESSAGE, "code": "not_owned_event"})
    return event


class _EditActionMixin:
    """POST actions change attendees, so they need edit rights rather than create."""

    def get_required_permission_action(self):
        if self.request.method == "POST":
            return "edit"
        return super().get_required_permission_action()


class EventHostingSettingsView(EventContentPermissionMixin, APIView):
    """GET/PATCH /events/{id}/hosting/settings/"""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        settings_row = hosting.get_hosting_settings(event)
        return Response(EventHostingSettingsSerializer(settings_row).data)

    def patch(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        settings_row = hosting.get_hosting_settings(event)
        previous_capacity = settings_row.capacity
        serializer = EventHostingSettingsSerializer(settings_row, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        new_currency = serializer.validated_data.get("currency")
        if new_currency and new_currency != settings_row.currency:
            from apps.events.models.hosting import EventTicketOrder, EventTicketType

            if EventTicketOrder.objects.filter(event=event).exclude(total_cents=0).exists():
                return Response(
                    {"detail": "The currency can't change once paid orders exist.", "code": "currency_locked"},
                    status=status.HTTP_409_CONFLICT,
                )
            EventTicketType.objects.filter(event=event).update(currency=new_currency)
        settings_row = serializer.save()
        if "registration_mode" in serializer.validated_data:
            hosting.sync_form_registration_mode(event, settings_row.registration_mode)
        capacity_grew = settings_row.capacity is None or (
            previous_capacity is not None and settings_row.capacity > previous_capacity
        )
        if "capacity" in serializer.validated_data and capacity_grew:
            hosting.promote_waitlist(event)
        return Response(EventHostingSettingsSerializer(settings_row).data)


class EventHostingCheckinCodeView(EventContentPermissionMixin, APIView):
    """POST /events/{id}/hosting/checkin-code/ — regenerate the door-staff link."""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        settings_row = hosting.get_hosting_settings(event)
        settings_row.checkin_code = generate_checkin_code()
        settings_row.save(update_fields=["checkin_code", "updated_at"])
        return Response(EventHostingSettingsSerializer(settings_row).data)


class EventHostingStatsView(EventContentPermissionMixin, APIView):
    """GET /events/{id}/hosting/stats/"""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        return Response(hosting.hosting_stats(event))


class EventCheckInAnalyticsView(EventContentPermissionMixin, APIView):
    """GET /events/{id}/hosting/checkin-analytics/ — arrivals, breakdowns and the scan log."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        from apps.events.services.checkin_analytics import compute_checkin_analytics

        event = _owned_event(workspace_id, event_id)
        return Response(compute_checkin_analytics(event))


class ParticipantPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


def _filtered_participants(event, params):
    qs = EventParticipant.objects.filter(event=event).select_related("ticket_type", "lead")
    q = (params.get("q") or "").strip()
    if q:
        qs = qs.filter(
            Q(first_name__icontains=q)
            | Q(last_name__icontains=q)
            | Q(email__icontains=q)
            | Q(company__icontains=q)
            | Q(ticket_code__iexact=q)
        )
    role = (params.get("role") or "").strip()
    if role:
        qs = qs.filter(role=role)
    status_filter = (params.get("status") or "").strip()
    if status_filter:
        qs = qs.filter(status__in=[s for s in status_filter.split(",") if s])
    ordering = params.get("ordering") or "-created_at"
    allowed = {"created_at", "-created_at", "first_name", "-first_name", "checked_in_at", "-checked_in_at"}
    ordering = ordering if ordering in allowed else "-created_at"
    if ordering.lstrip("-") == "checked_in_at":
        # People who have not arrived have no time; keep them after those who have.
        field = F("checked_in_at")
        primary = field.desc(nulls_last=True) if ordering.startswith("-") else field.asc(nulls_last=True)
        return qs.order_by(primary, "first_name")
    if ordering.lstrip("-") == "first_name":
        return qs.order_by(ordering, "last_name" if ordering == "first_name" else "-last_name")
    return qs.order_by(ordering)


class EventParticipantListCreateView(
    _EditActionMixin,
    EventContentPermissionMixin,
    generics.ListCreateAPIView,
):
    """GET/POST /events/{id}/participants/"""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventParticipantSerializer
    pagination_class = ParticipantPagination

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        return _filtered_participants(event, self.request.query_params)

    def create(self, request, *args, **kwargs):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        data = ParticipantCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = dict(data.validated_data)
        email = (values.pop("email") or "").strip().lower()
        requested_status = values.pop("status")

        if email and EventParticipant.objects.filter(event=event, email__iexact=email).exists():
            return Response(
                {"detail": "This person is already on the event."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        lead = None
        if email:
            from apps.leads.models import Lead

            lead = Lead.objects.filter(event=event, email__iexact=email).order_by("captured_at").first()
            if lead and EventParticipant.objects.filter(event=event, lead=lead).exists():
                lead = None

        if requested_status == EventParticipant.Status.REGISTERED:
            hosting_settings = hosting.get_hosting_settings(event)
            requested_status = hosting._status_for_new_seat(event, values["role"], hosting_settings)

        participant = EventParticipant.objects.create(
            event=event,
            workspace_id=event.workspace_id,
            lead=lead,
            email=email,
            source=EventParticipant.Source.MANUAL,
            status=requested_status,
            registered_at=timezone.now(),
            **values,
        )
        if participant.status == EventParticipant.Status.REGISTERED and email:
            # Email the attendee pass (event details + check-in QR), like a form registration.
            hosting.issue_pass(participant)
            participant.refresh_from_db()
        elif participant.status == EventParticipant.Status.INVITED and email:
            # Invite-only events: their personal registration link is the only way in.
            hosting.send_invitation(participant)
        return Response(EventParticipantSerializer(participant).data, status=status.HTTP_201_CREATED)


class EventParticipantDetailView(EventContentPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    """GET/PATCH/DELETE /events/{id}/participants/{pid}/"""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventParticipantSerializer
    lookup_url_kwarg = "participant_id"

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        return EventParticipant.objects.filter(event=event).select_related("ticket_type", "lead")

    def perform_destroy(self, instance):
        event = instance.event
        held_seat = instance.holds_seat
        instance.delete()
        if held_seat:
            hosting.promote_waitlist(event)


class EventParticipantBulkView(EventContentPermissionMixin, APIView):
    """POST /events/{id}/participants/bulk/"""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        action = (self.request.data or {}).get("action")
        return "delete" if action == "remove" else "edit"

    def post(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        serializer = ParticipantBulkSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        participants = list(
            EventParticipant.objects.filter(event=event, id__in=serializer.validated_data["ids"])
            .select_related("lead", "event")
            .order_by("created_at")
        )
        done, skipped = 0, []
        freed_seat = False
        for participant in participants:
            try:
                if action == "approve":
                    hosting.approve(participant, user=request.user)
                elif action == "decline":
                    hosting.decline(participant)
                elif action == "cancel":
                    hosting.cancel(participant)
                elif action == "check_in":
                    _, already = hosting.check_in(participant, user=request.user)
                    if not already:
                        hosting.record_scan(
                            event, result=EventCheckInScan.Result.CHECKED_IN,
                            channel=EventCheckInScan.Channel.DASHBOARD,
                            participant=participant, user=request.user,
                        )
                elif action == "undo_check_in":
                    was_in = participant.status == EventParticipant.Status.CHECKED_IN
                    hosting.undo_check_in(participant)
                    if was_in:
                        hosting.record_scan(
                            event, result=EventCheckInScan.Result.UNDONE,
                            channel=EventCheckInScan.Channel.DASHBOARD,
                            participant=participant, user=request.user,
                        )
                elif action == "set_role":
                    participant.role = serializer.validated_data["role"]
                    participant.save(update_fields=["role", "updated_at"])
                elif action == "set_status":
                    hosting.set_status(participant, serializer.validated_data["status"], user=request.user)
                elif action == "send_invite":
                    if participant.status != EventParticipant.Status.INVITED or not participant.email:
                        skipped.append({"id": str(participant.id), "reason": "Only invited people with an email get an invitation."})
                        continue
                    if not hosting.send_invitation(participant):
                        skipped.append({"id": str(participant.id), "reason": "The invitation email could not be sent."})
                        continue
                elif action == "remove":
                    freed_seat = freed_seat or participant.holds_seat
                    participant.delete()
                done += 1
            except hosting.CheckInRefused as exc:
                skipped.append({"id": str(participant.id), "reason": exc.reason})
        if freed_seat:
            hosting.promote_waitlist(event)
        return Response({"updated": done, "skipped": skipped})


class EventCheckInView(EventContentPermissionMixin, APIView):
    """POST /events/{id}/check-in/ {code} — ticket code, portal link or pass link."""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        channel = (
            EventCheckInScan.Channel.DASHBOARD
            if (request.data or {}).get("channel") == "dashboard"
            else EventCheckInScan.Channel.MOBILE_APP
        )
        return Response(*_check_in_response(event, request.data, user=request.user, channel=channel))


class AttendanceScanView(EventContentPermissionMixin, APIView):
    """POST /events/attendance/scan/ — check someone in from the Pana mobile scanner.

    Body: {"code": "<scanned text>", "event_id": "<uuid, optional>", "preview": false}

    The code may be the bare pass code from the badge QR (e.g. OM9S3MQY), a
    ticket code, or an older /badge/... or /my/... link. Codes are unique, so
    the event is optional; send it to refuse passes for a different event.
    With "preview": true nothing is changed — the scanner can show who it is first.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id):
        Result = EventCheckInScan.Result
        channel = EventCheckInScan.Channel.MOBILE_APP
        data = request.data or {}
        code = str(data.get("code") or "").strip()
        if not code:
            return Response(
                {"result": "invalid", "detail": "Scan a QR code or type a pass code."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        expected_event_id = parse_uuid(data.get("event_id"))
        expected_event = None
        if data.get("event_id"):
            if expected_event_id is None:
                raise ValidationError({"event_id": "Not a valid event id."})
            expected_event = get_object_or_404(Event, id=expected_event_id, workspace_id=workspace_id)

        participant = hosting.resolve_participant_in_workspace(workspace_id, code)
        if participant is None:
            detail = "No pass matches this code."
            if expected_event is not None and hosting.event_is_owned(expected_event):
                hosting.record_scan(
                    expected_event, result=Result.UNKNOWN, channel=channel,
                    user=request.user, detail=detail, code=code,
                )
            return Response({"result": "unknown", "detail": detail}, status=status.HTTP_404_NOT_FOUND)

        event = participant.event
        if expected_event is not None and event.id != expected_event.id:
            return Response(
                {
                    "result": "wrong_event",
                    "detail": f"This pass is for {event.name}.",
                    "participant": _checkin_summary(participant),
                    "event": _scan_event(event),
                },
                status=status.HTTP_409_CONFLICT,
            )

        if _truthy(data.get("preview")):
            return Response(
                {
                    "result": "preview",
                    "participant": _checkin_summary(participant),
                    "event": _scan_event(event),
                    "can_check_in": participant.status not in hosting._REFUSED_STATUSES,
                }
            )

        try:
            participant, already = hosting.check_in(participant, user=request.user)
        except hosting.CheckInRefused as exc:
            hosting.record_scan(
                event, result=Result.REFUSED, channel=channel, participant=participant,
                user=request.user, detail=exc.reason,
            )
            return Response(
                {
                    "result": "refused",
                    "detail": exc.reason,
                    "participant": _checkin_summary(participant),
                    "event": _scan_event(event),
                },
                status=status.HTTP_409_CONFLICT,
            )
        hosting.record_scan(
            event, result=Result.ALREADY if already else Result.CHECKED_IN, channel=channel,
            participant=participant, user=request.user,
        )
        return Response(
            {
                "result": "already_checked_in" if already else "checked_in",
                "detail": (
                    f"Already checked in at {participant.checked_in_at:%H:%M}."
                    if already and participant.checked_in_at
                    else ""
                ),
                "participant": _checkin_summary(participant),
                "event": _scan_event(event),
            }
        )


class AttendanceUndoView(EventContentPermissionMixin, APIView):
    """POST /events/attendance/undo/ {"participant_id"} — undo a mistaken check-in."""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id):
        participant_id = parse_uuid((request.data or {}).get("participant_id"))
        if participant_id is None:
            raise ValidationError({"participant_id": "Choose someone to undo."})
        participant = get_object_or_404(
            EventParticipant.objects.select_related("event", "ticket_type", "lead"),
            id=participant_id, workspace_id=workspace_id,
        )
        was_in = participant.status == EventParticipant.Status.CHECKED_IN
        hosting.undo_check_in(participant)
        if was_in:
            hosting.record_scan(
                participant.event, result=EventCheckInScan.Result.UNDONE,
                channel=EventCheckInScan.Channel.MOBILE_APP,
                participant=participant, user=request.user,
            )
        return Response(
            {
                "result": "undone" if was_in else "not_checked_in",
                "participant": _checkin_summary(participant),
                "event": _scan_event(participant.event),
            }
        )


def _truthy(value) -> bool:
    return value is True or str(value).lower() in ("1", "true", "yes")


def _scan_event(event):
    stats = hosting.hosting_stats(event)
    return {
        "id": str(event.id),
        "name": event.name,
        "checked_in": stats["checked_in"],
        "expected": stats["registered"],
    }


def parse_uuid(value):
    try:
        return uuid.UUID(str(value)) if value else None
    except (TypeError, ValueError):
        return None


def _check_in_response(event, data, *, user=None, channel=EventCheckInScan.Channel.DOOR_STAFF):
    """Shared by the organiser and the door-staff check-in endpoints."""
    Result = EventCheckInScan.Result
    participant_id = parse_uuid((data or {}).get("participant_id"))
    code = str((data or {}).get("code") or "").strip()
    participant = None
    if participant_id:
        participant = EventParticipant.objects.filter(event=event, id=participant_id).first()
    elif code:
        participant = hosting.resolve_participant_code(event, code)
    if participant is None:
        detail = "No ticket matches this code."
        hosting.record_scan(
            event, result=Result.UNKNOWN, channel=channel, user=user, detail=detail,
            code=code or str(participant_id or ""),
        )
        return ({"result": "unknown", "detail": detail}, status.HTTP_404_NOT_FOUND)
    try:
        participant, already = hosting.check_in(participant, user=user)
    except hosting.CheckInRefused as exc:
        hosting.record_scan(
            event, result=Result.REFUSED, channel=channel, participant=participant,
            user=user, detail=exc.reason,
        )
        return (
            {
                "result": "refused",
                "detail": exc.reason,
                "participant": _checkin_summary(participant),
            },
            status.HTTP_409_CONFLICT,
        )
    hosting.record_scan(
        event, result=Result.ALREADY if already else Result.CHECKED_IN, channel=channel,
        participant=participant, user=user,
    )
    return (
        {
            "result": "already_checked_in" if already else "checked_in",
            "participant": _checkin_summary(participant),
        },
        status.HTTP_200_OK,
    )


def _checkin_summary(participant):
    return {
        "id": str(participant.id),
        "display_name": participant.display_name,
        "email": participant.email,
        "company": participant.company,
        "role": participant.role,
        "status": participant.status,
        "ticket_type_name": participant.ticket_type.name if participant.ticket_type_id else "",
        "checked_in_at": participant.checked_in_at,
        "job_title": participant.job_title,
        "role_label": participant.get_role_display(),
        "status_label": participant.get_status_display(),
        "pass_code": participant.lead.slug if participant.lead_id and participant.lead else "",
    }


class EventParticipantExportView(EventContentPermissionMixin, APIView):
    """GET /events/{id}/participants/export/ — CSV."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        rows = _filtered_participants(event, request.query_params)
        answer_keys: list[str] = []
        for answers in rows.values_list("answers", flat=True):
            for key in (answers or {}).keys():
                if key not in answer_keys:
                    answer_keys.append(key)

        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = f'attachment; filename="attendees-{event.id}.csv"'
        writer = csv.writer(response)
        writer.writerow(
            [
                "First name", "Last name", "Email", "Phone", "Company", "Job title",
                "Role", "Status", "Source", "Ticket code", "Ticket type",
                "Registered at", "Checked in at", *answer_keys,
            ]
        )
        for p in rows:
            writer.writerow(
                [
                    _csv_value(v)
                    for v in (
                        p.first_name, p.last_name, p.email, p.phone, p.company, p.job_title,
                        p.get_role_display(), p.get_status_display(), p.get_source_display(),
                        p.ticket_code, p.ticket_type.name if p.ticket_type_id else "",
                        p.registered_at.isoformat() if p.registered_at else "",
                        p.checked_in_at.isoformat() if p.checked_in_at else "",
                        *[(p.answers or {}).get(k) for k in answer_keys],
                    )
                ]
            )
        return response


def _csv_value(value):
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return ", ".join(str(v) for v in value)
    if isinstance(value, dict):
        return ", ".join(f"{k}: {v}" for k, v in value.items())
    text = str(value)
    # Keep spreadsheet formulas from running when the file is opened.
    return f"'{text}" if text[:1] in ("=", "+", "-", "@") else text
