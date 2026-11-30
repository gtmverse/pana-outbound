from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.response import Response

from apps.events.models import Event
from apps.events.models.note import EventNote
from common.mixins import WorkspaceModulePermissionMixin
from common.note_mentions import emit_event_note_mentioned

from .note_serializers import EventNoteSerializer


def _event_for_workspace(workspace_id, event_id):
    return get_object_or_404(Event, id=event_id, workspace_id=workspace_id)


class EventNoteListCreateView(
    WorkspaceModulePermissionMixin, generics.ListCreateAPIView
):
    """GET/POST /v1/{workspace_id}/events/{event_id}/notes/"""

    permission_module = "event"
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventNoteSerializer
    pagination_class = None

    def get_required_permission_action(self):
        if self.request.method == "POST":
            return "edit"
        return super().get_required_permission_action()

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["workspace_id"] = self.kwargs.get("workspace_id")
        return ctx

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return EventNote.objects.filter(event=event).select_related("created_by")

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        body = serializer.validated_data.get("body", "")
        mentions = serializer.validated_data.get("mentioned_user_ids", [])
        has_attachments = bool(request.data.get("has_attachments"))
        if not body and not mentions and not has_attachments:
            return Response(
                {"body": ["Note cannot be empty."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        note = EventNote.objects.create(
            event=event,
            body=body,
            mentioned_user_ids=mentions,
            created_by=request.user,
        )
        mention_targets = [
            uid for uid in mentions if str(uid) != str(request.user.id)
        ]
        emit_event_note_mentioned(
            workspace_id=self.kwargs["workspace_id"],
            event=event,
            note=note,
            actor=request.user,
            mentioned_user_ids=mention_targets,
        )
        out = self.get_serializer(note)
        return Response(out.data, status=status.HTTP_201_CREATED)


class EventNoteDetailView(
    WorkspaceModulePermissionMixin, generics.DestroyAPIView
):
    """DELETE /v1/{workspace_id}/events/{event_id}/notes/{note_id}/"""

    permission_module = "event"
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventNoteSerializer
    lookup_url_kwarg = "note_id"

    def get_required_permission_action(self):
        return "edit"

    def get_queryset(self):
        event = _event_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["event_id"],
        )
        return EventNote.objects.filter(event=event).select_related("created_by")
