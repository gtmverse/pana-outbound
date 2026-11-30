"""Reusable list/create/destroy views for chat-style module notes."""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, serializers, status
from rest_framework.response import Response

from apps.events.services.event_activity import serialize_activity_actor
from common.mixins import WorkspaceModulePermissionMixin
from common.note_mentions import (
    normalize_mentioned_user_ids,
    serialize_mentioned_users,
    serialize_note_attachments,
)


def build_note_serializer(*, note_model, parent_field: str, attachment_module: str):
    class ModuleNoteSerializer(serializers.ModelSerializer):
        created_by_name = serializers.SerializerMethodField()
        created_by_email = serializers.SerializerMethodField()
        created_by_avatar_url = serializers.SerializerMethodField()
        created_by_id = serializers.UUIDField(
            source="created_by.id",
            read_only=True,
            allow_null=True,
        )
        mentioned_user_ids = serializers.ListField(
            child=serializers.UUIDField(),
            required=False,
            allow_empty=True,
        )
        mentioned_users = serializers.SerializerMethodField()
        attachments = serializers.SerializerMethodField()

        class Meta:
            model = note_model
            fields = [
                "id",
                parent_field,
                "body",
                "mentioned_user_ids",
                "mentioned_users",
                "attachments",
                "created_by_id",
                "created_by_name",
                "created_by_email",
                "created_by_avatar_url",
                "created_at",
                "updated_at",
            ]
            read_only_fields = [
                "id",
                parent_field,
                "mentioned_users",
                "attachments",
                "created_by_id",
                "created_by_name",
                "created_by_email",
                "created_by_avatar_url",
                "created_at",
                "updated_at",
            ]

        def _actor(self, obj):
            cached = getattr(obj, "_actor_cache", None)
            if cached is not None:
                return cached
            actor = serialize_activity_actor(obj.created_by)
            obj._actor_cache = actor
            return actor

        def get_created_by_name(self, obj):
            return self._actor(obj)["name"]

        def get_created_by_email(self, obj):
            return self._actor(obj)["email"]

        def get_created_by_avatar_url(self, obj):
            return self._actor(obj)["avatar_url"]

        def get_mentioned_users(self, obj):
            return serialize_mentioned_users(obj.mentioned_user_ids or [])

        def get_attachments(self, obj):
            return serialize_note_attachments(
                module=attachment_module,
                note_id=obj.id,
            )

        def validate_body(self, value):
            return (value or "").strip()

        def validate_mentioned_user_ids(self, value):
            workspace_id = self.context.get("workspace_id")
            if not workspace_id:
                return [str(v) for v in (value or [])]
            try:
                return normalize_mentioned_user_ids(value, workspace_id=workspace_id)
            except ValueError as exc:
                raise serializers.ValidationError(str(exc)) from exc

    ModuleNoteSerializer.__name__ = f"{note_model.__name__}Serializer"
    return ModuleNoteSerializer


class ModuleNoteListCreateView(WorkspaceModulePermissionMixin, generics.ListCreateAPIView):
    """
    Subclass and set:
      permission_module, note_model, parent_model, parent_kwarg,
      parent_fk_name, attachment_module, emit_mentions
    """

    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None
    note_model = None
    parent_model = None
    parent_kwarg = None
    parent_fk_name = None
    attachment_module = None
    emit_mentions = None
    emit_parent_kwarg = "parent"
    sync_legacy_notes = None  # optional callable(parent, body)

    def get_required_permission_action(self):
        if self.request.method == "POST":
            return "edit"
        return super().get_required_permission_action()

    def get_serializer_class(self):
        return build_note_serializer(
            note_model=self.note_model,
            parent_field=self.parent_fk_name,
            attachment_module=self.attachment_module,
        )

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["workspace_id"] = self.kwargs.get("workspace_id")
        return ctx

    def _parent(self):
        return get_object_or_404(
            self.parent_model,
            id=self.kwargs[self.parent_kwarg],
            workspace_id=self.kwargs["workspace_id"],
        )

    def get_queryset(self):
        parent = self._parent()
        return self.note_model.objects.filter(
            **{self.parent_fk_name: parent}
        ).select_related("created_by")

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        parent = self._parent()
        body = serializer.validated_data.get("body", "")
        mentions = serializer.validated_data.get("mentioned_user_ids", [])
        has_attachments = bool(request.data.get("has_attachments"))
        if not body and not mentions and not has_attachments:
            return Response(
                {"body": ["Note cannot be empty."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        note = self.note_model.objects.create(
            **{
                self.parent_fk_name: parent,
                "body": body,
                "mentioned_user_ids": mentions,
                "created_by": request.user,
            }
        )
        if body and callable(self.sync_legacy_notes):
            self.sync_legacy_notes(parent, body)

        mention_targets = [
            uid for uid in mentions if str(uid) != str(request.user.id)
        ]
        if callable(self.emit_mentions) and mention_targets:
            self.emit_mentions(
                workspace_id=self.kwargs["workspace_id"],
                note=note,
                actor=request.user,
                mentioned_user_ids=mention_targets,
                **{self.emit_parent_kwarg: parent},
            )

        out = self.get_serializer(note)
        return Response(out.data, status=status.HTTP_201_CREATED)


class ModuleNoteDetailView(WorkspaceModulePermissionMixin, generics.DestroyAPIView):
    permission_classes = [permissions.IsAuthenticated]
    note_model = None
    parent_model = None
    parent_kwarg = None
    parent_fk_name = None
    attachment_module = None
    lookup_url_kwarg = "note_id"

    def get_required_permission_action(self):
        return "edit"

    def get_serializer_class(self):
        return build_note_serializer(
            note_model=self.note_model,
            parent_field=self.parent_fk_name,
            attachment_module=self.attachment_module,
        )

    def _parent(self):
        return get_object_or_404(
            self.parent_model,
            id=self.kwargs[self.parent_kwarg],
            workspace_id=self.kwargs["workspace_id"],
        )

    def get_queryset(self):
        parent = self._parent()
        return self.note_model.objects.filter(
            **{self.parent_fk_name: parent}
        ).select_related("created_by")
