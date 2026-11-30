"""Workspace APIs for event intelligence (site-scrape publish / import)."""

from django.shortcuts import get_object_or_404
from rest_framework import generics, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models import Event
from apps.events.models.intelligence import EventIntelligenceEntity
from common.mixins import EventContentPermissionMixin


def _get_event(workspace_id, event_id):
    return get_object_or_404(Event, id=event_id, workspace_id=workspace_id)


class EventIntelligenceEntitySerializer(serializers.ModelSerializer):
    class Meta:
        model = EventIntelligenceEntity
        fields = (
            "id",
            "entity_type",
            "name",
            "title",
            "company",
            "tier",
            "bio",
            "name_en",
            "title_en",
            "company_en",
            "tier_en",
            "bio_en",
            "photo_url",
            "website",
            "linkedin_url",
            "twitter_url",
            "confidence",
            "enrichment_status",
            "enrichment_data",
            "directory_entry_id",
            "source_scrape_job_id",
            "source_scrape_entity_id",
            "created_at",
            "updated_at",
        )


class EventIntelligenceListView(EventContentPermissionMixin, generics.ListAPIView):
    """GET /v1/{workspace}/events/{event}/intelligence/"""

    serializer_class = EventIntelligenceEntitySerializer
    pagination_class = None

    def get_queryset(self):
        event = _get_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        qs = EventIntelligenceEntity.objects.filter(event=event)
        entity_type = (self.request.query_params.get("entity_type") or "").strip()
        if entity_type:
            qs = qs.filter(entity_type=entity_type)
        return qs.order_by("entity_type", "name")


class EventIntelligenceImportView(EventContentPermissionMixin, APIView):
    """POST — import published directory site_intelligence onto this event."""

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id):
        from apps.platform.services.site_intelligence.publish import (
            import_directory_intelligence_to_event,
        )

        event = _get_event(workspace_id, event_id)
        seed = request.data.get("seed_signal_handles", True)
        try:
            result = import_directory_intelligence_to_event(
                event,
                seed_signal_handles=bool(seed),
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)


class EventIntelligenceApplySignalsView(EventContentPermissionMixin, APIView):
    """POST — merge speaker LinkedIn/Twitter into pre-event signal config."""

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id):
        from apps.platform.services.site_intelligence.publish import (
            apply_intelligence_speakers_to_signals,
        )

        event = _get_event(workspace_id, event_id)
        result = apply_intelligence_speakers_to_signals(event)
        return Response(result)


class EventIntelligenceEnrichView(EventContentPermissionMixin, APIView):
    """POST — Apollo enrich a single intelligence entity (on demand)."""

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id, entity_id):
        from apps.events.services.intelligence_enrichment import (
            enrich_intelligence_entity,
        )

        event = _get_event(workspace_id, event_id)
        entity = get_object_or_404(
            EventIntelligenceEntity, id=entity_id, event=event
        )
        payload = enrich_intelligence_entity(entity)
        entity.refresh_from_db()
        return Response(
            {
                "enrichment": payload,
                "entity": EventIntelligenceEntitySerializer(entity).data,
            }
        )
