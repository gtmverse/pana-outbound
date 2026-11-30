import logging

from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from common.decorators import safe_ratelimit
from common.mixins import EventContentPermissionMixin, WorkspaceMemberMixin
from apps.landing_pages.models import LandingPage
from apps.workspaces.models import Workspace

from ..services.landing_templates import list_builtin_templates
from .serializers import (
    LandingGenerateFromPromptSerializer,
    LandingPageSerializer,
    LandingRefineFromPromptSerializer,
)

logger = logging.getLogger(__name__)


class LandingPageListCreateView(EventContentPermissionMixin, generics.ListCreateAPIView):
    serializer_class = LandingPageSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        workspace = get_object_or_404(Workspace, id=self.kwargs["workspace_id"])
        from apps.landing_pages.services import (
            ensure_workspace_default_landing_page,
            ensure_workspace_event_owned_landing_pages,
        )

        ensure_workspace_default_landing_page(workspace)
        ensure_workspace_event_owned_landing_pages(workspace)
        qs = LandingPage.objects.filter(workspace_id=workspace.id).select_related("event")
        scope = str(self.request.query_params.get("scope") or "").strip().lower()
        if scope == "templates":
            qs = qs.filter(event__isnull=True)
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["workspace"] = get_object_or_404(
            Workspace, id=self.kwargs["workspace_id"]
        )
        return ctx

    def perform_create(self, serializer):
        workspace = get_object_or_404(Workspace, id=self.kwargs["workspace_id"])
        vd = serializer.validated_data
        obj = serializer.save(
            workspace=workspace,
            created_by=self.request.user if self.request.user.is_authenticated else None,
        )
        if vd.get("is_default"):
            LandingPage.objects.filter(workspace=workspace, is_default=True).exclude(
                pk=obj.pk
            ).update(is_default=False)


class LandingPageDetailView(EventContentPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    serializer_class = LandingPageSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return LandingPage.objects.filter(
            workspace_id=self.kwargs["workspace_id"],
        )

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["workspace"] = get_object_or_404(
            Workspace, id=self.kwargs["workspace_id"]
        )
        return ctx

    def get_object(self):
        return get_object_or_404(
            LandingPage,
            id=self.kwargs["pk"],
            workspace_id=self.kwargs["workspace_id"],
        )


class LandingAiStatusView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        from ..services.landing_generator import is_ai_available

        return Response({"available": is_ai_available()})


class BuiltinLandingTemplatesView(WorkspaceMemberMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        return Response({"templates": list_builtin_templates()})


@method_decorator(safe_ratelimit(key="user", rate="10/h", method="POST"), name="dispatch")
class LandingGenerateFromPromptView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        from ..services.landing_generator import generate_landing_from_prompt, is_ai_available

        if not is_ai_available():
            return Response(
                {"detail": "AI landing page generation is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        serializer = LandingGenerateFromPromptSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        workspace = get_object_or_404(Workspace, id=workspace_id)

        try:
            landing_page = generate_landing_from_prompt(
                workspace=workspace,
                prompt=serializer.validated_data["prompt"],
                is_default=serializer.validated_data.get("is_default", False),
                created_by=request.user,
            )
        except RuntimeError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except Exception:
            logger.exception("Landing AI generation failed for workspace %s", workspace_id)
            return Response(
                {"detail": "Could not generate landing page. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(LandingPageSerializer(landing_page).data, status=status.HTTP_201_CREATED)


@method_decorator(safe_ratelimit(key="user", rate="30/h", method="POST"), name="dispatch")
class LandingRefineFromPromptView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        from ..services.landing_generator import is_ai_available, refine_landing_page_from_prompt
        from ..services.landing_ai_chat import append_chat_message

        if not is_ai_available():
            return Response(
                {"detail": "AI landing page editing is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        landing_page = get_object_or_404(LandingPage, id=pk, workspace_id=workspace_id)
        serializer = LandingRefineFromPromptSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        prompt = serializer.validated_data["prompt"]

        append_chat_message(landing_page, "user", prompt)
        landing_page.refresh_from_db()

        try:
            updated = refine_landing_page_from_prompt(landing_page=landing_page, prompt=prompt)
            assistant_text = (
                "Done — I updated the landing page. Review the canvas and save when ready."
            )
            messages = append_chat_message(updated, "assistant", assistant_text)
        except ValueError as exc:
            messages = append_chat_message(landing_page, "assistant", str(exc))
            return Response(
                {"detail": str(exc), "messages": messages},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except RuntimeError as exc:
            messages = append_chat_message(landing_page, "assistant", str(exc))
            return Response(
                {"detail": str(exc), "messages": messages},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except Exception:
            logger.exception("Landing AI refine failed for landing page %s", pk)
            err = "Could not apply AI changes. Please try again."
            messages = append_chat_message(landing_page, "assistant", err)
            return Response(
                {"detail": err, "messages": messages},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            {
                "landing_page": LandingPageSerializer(updated).data,
                "messages": messages,
            }
        )


class LandingAiChatView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        from ..services.landing_ai_chat import get_chat_history

        landing_page = get_object_or_404(LandingPage, id=pk, workspace_id=workspace_id)
        messages = get_chat_history(landing_page, seed_welcome=True)
        return Response({"messages": messages})
