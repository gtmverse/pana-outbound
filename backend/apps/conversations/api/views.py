from django.db import transaction
from django.db.models import Q
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from apps.billing.entitlements import PlanGateError
from apps.conversations.models import Conversation
from apps.conversations.services import card_image, voice_notes
from apps.conversations.services.lead_create import merged_fields, possible_matches, suggested_fields
from apps.conversations.services.lead_link import LeadAlreadyLinked, LeadUpdateFailed, link_lead, may_link_lead
from apps.conversations.services.lead_sync import preview_lead_fields
from apps.conversations.services.sessions import (
    PERMISSION_SCOPE,
    ConversationAccessError,
    ensure_can_record,
    is_abandoned,
)
from apps.conversations.services.speaker_naming import SOURCE_PERSON, rename_speakers
from apps.workspaces.models import Workspace
from common.mixins import WorkspaceModulePermissionMixin
from common.permissions_service import get_membership

from .serializers import (
    CardImageConfirmSerializer,
    CardImagePresignSerializer,
    CardScanSerializer,
    ConversationDetailSerializer,
    ConversationLeadSerializer,
    ConversationListSerializer,
    ConversationSpeakersSerializer,
    VoiceNoteUploadSerializer,
)


def _conversations(workspace_id):
    return Conversation.objects.filter(workspace_id=workspace_id).select_related(
        "created_by", "event", "lead", "lead__event",
    )


class ConversationViewMixin(WorkspaceModulePermissionMixin):
    """Shared by the conversation views: the leads permission and the user's role for can_link_lead."""

    permission_scope_module = PERMISSION_SCOPE
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_context(self):
        membership = get_membership(self.request.user, self.kwargs["workspace_id"])
        return {**super().get_serializer_context(), "workspace_role": membership.role if membership else None}


class ConversationListView(ConversationViewMixin, generics.ListAPIView):
    """
    GET /v1/{workspace_id}/conversations/  (voice notes too; see "mode"), newest first.

    ?lead=none   only conversations not linked to a lead
    ?search=...  title, the lead's name or company, the summary, or the name / company the visitor
                 said (case-insensitive)
    """

    serializer_class = ConversationListSerializer

    def get_queryset(self):
        # A voice note whose audio never arrived is not a recording yet.
        queryset = _conversations(self.kwargs["workspace_id"]).exclude(status=Conversation.Status.AWAITING_UPLOAD)
        params = self.request.query_params
        if params.get("lead") == "none":
            queryset = queryset.filter(lead__isnull=True)
        search = (params.get("search") or "").strip()
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search)
                | Q(lead__first_name__icontains=search)
                | Q(lead__last_name__icontains=search)
                | Q(lead__display_name__icontains=search)
                | Q(lead__company__icontains=search)
                | Q(analysis__summary__icontains=search)
                | Q(analysis__contact_details__name__icontains=search)
                | Q(analysis__contact_details__company__icontains=search)
            )
        return queryset


class ConversationDetailView(ConversationViewMixin, generics.RetrieveDestroyAPIView):
    """
    GET    /v1/{workspace_id}/conversations/{conversation_id}/ (poll it while live or processing)
    DELETE /v1/{workspace_id}/conversations/{conversation_id}/ ("Discard" on the notetaker page)

    Delete: whoever recorded it, or an admin or event manager; 409 while live (the socket still
    writes to it). A recording still processing may go: the post-session task stops when its row
    is gone and still deletes Soniox's copy. What was already written to a linked lead stays.
    """

    serializer_class = ConversationDetailSerializer
    lookup_url_kwarg = "conversation_id"

    def get_queryset(self):
        return _conversations(self.kwargs["workspace_id"]).prefetch_related("segments")

    def get_required_permission_action(self):
        # Discarding a recording is not deleting a lead: it takes what recording took.
        return "create" if self.request.method == "DELETE" else super().get_required_permission_action()

    def destroy(self, request, *args, **kwargs):
        conversation = self.get_object()
        # Same people who may link a lead may discard the recording.
        if not may_link_lead(request.user, conversation, self.get_serializer_context()["workspace_role"]):
            raise PermissionDenied("Only whoever recorded this conversation, an admin or an event manager can delete it.")
        # A "live" row nothing has touched for a while has no socket behind it: let it go.
        if conversation.status == Conversation.Status.LIVE and not is_abandoned(conversation):
            return Response(
                {"detail": "This recording is still in progress. Stop it first.", "code": "live"},
                status=status.HTTP_409_CONFLICT,
            )
        card_image.delete_card(conversation)
        conversation.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ConversationSpeakersView(ConversationViewMixin, generics.GenericAPIView):
    """
    PATCH /v1/{workspace_id}/conversations/{conversation_id}/speakers/

    Rename or swap speakers ("Person 1" is only the first voice heard, not a known person).
    Updates speaker_names and re-applies the names to every segment.
    """

    serializer_class = ConversationSpeakersSerializer
    lookup_url_kwarg = "conversation_id"

    def get_queryset(self):
        return _conversations(self.kwargs["workspace_id"])

    def patch(self, request, *args, **kwargs):
        conversation = self.get_object()
        if conversation.status in (Conversation.Status.LIVE, Conversation.Status.PROCESSING):
            # The post-session pass rewrites speakers; renaming now would be lost.
            return Response(
                {"detail": "Speakers can be renamed once the conversation has finished processing."},
                status=status.HTTP_409_CONFLICT,
            )
        serializer = self.get_serializer(data=request.data, context={
            **self.get_serializer_context(), "conversation": conversation,
        })
        serializer.is_valid(raise_exception=True)
        speaker_names = serializer.validated_data["speaker_names"]

        with transaction.atomic():
            # A label a person names (or swaps) is theirs: the AI never renames it again.
            meta = {label: dict(value) for label, value in (conversation.speaker_meta or {}).items()}
            for label, name in speaker_names.items():
                if (conversation.speaker_names or {}).get(label) != name:
                    meta[label] = {"source": SOURCE_PERSON, "role": (meta.get(label) or {}).get("role"), "recorder": False}
            rename_speakers(conversation, speaker_names)
            conversation.speaker_meta = meta
            conversation.save(update_fields=["speaker_names", "speaker_meta", "analysis", "updated_at"])

        conversation = self.get_queryset().prefetch_related("segments").get(id=conversation.id)
        return Response(ConversationDetailSerializer(conversation, context=self.get_serializer_context()).data)


class ConversationLeadView(ConversationViewMixin, generics.GenericAPIView):
    """
    GET   /v1/{workspace_id}/conversations/{conversation_id}/lead/?lead_id=<uuid>
    PATCH /v1/{workspace_id}/conversations/{conversation_id}/lead/  {"lead_id": "<uuid>"}

    GET previews what linking to that lead would do with each field, writing nothing
    (lead_sync.preview_lead_fields): 409 "processing" until the analysis is done. PATCH links the
    conversation to a lead in the same workspace, once (services/lead_link.py). Whoever recorded
    it, or an admin or event manager, may do either. 400 lead not in this workspace, 403 not
    allowed, 409 already linked, 503 the lead update failed (nothing was changed).
    """

    serializer_class = ConversationLeadSerializer
    lookup_url_kwarg = "conversation_id"

    def get_queryset(self):
        return _conversations(self.kwargs["workspace_id"])

    def _allowed(self, request, data):
        """(conversation, the validated lead) for a user who may link it."""
        conversation = self.get_object()
        context = self.get_serializer_context()
        if not may_link_lead(request.user, conversation, context["workspace_role"]):
            raise PermissionDenied("Only whoever recorded this conversation, an admin or an event manager can link it.")
        serializer = self.get_serializer(data=data, context={**context, "workspace_id": self.kwargs["workspace_id"]})
        serializer.is_valid(raise_exception=True)
        return conversation, serializer.validated_data["lead_id"]

    def get(self, request, *args, **kwargs):
        conversation, lead = self._allowed(request, {"lead_id": request.query_params.get("lead_id")})
        if conversation.status in (Conversation.Status.LIVE, Conversation.Status.PROCESSING):
            return Response(
                {"detail": "The conversation is still being processed. Try again in a moment.", "code": "processing"},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(preview_lead_fields(conversation, lead))

    def patch(self, request, *args, **kwargs):
        conversation, lead = self._allowed(request, request.data)
        context = self.get_serializer_context()
        try:
            link_lead(conversation.id, lead)
        except LeadAlreadyLinked:
            return Response(
                {"detail": "This conversation is already linked to a lead.", "code": "already_linked"},
                status=status.HTTP_409_CONFLICT,
            )
        except LeadUpdateFailed:
            return Response(
                {"detail": "The lead could not be updated, so nothing was linked. Try again.", "code": "lead_update_failed"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        conversation = self.get_queryset().prefetch_related("segments").get(id=conversation.id)
        return Response(ConversationDetailSerializer(conversation, context=context).data)


class ConversationCreateLeadView(ConversationViewMixin, generics.GenericAPIView):
    """
    GET /v1/{workspace_id}/conversations/{conversation_id}/create-lead/

    The new-lead form's starting values (every lead_create.FORM_FIELDS key, from what the visitor
    said) and "possible_matches": leads that already have the email or phone the visitor said.
    Nothing is created here: the lead is saved through the lead API, POST /leads/ with source
    "conversation" and source_id = this conversation (lead_create.conversation_for_new_lead).
    """

    lookup_url_kwarg = "conversation_id"

    def get_queryset(self):
        return _conversations(self.kwargs["workspace_id"])

    def _allowed_conversation(self, request):
        conversation = self.get_object()
        if not may_link_lead(request.user, conversation, self.get_serializer_context()["workspace_role"]):
            raise PermissionDenied("Only whoever recorded this conversation, an admin or an event manager can add its lead.")
        return conversation

    def get(self, request, *args, **kwargs):
        conversation = self._allowed_conversation(request)
        fields = suggested_fields(conversation)
        matches = possible_matches(conversation, fields)
        card_fields = (conversation.card_scan or {}).get("fields")
        if card_fields:
            # The card often has the email or phone the visitor never said aloud: match on it too.
            seen = {match["id"] for match in matches}
            matches += [m for m in possible_matches(conversation, card_fields) if m["id"] not in seen]
        # card_fields: the stored card scan (null until POST card-scan/), for the phone to compare.
        # merged_fields: voice + card in one form (card wins for what it prints, no phone or email lost).
        return Response({
            **fields,
            "possible_matches": matches,
            "card_fields": card_fields or None,
            "merged_fields": merged_fields(fields, card_fields) if card_fields else None,
        })


class ConversationCardView(ConversationViewMixin, generics.GenericAPIView):
    """
    The visitor's business card for this conversation (services/card_image.py). Whoever recorded
    the conversation, or an admin or event manager, may use all of these.

    GET  .../card-image/            {uploaded, scanned, attached, url, url_expires_in}: url is signed and expires
    POST .../card-image/presign/    {content_type, filename?} -> {upload_url, s3_key, ...}: PUT the image there
    POST .../card-image/confirm/    {s3_key}: checks the upload and keeps it (replaces an earlier card);
                                    if the conversation already has its lead, the card joins the lead's assets
    POST .../card-scan/             {refresh?} -> {fields, method, confidence, cached}: reads the card,
                                    saves nothing on the lead; the first result is cached (no second charge)
    409 no_card_image (scan before upload), 403 plan limit, 503 storage unavailable.
    """

    lookup_url_kwarg = "conversation_id"

    def get_queryset(self):
        return _conversations(self.kwargs["workspace_id"])

    def get_required_permission_action(self):
        return "read" if self.request.method == "GET" else "create"

    def _allowed_conversation(self, request):
        conversation = self.get_object()
        if not may_link_lead(request.user, conversation, self.get_serializer_context()["workspace_role"]):
            raise PermissionDenied("Only whoever recorded this conversation, an admin or an event manager can add its card.")
        return conversation

    def get(self, request, *args, **kwargs):
        conversation = self._allowed_conversation(request)
        return Response({
            **card_image.summary(conversation),
            "url": card_image.view_url(conversation),
            "url_expires_in": card_image.VIEW_LINK_SECONDS,
        })


class ConversationCardPresignView(ConversationCardView):
    serializer_class = CardImagePresignSerializer

    def post(self, request, *args, **kwargs):
        conversation = self._allowed_conversation(request)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(card_image.presign_upload(conversation, **serializer.validated_data))


class ConversationCardConfirmView(ConversationCardView):
    serializer_class = CardImageConfirmSerializer

    def post(self, request, *args, **kwargs):
        conversation = self._allowed_conversation(request)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        conversation = card_image.confirm_upload(conversation, serializer.validated_data["s3_key"])
        return Response(card_image.summary(conversation), status=status.HTTP_201_CREATED)


class ConversationCardScanView(ConversationCardView):
    serializer_class = CardScanSerializer

    def post(self, request, *args, **kwargs):
        conversation = self._allowed_conversation(request)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = card_image.scan(conversation, request.user, refresh=serializer.validated_data["refresh"])
        except PlanGateError as exc:
            return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)
        return Response(result)


class VoiceNoteUploadView(WorkspaceModulePermissionMixin, generics.GenericAPIView):
    """
    POST /v1/{workspace_id}/voice-notes/upload/  (multipart; docs/ai-notetaker.md (A3))

    One call per recording: the audio goes straight to the speech-to-text provider, nothing is
    stored here. 202 = accepted now, 200 = accepted earlier (a retry with the same client_uuid).
    Then poll conversations/{conversation_id}/.
    """

    permission_scope_module = PERMISSION_SCOPE
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    serializer_class = VoiceNoteUploadSerializer

    def post(self, request, *args, **kwargs):
        workspace = Workspace.objects.filter(id=kwargs["workspace_id"]).first()
        try:
            ensure_can_record(request.user, workspace)  # same rule as ws/voice/, including the team plan
        except ConversationAccessError as exc:
            raise PermissionDenied(str(exc))
        serializer = self.get_serializer(
            data=request.data, context={**self.get_serializer_context(), "workspace_id": workspace.id},
        )
        audio = request.FILES.get("audio")
        try:
            serializer.is_valid(raise_exception=True)
            data = serializer.validated_data
            conversation, accepted_now = voice_notes.receive_voice_note(
                user=request.user,
                workspace=workspace,
                lead=data["lead_id"],
                client_uuid=data["client_uuid"],
                recorded_at=data["recorded_at"],
                timezone_name=data.get("timezone", ""),
                duration_seconds=data["duration_seconds"],
                data=data["audio"].read(),
                filename=data["audio"].name or "",
            )
        except voice_notes.VoiceNoteError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=exc.status)
        finally:
            if audio is not None:
                audio.close()  # a large upload is spooled to a temp file: closing deletes it
        return Response(
            {
                "conversation_id": str(conversation.id),
                "client_uuid": str(conversation.client_uuid),
                "status": conversation.status,
                "duration_seconds": conversation.duration_seconds,
            },
            status=status.HTTP_202_ACCEPTED if accepted_now else status.HTTP_200_OK,
        )
