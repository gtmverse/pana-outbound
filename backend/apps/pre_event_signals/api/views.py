from django.db.models import Count, F, IntegerField
from django.db.models.fields.json import KT
from django.db.models.functions import Cast
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models import Event
from apps.pre_event_signals.api.serializers import (
    ApplyWeightOverridesSerializer,
    BulkApproveSerializer,
    ConfirmSpeakersSerializer,
    DiscoverSpeakersSerializer,
    PreEventSignalConfigSerializer,
    SignalAccuracyReportSerializer,
    SocialSignalReviewSerializer,
    SocialSignalSerializer,
)
from apps.pre_event_signals.models import PreEventSignalConfig, SignalAccuracyReport, SocialSignal
from apps.pre_event_signals.services.signal_conversion import (
    bulk_approve,
    convert_signal_to_lead,
)
from apps.pre_event_signals.services.speaker_discovery import merge_speaker_handles
from apps.pre_event_signals.services.scrape_runner import queue_or_run_scrape
from apps.pre_event_signals.services.signal_enrichment import enrich_signal
from apps.pre_event_signals.tasks import discover_speakers_task, enrich_signal_task
from apps.leads.serializers.lead_serializer import LeadSerializer
from common.mixins import (
    EventContentPermissionMixin,
    WorkspaceModulePermissionMixin,
)


def _get_event(workspace_id, event_id):
    return get_object_or_404(Event, id=event_id, workspace_id=workspace_id)


class SocialSignalsPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = "page_size"
    max_page_size = 200

    def paginate_queryset(self, queryset, request, view=None):
        """Clamp invalid page numbers instead of 404 (e.g. after bulk enrich)."""
        page_size = self.get_page_size(request)
        if not page_size:
            return None

        paginator = self.django_paginator_class(queryset, page_size)
        page_number = request.query_params.get(self.page_query_param, 1)
        try:
            page_number = int(page_number)
        except (TypeError, ValueError):
            page_number = 1

        if paginator.num_pages:
            page_number = max(1, min(page_number, paginator.num_pages))
        else:
            page_number = 1

        self.page = paginator.page(page_number)
        self.request = request
        return list(self.page)


class PreEventSignalConfigView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return 'read'
        return 'edit'
    def get(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        config, _ = PreEventSignalConfig.objects.get_or_create(
            event=event,
            defaults={"workspace_id": workspace_id},
        )
        if config.workspace_id != event.workspace_id:
            config.workspace_id = event.workspace_id
            config.save(update_fields=["workspace_id"])
        return Response(PreEventSignalConfigSerializer(config).data)

    def post(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        config, created = PreEventSignalConfig.objects.get_or_create(
            event=event,
            defaults={"workspace_id": workspace_id},
        )

        serializer = PreEventSignalConfigSerializer(
            config,
            data=request.data,
            partial=not created,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save(workspace_id=workspace_id, event=event)
        return Response(
            PreEventSignalConfigSerializer(config).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class SocialSignalListView(EventContentPermissionMixin, generics.ListAPIView):
    serializer_class = SocialSignalSerializer
    pagination_class = SocialSignalsPagination

    def get_queryset(self):
        event = _get_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        qs = SocialSignal.objects.filter(event=event).select_related("lead")

        review_status = self.request.query_params.get("status")
        if review_status:
            qs = qs.filter(review_status=review_status)

        platform = self.request.query_params.get("platform")
        if platform:
            qs = qs.filter(platform=platform)

        signal_type = self.request.query_params.get("signal_type")
        if signal_type:
            qs = qs.filter(signal_type=signal_type)

        min_score = self.request.query_params.get("min_score")
        if min_score is not None and min_score != "":
            try:
                qs = qs.filter(signal_score__gte=int(min_score))
            except ValueError:
                pass

        icp_match = self.request.query_params.get("icp_match")
        if icp_match:
            qs = qs.filter(icp_match_status=icp_match)

        author_kind = self.request.query_params.get("author_kind")
        if author_kind in ("person", "company"):
            qs = qs.filter(author_kind=author_kind)

        min_icp_score = self.request.query_params.get("min_icp_score")
        if min_icp_score is not None and min_icp_score != "":
            try:
                qs = qs.filter(icp_score__gte=int(min_icp_score))
            except ValueError:
                pass

        sort = self.request.query_params.get("sort", "score")
        if sort == "date":
            qs = qs.order_by("-signal_date")
        elif sort == "engagement":
            qs = qs.order_by("-engagement_count", "-signal_score")
        elif sort == "likelihood":
            qs = qs.annotate(
                _attend_likelihood=Cast(
                    KT("intelligence_data__attend_likelihood__score"), IntegerField()
                )
            ).order_by(
                F("_attend_likelihood").desc(nulls_last=True),
                F("icp_score").desc(nulls_last=True),
                "-signal_score",
            )
        else:
            qs = qs.order_by("-signal_score", "-signal_date")

        return qs


class SocialSignalDetailView(EventContentPermissionMixin, generics.UpdateAPIView):

    def get_required_permission_action(self):
        return 'edit'
    serializer_class = SocialSignalReviewSerializer
    lookup_url_kwarg = "signal_id"

    def get_queryset(self):
        event = _get_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        return SocialSignal.objects.filter(event=event)

    def perform_update(self, serializer):
        serializer.save(
            reviewed_by=self.request.user,
            reviewed_at=timezone.now(),
        )


class ConvertSignalToLeadView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'leads'
    def post(self, request, workspace_id, event_id, signal_id):
        event = _get_event(workspace_id, event_id)
        signal = get_object_or_404(
            SocialSignal.objects.select_related("lead", "person"),
            id=signal_id,
            event=event,
        )
        had_lead = bool(signal.lead_id)
        try:
            lead = convert_signal_to_lead(
                signal,
                event.workspace,
                event,
                request.user,
                trigger_enrichment=False,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        signal = SocialSignal.objects.select_related("lead").get(pk=signal.pk)
        return Response(
            {
                "signal": SocialSignalSerializer(signal).data,
                "lead": LeadSerializer(
                    lead,
                    context={"workspace_id": workspace_id},
                ).data,
                "created": not had_lead,
            },
            status=status.HTTP_201_CREATED if not had_lead else status.HTTP_200_OK,
        )


class BulkApproveSignalsView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'leads'

    def get_required_permission_action(self):
        return 'edit'
    def post(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        serializer = BulkApproveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        count = bulk_approve(
            event,
            event.workspace,
            request.user,
            min_score=data.get("min_score"),
            signal_ids=data.get("signal_ids"),
        )
        return Response({"leads_created": count}, status=status.HTTP_200_OK)


class EnrichSignalView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    def post(self, request, workspace_id, event_id, signal_id):
        event = _get_event(workspace_id, event_id)
        signal = get_object_or_404(SocialSignal, id=signal_id, event=event)
        if signal.review_status not in (
            SocialSignal.ReviewStatus.PENDING,
            SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW,
        ):
            return Response(
                {"detail": "Only pending signals can be enriched."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.pre_event_signals.services.scrape_runner import celery_workers_available

        if celery_workers_available():
            enrich_signal_task.delay(str(signal.id))
            return Response(
                {"status": "queued", "signal_id": str(signal.id)},
                status=status.HTTP_202_ACCEPTED,
            )

        enrich_signal(signal)
        signal.refresh_from_db()
        return Response(
            SocialSignalSerializer(signal).data,
            status=status.HTTP_200_OK,
        )


class BulkEnrichSignalsView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    def post(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        signal_ids = request.data.get("signal_ids") or []
        if not signal_ids:
            return Response(
                {"detail": "Provide signal_ids."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        signals = SocialSignal.objects.filter(
            event=event,
            id__in=signal_ids,
            review_status=SocialSignal.ReviewStatus.PENDING,
        )
        queued = 0
        for signal in signals:
            enrich_signal_task.delay(str(signal.id))
            queued += 1
        return Response({"queued": queued}, status=status.HTTP_202_ACCEPTED)


class SignalAccuracyReportView(EventContentPermissionMixin, APIView):
    def get(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        report = SignalAccuracyReport.objects.filter(event=event).first()
        if not report:
            return Response(
                {"detail": "No accuracy report for this event."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(SignalAccuracyReportSerializer(report).data)


class SignalWeightSuggestionsView(EventContentPermissionMixin, APIView):
    def get(self, request, workspace_id):
        from apps.pre_event_signals.services.accuracy_service import (
            recalibrate_score_weights,
        )
        from apps.workspaces.models import Workspace

        workspace = get_object_or_404(Workspace, id=workspace_id)
        suggestions = recalibrate_score_weights(workspace)
        return Response({"suggestions": suggestions})


class ApplySignalWeightOverridesView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    def post(self, request, workspace_id):
        from apps.workspaces.models import Workspace, WorkspaceICPConfig

        serializer = ApplyWeightOverridesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        workspace = get_object_or_404(Workspace, id=workspace_id)
        icp, _ = WorkspaceICPConfig.objects.get_or_create(
            workspace=workspace,
            defaults={"primary_industry": ""},
        )
        overrides = dict(icp.signal_weight_overrides or {})
        overrides.update(serializer.validated_data)
        icp.signal_weight_overrides = overrides
        icp.save(update_fields=["signal_weight_overrides", "updated_at"])
        return Response({"signal_weight_overrides": icp.signal_weight_overrides})


class DiscoverSpeakersView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    def post(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        config, _ = PreEventSignalConfig.objects.get_or_create(
            event=event,
            defaults={"workspace_id": workspace_id},
        )

        serializer = DiscoverSpeakersSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        payload = dict(config.raw_payload or {})
        payload["discovery_status"] = "pending"
        payload["speaker_candidates"] = []
        payload.pop("discovery_error", None)
        config.raw_payload = payload
        config.save(update_fields=["raw_payload", "updated_at"])

        discover_speakers_task.delay(
            str(config.id),
            data["source"],
            data.get("url") or "",
        )
        return Response(
            {
                "status": "queued",
                "config_id": str(config.id),
                "discovery_status": "pending",
            },
            status=status.HTTP_202_ACCEPTED,
        )


class ConfirmSpeakersView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    def post(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        config, _ = PreEventSignalConfig.objects.get_or_create(
            event=event,
            defaults={"workspace_id": workspace_id},
        )

        serializer = ConfirmSpeakersSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        config.speaker_handles = merge_speaker_handles(
            config.speaker_handles,
            serializer.validated_data["speaker_handles"],
        )
        config.save(update_fields=["speaker_handles", "updated_at"])

        return Response(PreEventSignalConfigSerializer(config).data)


class RunScrapeView(EventContentPermissionMixin, APIView):
    """
    Run a one-time scrape. Does not enable scheduled monitoring (`is_active`).
    Recurring scrapes are opt-in via signal-config is_active=True.
    """

    def get_required_permission_action(self):
        return 'edit'

    def post(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        config, _ = PreEventSignalConfig.objects.get_or_create(
            event=event,
            defaults={"workspace_id": workspace_id, "is_active": False},
        )

        force_sync = request.query_params.get("sync", "").lower() in ("1", "true", "yes")
        if force_sync:
            from apps.pre_event_signals.tasks import run_pre_event_scrape

            result = run_pre_event_scrape(str(config.id))
            return Response(
                {"status": "completed", "config_id": str(config.id), **result},
                status=status.HTTP_200_OK,
            )

        mode, payload = queue_or_run_scrape(str(config.id))
        if mode == "queued":
            return Response(
                {"status": "queued", **payload},
                status=status.HTTP_202_ACCEPTED,
            )
        return Response(
            {"status": "completed", **payload},
            status=status.HTTP_200_OK,
        )


class SignalSummaryView(EventContentPermissionMixin, APIView):
    def get(self, request, workspace_id, event_id):
        event = _get_event(workspace_id, event_id)
        qs = SocialSignal.objects.filter(event=event)

        status_counts = {
            row["review_status"]: row["count"]
            for row in qs.values("review_status").annotate(count=Count("id"))
        }
        platform_breakdown = {
            row["platform"]: row["count"]
            for row in qs.values("platform").annotate(count=Count("id"))
        }
        author_kind_breakdown = {
            row["author_kind"]: row["count"]
            for row in qs.values("author_kind").annotate(count=Count("id"))
        }
        pending_qs = qs.filter(review_status=SocialSignal.ReviewStatus.PENDING)
        enriched_qs = qs.filter(
            review_status=SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW
        )

        return Response(
            {
                "pending_count": status_counts.get("pending", 0),
                "enriched_count": status_counts.get("enriched_pending_review", 0),
                "approved_count": status_counts.get("approved", 0),
                "dismissed_count": status_counts.get("dismissed", 0),
                "total_count": qs.count(),
                "people_count": author_kind_breakdown.get("person", 0),
                "company_count": author_kind_breakdown.get("company", 0),
                "pending_people_count": pending_qs.filter(
                    author_kind=SocialSignal.AuthorKind.PERSON
                ).count(),
                "pending_company_count": pending_qs.filter(
                    author_kind=SocialSignal.AuthorKind.COMPANY
                ).count(),
                "enriched_people_count": enriched_qs.filter(
                    author_kind=SocialSignal.AuthorKind.PERSON
                ).count(),
                "enriched_company_count": enriched_qs.filter(
                    author_kind=SocialSignal.AuthorKind.COMPANY
                ).count(),
                "top_signals": SocialSignalSerializer(
                    qs.select_related("lead").order_by("-signal_score")[:5],
                    many=True,
                ).data,
                "platform_breakdown": platform_breakdown,
            }
        )
