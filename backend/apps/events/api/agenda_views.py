from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models import Event
from apps.events.models.agenda import (
    EventAgendaDay,
    EventAgendaSession,
    EventSessionSpeaker,
    EventSpeaker,
)
from common.mixins import EventContentPermissionMixin

from .agenda_serializers import (
    EventAgendaDaySerializer,
    EventAgendaSessionSerializer,
    EventSessionSpeakerSerializer,
    EventSessionSpeakerWriteSerializer,
    EventSpeakerSerializer,
)


def _event_for_workspace(workspace_id, event_id):
    return get_object_or_404(Event, id=event_id, workspace_id=workspace_id)


def _event_from_agenda_instance(instance):
    event = getattr(instance, "event", None)
    if event is not None:
        return event
    session = getattr(instance, "session", None)
    if session is not None:
        return session.event
    return None


def _refresh_landing_after_agenda_change(*, event=None, instance=None) -> None:
    if event is None and instance is not None:
        event = _event_from_agenda_instance(instance)
    if event is None:
        return
    from apps.landing_pages.services import refresh_event_landing_hydration

    refresh_event_landing_hydration(event)


class AgendaLandingRefreshMixin:
    def perform_update(self, serializer):
        super().perform_update(serializer)
        _refresh_landing_after_agenda_change(instance=serializer.instance)

    def perform_destroy(self, instance):
        event = _event_from_agenda_instance(instance)
        super().perform_destroy(instance)
        _refresh_landing_after_agenda_change(event=event)


class EventAgendaOverviewView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        event = _event_for_workspace(workspace_id, event_id)
        days = (
            EventAgendaDay.objects.filter(event=event)
            .prefetch_related(
                "sessions__session_speakers__speaker",
            )
        )
        unassigned = EventAgendaSession.objects.filter(
            event=event,
            day__isnull=True,
        ).prefetch_related("session_speakers__speaker")
        speakers = EventSpeaker.objects.filter(event=event)
        payload = {
            "speakers": EventSpeakerSerializer(speakers, many=True).data,
            "days": EventAgendaDaySerializer(days, many=True).data,
            "unassigned_sessions": EventAgendaSessionSerializer(
                unassigned,
                many=True,
            ).data,
        }
        return Response(payload)


class EventSpeakerListCreateView(
    EventContentPermissionMixin,
    generics.ListCreateAPIView,
):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventSpeakerSerializer

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return EventSpeaker.objects.filter(event=event)

    def perform_create(self, serializer):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        serializer.save(event=event)
        _refresh_landing_after_agenda_change(event=event)


class EventSpeakerDetailView(
    AgendaLandingRefreshMixin,
    EventContentPermissionMixin,
    generics.RetrieveUpdateDestroyAPIView,
):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventSpeakerSerializer
    lookup_url_kwarg = "speaker_id"

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return EventSpeaker.objects.filter(event=event)


class EventAgendaDayListCreateView(
    AgendaLandingRefreshMixin,
    EventContentPermissionMixin,
    generics.ListCreateAPIView,
):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventAgendaDaySerializer

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return EventAgendaDay.objects.filter(event=event).prefetch_related(
            "sessions__session_speakers__speaker",
        )

    def perform_create(self, serializer):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        serializer.save(event=event)
        _refresh_landing_after_agenda_change(event=event)


class EventAgendaDayDetailView(
    AgendaLandingRefreshMixin,
    EventContentPermissionMixin,
    generics.RetrieveUpdateDestroyAPIView,
):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventAgendaDaySerializer
    lookup_url_kwarg = "day_id"

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return EventAgendaDay.objects.filter(event=event).prefetch_related(
            "sessions__session_speakers__speaker",
        )


class EventAgendaSessionListCreateView(
    AgendaLandingRefreshMixin,
    EventContentPermissionMixin,
    generics.ListCreateAPIView,
):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventAgendaSessionSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["event"] = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return context

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        qs = EventAgendaSession.objects.filter(event=event).prefetch_related(
            "session_speakers__speaker",
        )
        day_id = self.request.query_params.get("day_id")
        if day_id:
            qs = qs.filter(day_id=day_id)
        return qs

    def perform_create(self, serializer):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        serializer.save(event=event)
        _refresh_landing_after_agenda_change(event=event)


class EventAgendaSessionDetailView(
    AgendaLandingRefreshMixin,
    EventContentPermissionMixin,
    generics.RetrieveUpdateDestroyAPIView,
):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventAgendaSessionSerializer
    lookup_url_kwarg = "session_id"

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["event"] = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return context

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return EventAgendaSession.objects.filter(event=event).prefetch_related(
            "session_speakers__speaker",
        )


class EventSessionSpeakerListCreateView(
    AgendaLandingRefreshMixin,
    EventContentPermissionMixin,
    generics.ListCreateAPIView,
):
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.request.method == "POST":
            return EventSessionSpeakerWriteSerializer
        return EventSessionSpeakerSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["event"] = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return context

    def get_session(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return get_object_or_404(
            EventAgendaSession,
            id=self.kwargs["session_id"],
            event=event,
        )

    def get_queryset(self):
        session = self.get_session()
        return EventSessionSpeaker.objects.filter(session=session).select_related(
            "speaker",
        )

    def perform_create(self, serializer):
        session = self.get_session()
        serializer.save(session=session)
        _refresh_landing_after_agenda_change(event=session.event)

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        serializer = EventSessionSpeakerSerializer(queryset, many=True)
        return Response(serializer.data)


class EventSessionSpeakerDetailView(
    AgendaLandingRefreshMixin,
    EventContentPermissionMixin,
    generics.RetrieveUpdateDestroyAPIView,
):
    permission_classes = [permissions.IsAuthenticated]
    lookup_url_kwarg = "assignment_id"

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return EventSessionSpeakerWriteSerializer
        return EventSessionSpeakerSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["event"] = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return context

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return EventSessionSpeaker.objects.filter(
            session_id=self.kwargs["session_id"],
            session__event=event,
        ).select_related("speaker")

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = EventSessionSpeakerWriteSerializer(
            instance,
            data=request.data,
            partial=partial,
            context=self.get_serializer_context(),
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        _refresh_landing_after_agenda_change(instance=instance)
        return Response(EventSessionSpeakerSerializer(instance).data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        event = _event_from_agenda_instance(instance)
        instance.delete()
        _refresh_landing_after_agenda_change(event=event)
        return Response(status=status.HTTP_204_NO_CONTENT)
