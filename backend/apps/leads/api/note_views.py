from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.response import Response

from apps.leads.models import Lead
from apps.leads.models.note import LeadNote
from apps.leads.services.lead_notes import update_lead_note_body
from common.mixins import WorkspaceModulePermissionMixin
from common.note_mentions import emit_lead_note_mentioned

from .note_serializers import LeadNoteSerializer


def _lead_for_workspace(workspace_id, lead_id):
    return get_object_or_404(Lead, id=lead_id, workspace_id=workspace_id)


class LeadNoteListCreateView(
    WorkspaceModulePermissionMixin, generics.ListCreateAPIView
):
    """GET/POST /v1/{workspace_id}/leads/{lead_id}/notes/"""

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = LeadNoteSerializer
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
        lead = _lead_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["lead_id"],
        )
        return LeadNote.objects.filter(lead=lead).select_related("created_by")

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        lead = _lead_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["lead_id"],
        )
        body = serializer.validated_data.get("body", "")
        mentions = serializer.validated_data.get("mentioned_user_ids", [])
        has_attachments = bool(request.data.get("has_attachments"))
        if not body and not mentions and not has_attachments:
            return Response(
                {"body": ["Note cannot be empty."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        note = LeadNote.objects.create(
            lead=lead,
            body=body,
            mentioned_user_ids=mentions,
            created_by=request.user,
        )
        if body:
            existing = (lead.notes or "").strip()
            if not existing:
                lead.notes = body
                lead.save(update_fields=["notes", "updated_at"])
            elif body not in existing:
                lead.notes = f"{existing}\n\n{body}"
                lead.save(update_fields=["notes", "updated_at"])

        # Exclude self-mentions
        mention_targets = [
            uid for uid in mentions if str(uid) != str(request.user.id)
        ]
        emit_lead_note_mentioned(
            workspace_id=self.kwargs["workspace_id"],
            lead=lead,
            note=note,
            actor=request.user,
            mentioned_user_ids=mention_targets,
        )
        out = self.get_serializer(note)
        return Response(out.data, status=status.HTTP_201_CREATED)


class LeadNoteDetailView(
    WorkspaceModulePermissionMixin, generics.RetrieveUpdateDestroyAPIView
):
    """GET/PATCH/DELETE /v1/{workspace_id}/leads/{lead_id}/notes/{note_id}/"""

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = LeadNoteSerializer
    lookup_url_kwarg = "note_id"
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_required_permission_action(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return "view"
        return "edit"

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["workspace_id"] = self.kwargs.get("workspace_id")
        return ctx

    def get_queryset(self):
        lead = _lead_for_workspace(
            self.kwargs["workspace_id"],
            self.kwargs["lead_id"],
        )
        return LeadNote.objects.filter(lead=lead).select_related("created_by")

    def partial_update(self, request, *args, **kwargs):
        note = self.get_object()
        serializer = self.get_serializer(note, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        body = serializer.validated_data.get("body", note.body)
        if "body" in serializer.validated_data and not (body or "").strip():
            return Response(
                {"body": ["Note cannot be empty."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if "body" in serializer.validated_data:
            update_lead_note_body(note=note, body=body)
        if "mentioned_user_ids" in serializer.validated_data:
            note.mentioned_user_ids = serializer.validated_data["mentioned_user_ids"]
            note.save(update_fields=["mentioned_user_ids", "updated_at"])
        note.refresh_from_db()
        return Response(self.get_serializer(note).data)
