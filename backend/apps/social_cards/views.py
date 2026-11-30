import logging

from django.conf import settings
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from django_ratelimit.core import is_ratelimited

from common.llm_json import ai_status_payload
from common.mixins import WorkspaceModulePermissionMixin
from apps.events.models import Event

from .models import EventSocialCard
from .serializers import (
    EventSocialCardSerializer,
    SocialCardGenerateSerializer,
    SocialCardRefineSerializer,
)
from .services.social_card_generator import (
    generate_from_prompt,
    is_ai_available,
    refine_from_prompt,
)

logger = logging.getLogger(__name__)


class EventSocialCardPermissionMixin(WorkspaceModulePermissionMixin):
    permission_scope_module = 'assets'


def _django_request(request):
    return getattr(request, "_request", request)


def _social_card_rate_limited(request, *, group: str, rate: str) -> bool:
    try:
        return is_ratelimited(
            request=_django_request(request),
            group=group,
            key="user",
            rate=rate,
            method="POST",
            increment=True,
        )
    except Exception:
        if not settings.DEBUG:
            logger.error('Social card rate limit check failed; rejecting request')
            return True
        logger.warning('Social card rate limit check failed', exc_info=True)
        return False


def _rate_limit_response(action: str) -> Response:
    return Response(
        {"detail": f"Too many {action} requests. Please wait and try again later."},
        status=status.HTTP_429_TOO_MANY_REQUESTS,
    )


def _event_for_workspace(workspace_id, event_id):
    return get_object_or_404(Event, id=event_id, workspace_id=workspace_id)


class SocialCardAiStatusView(EventSocialCardPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        return Response(ai_status_payload())


class EventSocialCardListCreateView(EventSocialCardPermissionMixin, generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventSocialCardSerializer

    def get_queryset(self):
        return EventSocialCard.objects.filter(
            event_id=self.kwargs["event_id"],
            event__workspace_id=self.kwargs["workspace_id"],
        )

    def perform_create(self, serializer):
        event = _event_for_workspace(self.kwargs["workspace_id"], self.kwargs["event_id"])
        serializer.save(
            event=event,
            created_by=self.request.user if self.request.user.is_authenticated else None,
        )


class EventSocialCardDetailView(EventSocialCardPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventSocialCardSerializer

    def get_queryset(self):
        return EventSocialCard.objects.filter(
            event_id=self.kwargs["event_id"],
            event__workspace_id=self.kwargs["workspace_id"],
        )


class EventSocialCardStatusView(EventSocialCardPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id, pk):
        card = get_object_or_404(
            EventSocialCard,
            pk=pk,
            event_id=event_id,
            event__workspace_id=workspace_id,
        )
        composition = card.composition if isinstance(card.composition, dict) else {}
        pending = composition.get("image_requests") or []
        assets = composition.get("assets") or {}
        if card.status == "generating_images":
            return Response(
                {
                    "status": card.status,
                    "assets_ready": len(assets),
                    "assets_total": len(pending) + len(assets),
                    "error_message": card.error_message or "",
                }
            )
        if card.status == "error":
            return Response(
                {
                    "status": card.status,
                    "error_message": card.error_message or "Image generation failed",
                },
                status=status.HTTP_200_OK,
            )
        return Response(
            {
                "status": card.status or "ready",
                "card": EventSocialCardSerializer(card).data,
            }
        )


class EventSocialCardGenerateView(EventSocialCardPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'create'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, event_id):
        rate = "200/h" if settings.DEBUG else "60/h"
        if _social_card_rate_limited(request, group="social_card_generate", rate=rate):
            return _rate_limit_response("card generation")

        if not is_ai_available():
            return Response(
                {"detail": "AI social card generation is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        serializer = SocialCardGenerateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        event = _event_for_workspace(workspace_id, event_id)
        provider = serializer.validated_data.get("provider") or None
        try:
            card = generate_from_prompt(
                event=event,
                prompt=serializer.validated_data["prompt"],
                provider=provider,
                created_by=request.user,
                export_size=serializer.validated_data.get("export_size") or "1080x1080",
            )
        except RuntimeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except Exception:
            logger.exception("Social card generation failed event=%s", event_id)
            return Response(
                {"detail": "Generation failed. Try again."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response(EventSocialCardSerializer(card).data, status=status.HTTP_201_CREATED)


class EventSocialCardRefineView(EventSocialCardPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, event_id, pk):
        rate = "300/h" if settings.DEBUG else "120/h"
        if _social_card_rate_limited(request, group="social_card_refine", rate=rate):
            return _rate_limit_response("card refine")

        if not is_ai_available():
            return Response(
                {"detail": "AI is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        serializer = SocialCardRefineSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        card = get_object_or_404(
            EventSocialCard,
            pk=pk,
            event_id=event_id,
            event__workspace_id=workspace_id,
        )
        provider = serializer.validated_data.get("provider") or None
        try:
            card = refine_from_prompt(
                card=card,
                prompt=serializer.validated_data["prompt"],
                provider=provider,
            )
        except RuntimeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except Exception:
            logger.exception("Social card refine failed card=%s", pk)
            return Response(
                {"detail": "Refine failed. Try again."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response(EventSocialCardSerializer(card).data)
