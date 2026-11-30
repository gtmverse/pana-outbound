from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.objective import EventKeyResult, EventObjective
from apps.events.services.goals_sync import ensure_category_for_objective
from apps.workspaces.models import Workspace, WorkspaceMembership
from common.mixins import EventContentPermissionMixin

from .objective_serializers import (
    EventKeyResultSerializer,
    EventKeyResultWriteSerializer,
    EventObjectiveDetailSerializer,
    EventObjectiveSerializer,
    EventObjectiveWriteSerializer,
)


def _workspace_objectives_queryset(workspace_id):
    return (
        EventObjective.objects.filter(
            Q(workspace_id=workspace_id)
            | Q(is_system_default=True, workspace__isnull=True),
            is_active=True,
        )
        .select_related("created_by")
        .prefetch_related("key_results")
        .order_by("-is_system_default", "sort_order", "name")
    )


class EventObjectiveListCreateView(EventContentPermissionMixin, generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.request.method == "POST":
            return EventObjectiveWriteSerializer
        return EventObjectiveSerializer

    def get_queryset(self):
        return _workspace_objectives_queryset(self.kwargs["workspace_id"])

    def perform_create(self, serializer):
        workspace = get_object_or_404(Workspace, id=self.kwargs["workspace_id"])
        membership = WorkspaceMembership.objects.filter(
            user=self.request.user,
            workspace=workspace,
            is_active=True,
        ).first()
        if not membership:
            raise ValidationError({"workspace_id": "You are not a member of this workspace"})

        objective = serializer.save(
            workspace=workspace,
            created_by=self.request.user,
            is_system_default=False,
        )
        ensure_category_for_objective(objective, created_by=self.request.user)
        self.created_objective = objective

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        output = EventObjectiveSerializer(
            self.created_objective,
            context=self.get_serializer_context(),
        )
        headers = self.get_success_headers(output.data)
        return Response(output.data, status=status.HTTP_201_CREATED, headers=headers)


class EventObjectiveDetailView(EventContentPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticated]
    lookup_url_kwarg = "objective_id"
    serializer_class = EventObjectiveDetailSerializer

    def get_queryset(self):
        return _workspace_objectives_queryset(self.kwargs["workspace_id"])

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return EventObjectiveWriteSerializer
        return EventObjectiveDetailSerializer

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        if instance.is_system_default:
            raise ValidationError("Default objectives cannot be edited.")
        serializer = EventObjectiveWriteSerializer(
            instance,
            data=request.data,
            partial=partial,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            EventObjectiveDetailSerializer(instance, context=self.get_serializer_context()).data
        )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.is_system_default:
            raise ValidationError("Default objectives cannot be deleted.")
        instance.is_active = False
        instance.save(update_fields=["is_active", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class EventKeyResultListCreateView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _objective(self, workspace_id, objective_id):
        return get_object_or_404(
            _workspace_objectives_queryset(workspace_id),
            id=objective_id,
        )

    def get(self, request, workspace_id, objective_id):
        objective = self._objective(workspace_id, objective_id)
        key_results = objective.key_results.filter(is_active=True).order_by(
            "sort_order", "name"
        )
        return Response(EventKeyResultSerializer(key_results, many=True).data)

    def post(self, request, workspace_id, objective_id):
        objective = self._objective(workspace_id, objective_id)
        if objective.is_system_default:
            raise ValidationError("Cannot add key results to default objectives.")
        serializer = EventKeyResultWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        kr = serializer.save(objective=objective, is_system_default=False)
        return Response(
            EventKeyResultSerializer(kr).data,
            status=status.HTTP_201_CREATED,
        )


class EventKeyResultDetailView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _key_result(self, workspace_id, objective_id, key_result_id):
        objective = get_object_or_404(
            _workspace_objectives_queryset(workspace_id),
            id=objective_id,
        )
        return get_object_or_404(
            EventKeyResult.objects.filter(objective=objective, is_active=True),
            id=key_result_id,
        )

    def patch(self, request, workspace_id, objective_id, key_result_id):
        kr = self._key_result(workspace_id, objective_id, key_result_id)
        if kr.is_system_default:
            raise ValidationError("Default key results cannot be edited.")
        serializer = EventKeyResultWriteSerializer(kr, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(EventKeyResultSerializer(kr).data)

    def delete(self, request, workspace_id, objective_id, key_result_id):
        kr = self._key_result(workspace_id, objective_id, key_result_id)
        if kr.is_system_default:
            raise ValidationError("Default key results cannot be deleted.")
        kr.is_active = False
        kr.save(update_fields=["is_active", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)
