from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models import Event
from apps.leads.serializers.lead_serializer import LeadSerializer
from apps.pre_event_signals.models import ProspectSuggestion
from apps.pre_event_signals.services.prospect_suggestions import (
    DEFAULT_MAX_RESULTS,
    MAX_RESULTS_LIMIT,
    SuggestionError,
    convert_suggestion_to_lead,
    dismiss_suggestion,
    refresh_nearby_suggestions,
    unlock_suggestion,
)
from common.mixins import EventContentPermissionMixin, WorkspaceModulePermissionMixin


class ProspectSuggestionSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    lead_slug = serializers.SerializerMethodField()

    class Meta:
        model = ProspectSuggestion
        fields = [
            "id",
            "source",
            "status",
            "search_scope",
            "display_name",
            "first_name",
            "last_name_hint",
            "full_name",
            "title",
            "company",
            "has_email",
            "has_direct_phone",
            "email",
            "phone",
            "linkedin_url",
            "photo_url",
            "city",
            "country",
            "icp_score",
            "icp_score_breakdown",
            "lead",
            "lead_slug",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_lead_slug(self, obj) -> str:
        return (obj.lead.slug or "") if obj.lead_id and obj.lead else ""


class RefreshSuggestionsSerializer(serializers.Serializer):
    max_results = serializers.IntegerField(
        required=False,
        min_value=1,
        max_value=MAX_RESULTS_LIMIT,
        default=DEFAULT_MAX_RESULTS,
    )


def _get_event(workspace_id, event_id):
    return get_object_or_404(
        Event.objects.select_related("workspace"), id=event_id, workspace_id=workspace_id
    )


def _get_suggestion(event, suggestion_id):
    return get_object_or_404(
        ProspectSuggestion.objects.select_related("lead"), id=suggestion_id, event=event
    )


def _error(exc: SuggestionError) -> Response:
    return Response({"detail": str(exc), "code": exc.code}, status=exc.status)


class ProspectSuggestionListView(EventContentPermissionMixin, APIView):
    def get(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        qs = ProspectSuggestion.objects.filter(event=event).select_related("lead")
        if request.query_params.get("include_dismissed") not in ("1", "true"):
            qs = qs.exclude(status=ProspectSuggestion.Status.DISMISSED)
        return Response(ProspectSuggestionSerializer(qs, many=True).data)


class ProspectSuggestionRefreshView(EventContentPermissionMixin, APIView):
    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        serializer = RefreshSuggestionsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = refresh_nearby_suggestions(
                event,
                event.workspace,
                request.user,
                max_results=serializer.validated_data["max_results"],
            )
        except SuggestionError as exc:
            return _error(exc)
        return Response(result, status=status.HTTP_200_OK)


class ProspectSuggestionUnlockView(EventContentPermissionMixin, APIView):
    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id, suggestion_id):
        event = _get_event(workspace_id, event_id)
        suggestion = _get_suggestion(event, suggestion_id)
        try:
            suggestion = unlock_suggestion(suggestion, event, event.workspace)
        except SuggestionError as exc:
            return _error(exc)
        return Response(ProspectSuggestionSerializer(suggestion).data)


class ProspectSuggestionConvertView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = "leads"

    def post(self, request, workspace_id, event_id, suggestion_id):
        event = _get_event(workspace_id, event_id)
        suggestion = _get_suggestion(event, suggestion_id)
        try:
            lead, created = convert_suggestion_to_lead(
                suggestion, event, event.workspace, request.user
            )
        except SuggestionError as exc:
            return _error(exc)
        suggestion.refresh_from_db()
        return Response(
            {
                "suggestion": ProspectSuggestionSerializer(suggestion).data,
                "lead": LeadSerializer(lead, context={"workspace_id": workspace_id}).data,
                "created": created,
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class ProspectSuggestionDismissView(EventContentPermissionMixin, APIView):
    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id, suggestion_id):
        event = _get_event(workspace_id, event_id)
        suggestion = _get_suggestion(event, suggestion_id)
        try:
            suggestion = dismiss_suggestion(suggestion)
        except SuggestionError as exc:
            return _error(exc)
        return Response(ProspectSuggestionSerializer(suggestion).data)
