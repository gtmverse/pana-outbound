from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import generics, parsers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.platform.api.serializers import (
    EventDirectoryEntrySerializer,
    EventDirectoryEntryWriteSerializer,
    EventDirectoryImportBatchSerializer,
    PlatformAdminCreateSerializer,
    PlatformAdminUpdateSerializer,
    PlatformAdminUserSerializer,
    PlatformProvisionWorkspaceSerializer,
    SiteScrapeAttachSerializer,
    SiteScrapeDiscoverSerializer,
    SiteScrapeEntityBulkReviewSerializer,
    SiteScrapeEntityReviewSerializer,
    SiteScrapeEntitySerializer,
    SiteScrapeExtensionCaptureSerializer,
    SiteScrapeJobCreateSerializer,
    SiteScrapeJobDetailSerializer,
    SiteScrapeJobListSerializer,
    SiteScrapePageSerializer,
    SiteScrapePublishSerializer,
)
from apps.platform.services.workspace_provision import provision_workspace_for_customer
from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryImportBatch,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.users.models import User
from common.platform_mixins import PlatformAdminMixin
from common.platform_permissions import platform_access_payload


def _kickoff_directory_import(batch_id: str, user_id: str, upsert_by: str, ai_mode: str):
    """Run AI import in Celery when available, else a background thread (dev-friendly)."""
    import threading

    from django.conf import settings

    from apps.platform.tasks import run_directory_import_async

    use_celery = not getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False)
    if use_celery:
        try:
            run_directory_import_async.delay(
                batch_id,
                user_id,
                upsert_by,
                True,
                ai_mode,
            )
            return
        except Exception:
            pass

    def _worker():
        run_directory_import_async(batch_id, user_id, upsert_by, True, ai_mode)

    threading.Thread(target=_worker, daemon=True).start()


class PlatformMeView(PlatformAdminMixin, APIView):
    def get(self, request):
        return Response(platform_access_payload(request.user))


class PlatformProvisionWorkspaceView(PlatformAdminMixin, APIView):
    """Create a customer workspace; optionally invite the customer as owner on accept."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request):
        serializer = PlatformProvisionWorkspaceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = provision_workspace_for_customer(
                platform_admin_user=request.user,
                workspace_name=serializer.validated_data["workspace_name"],
                owner_email=serializer.validated_data.get("owner_email") or None,
                plan_segment=serializer.validated_data.get("plan_segment"),
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(result, status=status.HTTP_201_CREATED)


class PlatformAdminListCreateView(PlatformAdminMixin, generics.ListCreateAPIView):
    platform_minimum_role = PlatformAdminRole.ADMIN
    serializer_class = PlatformAdminUserSerializer

    def get_queryset(self):
        return PlatformAdmin.objects.select_related("user", "granted_by").order_by(
            "-granted_at"
        )

    def create(self, request, *args, **kwargs):
        serializer = PlatformAdminCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        role = serializer.validated_data["role"]
        user = User.objects.get(email__iexact=email)

        record, created = PlatformAdmin.objects.get_or_create(
            user=user,
            defaults={
                "role": role,
                "granted_by": request.user,
                "is_active": True,
            },
        )
        if not created:
            record.role = role
            record.is_active = True
            record.granted_by = request.user
            record.save()

        return Response(
            PlatformAdminUserSerializer(record).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class PlatformAdminDetailView(PlatformAdminMixin, generics.RetrieveUpdateDestroyAPIView):
    platform_minimum_role = PlatformAdminRole.ADMIN
    serializer_class = PlatformAdminUserSerializer
    queryset = PlatformAdmin.objects.select_related("user", "granted_by")

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return PlatformAdminUpdateSerializer
        return PlatformAdminUserSerializer

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = PlatformAdminUpdateSerializer(
            instance,
            data=request.data,
            partial=partial,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(PlatformAdminUserSerializer(instance).data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.user_id == request.user.id:
            return Response(
                {"error": "You cannot revoke your own platform access."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        instance.is_active = False
        instance.save(update_fields=["is_active", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class EventDirectoryEntryListCreateView(PlatformAdminMixin, generics.ListCreateAPIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get_serializer_class(self):
        if self.request.method == "POST":
            return EventDirectoryEntryWriteSerializer
        return EventDirectoryEntrySerializer

    def check_permissions(self, request):
        if request.method == "POST":
            self.platform_minimum_role = PlatformAdminRole.EDITOR
        else:
            self.platform_minimum_role = PlatformAdminRole.VIEWER
        super().check_permissions(request)

    def get_queryset(self):
        qs = EventDirectoryEntry.objects.all()
        status_filter = self.request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        search = (self.request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(slug__icontains=search)
                | Q(location__icontains=search)
                | Q(industry__icontains=search)
                | Q(event_url__icontains=search)
                | Q(organiser_name__icontains=search)
            )
        industry = (self.request.query_params.get("industry") or "").strip()
        if industry:
            qs = qs.filter(industry__iexact=industry)
        return qs.order_by("-updated_at")

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user, updated_by=self.request.user)


class EventDirectoryEntryDetailView(
    PlatformAdminMixin,
    generics.RetrieveUpdateDestroyAPIView,
):
    platform_minimum_role = PlatformAdminRole.VIEWER
    queryset = EventDirectoryEntry.objects.all()
    lookup_url_kwarg = "entry_id"

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return EventDirectoryEntryWriteSerializer
        return EventDirectoryEntrySerializer

    def update(self, request, *args, **kwargs):
        from common.platform_permissions import require_platform_role

        require_platform_role(request.user, PlatformAdminRole.EDITOR)
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        previous_status = instance.status
        serializer = EventDirectoryEntryWriteSerializer(
            instance,
            data=request.data,
            partial=partial,
        )
        serializer.is_valid(raise_exception=True)
        entry = serializer.save(updated_by=request.user)
        if (
            entry.status == "published"
            and entry.review_status == "pending"
        ):
            from django.utils import timezone

            entry.review_status = "approved"
            entry.reviewed_by = request.user
            entry.reviewed_at = timezone.now()
            entry.save(
                update_fields=[
                    "review_status",
                    "reviewed_by",
                    "reviewed_at",
                    "updated_at",
                ]
            )
        from apps.events.services.owned_event_public_listing import (
            on_directory_entry_status_changed,
        )
        from apps.platform.services.directory_embeddings import sync_entry_embedding

        on_directory_entry_status_changed(
            entry,
            previous_status=previous_status,
            reviewer=request.user,
        )
        # Status change is the admin publish path; index immediately for Discover.
        sync_entry_embedding(entry)
        return Response(EventDirectoryEntrySerializer(entry).data)

    def destroy(self, request, *args, **kwargs):
        from common.platform_permissions import require_platform_role

        require_platform_role(request.user, PlatformAdminRole.EDITOR)
        instance = self.get_object()
        previous_status = instance.status
        instance.status = "archived"
        instance.updated_by = request.user
        instance.save(update_fields=["status", "updated_by", "updated_at"])
        from apps.events.services.owned_event_public_listing import (
            on_directory_entry_status_changed,
        )

        on_directory_entry_status_changed(
            instance,
            previous_status=previous_status,
            reviewer=request.user,
        )
        from apps.platform.services.directory_embeddings import sync_entry_embedding

        sync_entry_embedding(instance)
        return Response(status=status.HTTP_204_NO_CONTENT)


class EventDirectoryBulkDeleteView(PlatformAdminMixin, APIView):
    """Archive selected entries, or permanently delete directory rows.

    delete_all requires an explicit status scope (published / unpublished /
    draft / archived / all). Unscoped wipes used to delete every row while the
    UI only showed the current-tab count — that is no longer allowed.
    """

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request):
        from apps.platform.models.event_directory import EventDirectoryStatus
        from apps.platform.services.directory_embeddings import clear_embeddings_for_ids

        delete_all = request.data.get("delete_all") in (True, "true", "1", "yes")
        hard = request.data.get("hard") in (True, "true", "1", "yes")

        if delete_all:
            confirm = (request.data.get("confirm") or "").strip()
            status_filter = (request.data.get("status") or "").strip().lower()

            # Full-directory wipe needs a stronger confirm phrase.
            if status_filter in ("", "all"):
                if confirm != "DELETE_ENTIRE_DIRECTORY":
                    return Response(
                        {
                            "error": (
                                'Pass status (published|unpublished|draft|archived) '
                                'with confirm="DELETE_ALL", or confirm='
                                '"DELETE_ENTIRE_DIRECTORY" to wipe every row.'
                            ),
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                qs = EventDirectoryEntry.objects.all()
            else:
                if confirm != "DELETE_ALL":
                    return Response(
                        {
                            "error": 'Set confirm to "DELETE_ALL" for a scoped wipe.',
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if status_filter == "unpublished":
                    qs = EventDirectoryEntry.objects.filter(
                        status__in=[
                            EventDirectoryStatus.DRAFT,
                            EventDirectoryStatus.ARCHIVED,
                        ]
                    )
                elif status_filter in EventDirectoryStatus.values:
                    qs = EventDirectoryEntry.objects.filter(status=status_filter)
                else:
                    return Response(
                        {
                            "error": (
                                "status must be published, unpublished, draft, "
                                "archived, or all"
                            ),
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            if hard:
                deleted, _ = qs.delete()
                return Response(
                    {
                        "deleted": deleted,
                        "hard": True,
                        "status": status_filter or "all",
                    }
                )

            archived_ids = list(
                qs.exclude(status="archived").values_list("id", flat=True)
            )
            count = qs.exclude(status="archived").update(
                status="archived",
                updated_by=request.user,
            )
            clear_embeddings_for_ids(archived_ids)
            return Response(
                {
                    "archived": count,
                    "hard": False,
                    "status": status_filter or "all",
                }
            )

        ids = request.data.get("ids") or []
        if not isinstance(ids, list) or not ids:
            return Response(
                {"error": "ids must be a non-empty list, or set delete_all=true"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(ids) > 500:
            return Response(
                {"error": "Cannot delete more than 500 entries at once"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        qs = EventDirectoryEntry.objects.filter(id__in=ids)
        if hard:
            deleted, _ = qs.delete()
            return Response({"deleted": deleted, "hard": True})

        count = qs.update(
            status="archived",
            updated_by=request.user,
        )
        clear_embeddings_for_ids(ids)
        return Response({"archived": count, "hard": False})


class EventDirectoryImportPreviewView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.EDITOR
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def post(self, request):
        file = request.FILES.get("file")
        if not file:
            return Response(
                {"error": "No file uploaded"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not file.name.lower().endswith((".csv", ".xlsx")):
            return Response(
                {"error": "File must be a CSV or XLSX"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        from apps.platform.services.csv_import import (
            build_preview_payload,
            parse_upload,
        )

        rows, headers = parse_upload(file)
        if not headers:
            return Response(
                {"error": "CSV has no column headers"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(build_preview_payload(rows, headers))


class EventDirectoryImportView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.EDITOR
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def post(self, request):
        file = request.FILES.get("file")
        if not file:
            return Response(
                {"error": "No file uploaded"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        upsert_by = request.data.get("upsert_by") or ""
        if upsert_by not in ("slug", "source_item_id", ""):
            return Response(
                {"error": "upsert_by must be slug or source_item_id"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        use_ai = str(request.data.get("use_ai_enrichment", "")).strip().lower() in (
            "true",
            "1",
            "yes",
        )
        ai_mode = request.data.get("ai_mode", "gaps_only")
        if ai_mode not in ("gaps_only", "all"):
            ai_mode = "gaps_only"

        from apps.platform.models.event_directory import EventDirectoryImportBatch
        from apps.platform.services.csv_import import infer_upsert_by, parse_upload, run_directory_import

        if use_ai:
            rows, _ = parse_upload(file)
            if not upsert_by:
                upsert_by = infer_upsert_by(rows)
            else:
                upsert_by = upsert_by or "slug"
            batch = EventDirectoryImportBatch.objects.create(
                uploaded_by=request.user,
                filename=file.name[:512],
                status=EventDirectoryImportBatch.ImportStatus.PENDING,
                stats={
                    "total_rows": len(rows),
                    "processed": 0,
                    "phase": "queued",
                    "created": 0,
                    "updated": 0,
                    "skipped": 0,
                    "errors": 0,
                    "ai_enriched": 0,
                    "error_details": [],
                },
            )
            batch.source_file.save(file.name, file)
            _kickoff_directory_import(
                str(batch.id),
                str(request.user.id),
                upsert_by,
                ai_mode,
            )
            return Response(
                {
                    "batch_id": str(batch.id),
                    "status": batch.status,
                    "async": True,
                    "total_rows": len(rows),
                    "message": (
                        "Import started in the background. "
                        "Poll the import status endpoint for progress."
                    ),
                },
                status=status.HTTP_202_ACCEPTED,
            )

        rows, _ = parse_upload(file)
        if not upsert_by:
            upsert_by = infer_upsert_by(rows)
        else:
            upsert_by = upsert_by or "slug"
        result = run_directory_import(
            rows,
            user=request.user,
            filename=file.name,
            upsert_by=upsert_by,
            use_ai_enrichment=False,
            ai_mode=ai_mode,
        )
        return Response(result, status=status.HTTP_201_CREATED)


class EventDirectoryImportBatchDetailView(PlatformAdminMixin, generics.RetrieveAPIView):
    platform_minimum_role = PlatformAdminRole.VIEWER
    serializer_class = EventDirectoryImportBatchSerializer
    queryset = EventDirectoryImportBatch.objects.select_related("uploaded_by")
    lookup_url_kwarg = "batch_id"


class EventDirectoryImportBatchListView(PlatformAdminMixin, generics.ListAPIView):
    platform_minimum_role = PlatformAdminRole.VIEWER
    serializer_class = EventDirectoryImportBatchSerializer
    queryset = EventDirectoryImportBatch.objects.select_related("uploaded_by").order_by(
        "-created_at"
    )[:50]


class EventDirectorySheetView(PlatformAdminMixin, APIView):
    """GET spreadsheet rows for the in-app grid."""

    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        from apps.platform.services.sheet_sync import build_sheet_payload

        search = (request.query_params.get("search") or "").strip() or None
        status_filter = (request.query_params.get("status") or "").strip() or None
        format_filter = (request.query_params.get("format") or "").strip() or None
        industry_filter = (request.query_params.get("industry") or "").strip() or None
        audience_filter = (
            request.query_params.get("audience_segment") or ""
        ).strip() or None
        price_filter = (request.query_params.get("price_bracket") or "").strip() or None
        location_filter = (request.query_params.get("location") or "").strip() or None
        count_only = (request.query_params.get("count_only") or "").strip().lower() in (
            "1",
            "true",
            "yes",
        )
        unpaginated = (request.query_params.get("unpaginated") or "").strip().lower() in (
            "1",
            "true",
            "yes",
        )
        try:
            page = int(request.query_params.get("page") or 1)
        except (TypeError, ValueError):
            page = 1
        try:
            page_size = int(request.query_params.get("page_size") or 50)
        except (TypeError, ValueError):
            page_size = 50

        return Response(
            build_sheet_payload(
                search=search,
                status=status_filter,
                format=format_filter,
                industry=industry_filter,
                audience_segment=audience_filter,
                price_bracket=price_filter,
                location=location_filter,
                include_advanced=True,
                page=page,
                page_size=page_size,
                count_only=count_only,
                unpaginated=unpaginated,
            )
        )


class EventDirectorySheetBulkSyncView(PlatformAdminMixin, APIView):
    """POST bulk create/update/archive from spreadsheet edits."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request):
        from apps.platform.services.sheet_sync import run_bulk_sync

        creates = request.data.get("creates") or []
        updates = request.data.get("updates") or []
        delete_ids = request.data.get("delete_ids") or []
        if not isinstance(creates, list) or not isinstance(updates, list):
            return Response(
                {"error": "creates and updates must be arrays"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(creates) + len(updates) > 500:
            return Response(
                {"error": "Cannot sync more than 500 row changes at once"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        stats = run_bulk_sync(
            user=request.user,
            creates=creates,
            updates=updates,
            delete_ids=delete_ids if isinstance(delete_ids, list) else [],
        )
        return Response(stats)


class EventDirectoryLogoPresignedUrlView(PlatformAdminMixin, APIView):
    """POST presigned S3 upload URL for curated event logos."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request):
        import os
        import uuid

        import boto3
        from botocore.config import Config

        file_name = (request.data.get("fileName") or "").strip()
        file_type = (request.data.get("fileType") or "").strip().lower()
        if not file_name or not file_type:
            return Response(
                {"error": "fileName and fileType are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        allowed_types = {
            "image/jpeg",
            "image/png",
            "image/gif",
            "image/webp",
        }
        if file_type not in allowed_types:
            return Response(
                {"error": "Invalid file type. Allowed: JPEG, PNG, GIF, WebP"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        aws_bucket = os.getenv("AWS_S3_BUCKET_NAME")
        aws_region = os.getenv("AWS_REGION", "us-east-1")
        if not aws_bucket:
            return Response(
                {"error": "S3 bucket not configured."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        ext = os.path.splitext(file_name)[1].lower() or ".jpg"
        unique_name = f"{uuid.uuid4()}{ext}"
        s3_key = f"mathiverse/platform/event-directory/logos/{unique_name}"

        try:
            s3_client = boto3.client(
                "s3",
                region_name=aws_region,
                config=Config(signature_version="s3v4"),
            )
            presigned_url = s3_client.generate_presigned_url(
                "put_object",
                Params={"Bucket": aws_bucket, "Key": s3_key},
                ExpiresIn=3600,
            )
            public_url = f"https://{aws_bucket}.s3.{aws_region}.amazonaws.com/{s3_key}"
            return Response(
                {
                    "url": presigned_url,
                    "s3Key": s3_key,
                    "publicUrl": public_url,
                }
            )
        except Exception as exc:
            return Response(
                {"error": str(exc)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class EventDirectoryExportView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        from apps.platform.services.sheet_sync import export_csv_bytes

        full = request.query_params.get("format") == "webflow"
        content = export_csv_bytes(full_webflow=full)
        filename = "event-directory-webflow.csv" if full else "event-directory.csv"
        response = HttpResponse(content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


class EventDirectorySheetIntegrationView(PlatformAdminMixin, APIView):
    """GET/PATCH Webflow CMS integration settings."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def get(self, request):
        from apps.platform.services.webflow_integration import integration_status

        return Response(integration_status())

    def patch(self, request):
        from apps.platform.services.webflow_cms_sync import (
            apply_webflow_integration_settings,
        )
        from apps.platform.services.webflow_integration import (
            get_or_create_integration,
            integration_status,
        )

        integration = get_or_create_integration()
        apply_webflow_integration_settings(
            integration,
            request.data,
            user=request.user,
            persist=True,
        )
        return Response(integration_status(integration))


class EventDirectoryWebflowVerifyView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request):
        from apps.platform.services.webflow_cms_sync import (
            apply_webflow_integration_settings,
            verify_webflow_access,
        )
        from apps.platform.services.webflow_integration import (
            get_or_create_integration,
            integration_status,
        )

        integration = get_or_create_integration()
        token_override = (request.data.get("webflow_site_token") or "").strip() or None
        apply_webflow_integration_settings(
            integration,
            request.data,
            user=request.user,
            persist=bool(
                token_override
                or (request.data.get("webflow_collection_id") or "").strip()
                or (request.data.get("webflow_locale_id") or "").strip()
            ),
        )
        try:
            result = verify_webflow_access(
                integration, token_override=token_override
            )
            return Response(
                {"status": integration_status(integration), "verify": result}
            )
        except Exception as exc:
            return Response(
                {"error": str(exc), "status": integration_status(integration)},
                status=status.HTTP_400_BAD_REQUEST,
            )


class EventDirectorySheetSyncView(PlatformAdminMixin, APIView):
    """Push curated directory → Webflow CMS."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request):
        from apps.platform.models.event_directory import EventDirectoryEntry
        from apps.platform.services.webflow_cms_sync import (
            apply_webflow_integration_settings,
            is_webflow_configured,
        )
        from apps.platform.services.webflow_integration import (
            get_or_create_integration,
            integration_status,
            sync_platform_to_webflow,
        )
        from apps.platform.tasks import enqueue_push_directory_to_webflow

        direction = (request.data.get("direction") or "webflow").strip().lower()
        if direction != "webflow":
            return Response(
                {"error": "direction must be webflow."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        integration = get_or_create_integration()
        apply_webflow_integration_settings(
            integration,
            request.data,
            user=request.user,
            persist=True,
        )
        integration.refresh_from_db()
        if not is_webflow_configured(integration):
            return Response(
                {
                    "error": (
                        "Webflow is not configured. Save your Site API token "
                        "and Events collection ID first."
                    ),
                    "status": integration_status(integration),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_ids = request.data.get("entry_ids")
        entry_ids = None
        if isinstance(raw_ids, list):
            entry_ids = [
                str(i).strip()
                for i in raw_ids
                if str(i).strip() and not str(i).startswith("new-")
            ]
            if not entry_ids:
                return Response(
                    {
                        "error": "No saved events selected. Save new rows first, then push.",
                        "status": integration_status(integration),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        qs = EventDirectoryEntry.objects.exclude(status="archived")
        if entry_ids is not None:
            qs = qs.filter(id__in=entry_ids)
        total = qs.count()
        if total == 0:
            return Response(
                {
                    "error": (
                        "No matching events to push."
                        if entry_ids is not None
                        else "No events in the platform directory to push."
                    ),
                    "status": integration_status(integration),
                    "webflow": {
                        "row_count": 0,
                        "phase": "completed",
                        "created": 0,
                        "updated": 0,
                        "published": 0,
                    },
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Small selections (1–25): push inline for quick feedback.
        # Full directory / large selection: background job.
        if entry_ids is not None and total <= 25:
            try:
                webflow_result = sync_platform_to_webflow(
                    user=request.user,
                    integration=integration,
                    entry_ids=entry_ids,
                )
            except Exception as first_exc:
                # Stale Webflow Item IDs from another site/export → clear & retry once.
                msg = str(first_exc)
                if "404" in msg or "not found" in msg.lower():
                    EventDirectoryEntry.objects.filter(id__in=entry_ids).update(
                        source_item_id=""
                    )
                    try:
                        webflow_result = sync_platform_to_webflow(
                            user=request.user,
                            integration=integration,
                            entry_ids=entry_ids,
                        )
                    except Exception as exc:
                        return Response(
                            {
                                "error": str(exc),
                                "status": integration_status(integration),
                            },
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                else:
                    return Response(
                        {
                            "error": msg,
                            "status": integration_status(integration),
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            return Response(
                {
                    "queued": False,
                    "webflow": webflow_result,
                    "status": integration_status(integration),
                    "message": (
                        f"Pushed {total} event(s) to Webflow: "
                        f"{webflow_result.get('created') or 0} created, "
                        f"{webflow_result.get('updated') or 0} updated, "
                        f"{webflow_result.get('published') or 0} published"
                    ),
                }
            )

        queued = enqueue_push_directory_to_webflow(
            user_id=str(request.user.id),
            integration_id=str(integration.id),
            entry_ids=entry_ids,
        )
        scope = (
            f"{total} selected event(s)"
            if entry_ids is not None
            else f"{total} events"
        )
        return Response(
            {
                "queued": True,
                "already_running": bool(queued.get("already_running")),
                "mode": queued.get("mode"),
                "task_id": queued.get("task_id"),
                "message": (
                    "Webflow push already running."
                    if queued.get("already_running")
                    else (
                        f"Webflow push started for {scope}. "
                        "Progress updates in the Webflow panel."
                    )
                ),
                "webflow": {
                    "phase": "running",
                    "row_count": total,
                    "total": total,
                    "processed": 0,
                    "entry_ids": entry_ids,
                },
                "status": integration_status(integration),
            },
            status=status.HTTP_202_ACCEPTED,
        )


# --- Site scrape (AI website intelligence sandbox) ---


class SiteScrapeDiscoverView(PlatformAdminMixin, APIView):
    """POST /v1/platform/site-scrapes/discover/ — list same-domain links from the seed page."""

    def post(self, request, *args, **kwargs):
        from apps.platform.services.site_intelligence.crawler import discover_site_links
        from common.platform_permissions import require_platform_role

        require_platform_role(request.user, PlatformAdminRole.VIEWER)

        serializer = SiteScrapeDiscoverSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        result = discover_site_links(
            data["url"],
            use_browser=data.get("use_browser", True),
        )
        if result.get("error") and not result.get("candidates"):
            # Prefer 408 for timeouts (not in apiClient transient-retry set).
            # Do not return 502/504 — those trigger deploy handoff retries.
            kind = result.get("error_kind") or ""
            if kind == "timeout":
                return Response(result, status=status.HTTP_408_REQUEST_TIMEOUT)
            return Response(result, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)


class SiteScrapeJobListCreateView(PlatformAdminMixin, generics.ListCreateAPIView):
    """GET/POST /v1/platform/site-scrapes/"""

    def get_serializer_class(self):
        if self.request.method == "POST":
            return SiteScrapeJobCreateSerializer
        return SiteScrapeJobListSerializer

    def get_queryset(self):
        from apps.platform.models.site_scrape import SiteScrapeJob

        return SiteScrapeJob.objects.select_related("started_by").order_by("-created_at")

    def create(self, request, *args, **kwargs):
        from apps.platform.models.platform_admin import PlatformAdminRole
        from apps.platform.models.site_scrape import SiteScrapeJob
        from apps.platform.services.site_intelligence import enqueue_site_scrape
        from common.platform_permissions import require_platform_role

        require_platform_role(request.user, PlatformAdminRole.EDITOR)

        serializer = SiteScrapeJobCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        follow_internal_links = bool(data.get("follow_internal_links"))
        selected_urls = data.get("selected_urls") or []
        options = {
            "max_pages": data.get("max_pages", 15),
            "extract_speakers": data.get("extract_speakers", True),
            "extract_sponsors": data.get("extract_sponsors", True),
            "extract_exhibitors": data.get("extract_exhibitors", True),
            "extract_attendees": data.get("extract_attendees", True),
            "extract_other": data.get("extract_other", True),
            "translate_to_english": data.get("translate_to_english", True),
            "use_browser": data.get("use_browser", True),
            "follow_internal_links": follow_internal_links,
        }
        if not follow_internal_links:
            # Seed page only — never expand to sitemap / path hints / BFS.
            options["selected_urls"] = [data["url"]]
            options["max_pages"] = 1
        elif selected_urls:
            options["selected_urls"] = selected_urls
            # Always crawl the full user selection (hard cap 30)
            options["max_pages"] = min(
                30,
                max(len(selected_urls), int(data.get("max_pages") or 15)),
            )
        job = SiteScrapeJob.objects.create(
            seed_url=data["url"],
            options=options,
            started_by=request.user,
            status=SiteScrapeJob.Status.PENDING,
            stats={"phase": "queued"},
        )
        queue_info = enqueue_site_scrape(str(job.id))
        return Response(
            {
                **SiteScrapeJobListSerializer(job).data,
                "queued": queue_info.get("queued", True),
                "queue_mode": queue_info.get("mode"),
            },
            status=status.HTTP_201_CREATED,
        )


class SiteScrapeJobDetailView(PlatformAdminMixin, generics.RetrieveDestroyAPIView):
    """GET/DELETE /v1/platform/site-scrapes/{job_id}/"""

    serializer_class = SiteScrapeJobDetailSerializer
    lookup_url_kwarg = "job_id"

    def get_queryset(self):
        from apps.platform.models.site_scrape import SiteScrapeJob

        return SiteScrapeJob.objects.select_related("started_by").prefetch_related(
            "pages",
            "entities__source_page",
        )

    def destroy(self, request, *args, **kwargs):
        from common.platform_permissions import require_platform_role

        require_platform_role(request.user, PlatformAdminRole.EDITOR)
        instance = self.get_object()
        instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class SiteScrapeJobPagesView(PlatformAdminMixin, generics.ListAPIView):
    """GET /v1/platform/site-scrapes/{job_id}/pages/"""

    serializer_class = SiteScrapePageSerializer

    def get_queryset(self):
        from apps.platform.models.site_scrape import SiteScrapePage

        return SiteScrapePage.objects.filter(job_id=self.kwargs["job_id"]).order_by(
            "created_at"
        )


class SiteScrapeJobEntitiesView(PlatformAdminMixin, generics.ListAPIView):
    """GET /v1/platform/site-scrapes/{job_id}/entities/"""

    serializer_class = SiteScrapeEntitySerializer

    def get_queryset(self):
        from apps.platform.models.site_scrape import SiteScrapeEntity

        qs = SiteScrapeEntity.objects.filter(
            job_id=self.kwargs["job_id"]
        ).select_related("source_page")
        etype = (self.request.query_params.get("entity_type") or "").strip()
        if etype:
            qs = qs.filter(entity_type=etype)
        review = (self.request.query_params.get("review_status") or "").strip()
        if review:
            qs = qs.filter(review_status=review)
        return qs.order_by("entity_type", "name")


class SiteScrapeEntityReviewView(PlatformAdminMixin, APIView):
    """PATCH /v1/platform/site-scrapes/{job_id}/entities/{entity_id}/"""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def patch(self, request, job_id, entity_id):
        from apps.platform.models.site_scrape import SiteScrapeEntity

        entity = get_object_or_404(
            SiteScrapeEntity, id=entity_id, job_id=job_id
        )
        serializer = SiteScrapeEntityReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        entity.review_status = serializer.validated_data["review_status"]
        entity.save(update_fields=["review_status", "updated_at"])
        return Response(SiteScrapeEntitySerializer(entity).data)


class SiteScrapeEntityBulkReviewView(PlatformAdminMixin, APIView):
    """POST /v1/platform/site-scrapes/{job_id}/entities/bulk-review/"""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request, job_id):
        from apps.platform.models.site_scrape import SiteScrapeEntity, SiteScrapeJob

        get_object_or_404(SiteScrapeJob, id=job_id)
        serializer = SiteScrapeEntityBulkReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        review_status = data["review_status"]

        qs = SiteScrapeEntity.objects.filter(job_id=job_id)
        if data.get("all_pending"):
            qs = qs.filter(review_status=SiteScrapeEntity.ReviewStatus.PENDING)
            entity_type = data.get("entity_type")
            if entity_type:
                qs = qs.filter(entity_type=entity_type)
        else:
            qs = qs.filter(id__in=data["entity_ids"])

        updated = qs.update(review_status=review_status)
        return Response(
            {
                "updated": updated,
                "review_status": review_status,
            }
        )


class SiteScrapeJobRetryView(PlatformAdminMixin, APIView):
    """POST /v1/platform/site-scrapes/{job_id}/retry/ — re-extract or full re-crawl."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request, job_id):
        from apps.platform.models.site_scrape import SiteScrapeJob
        from apps.platform.services.site_intelligence import enqueue_site_scrape

        job = get_object_or_404(SiteScrapeJob, id=job_id)
        full = bool(
            request.data.get("full")
            or request.data.get("full_recrawl")
            or request.data.get("recrawl")
        )

        if job.status in (
            SiteScrapeJob.Status.CRAWLING,
            SiteScrapeJob.Status.CLASSIFYING,
            SiteScrapeJob.Status.EXTRACTING,
            SiteScrapeJob.Status.PENDING,
        ):
            return Response(
                {"error": "Job is still running."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not full and not job.pages.exists():
            return Response(
                {
                    "error": "No crawled pages to re-extract. Use full re-run or start a new scrape."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        job.status = SiteScrapeJob.Status.PENDING
        job.error_message = ""
        job.stats = {
            **(job.stats or {}),
            "phase": "queued_recrawl" if full else "queued_reextract",
        }
        job.completed_at = None
        job.save(
            update_fields=[
                "status",
                "error_message",
                "stats",
                "completed_at",
                "updated_at",
            ]
        )
        queue_info = enqueue_site_scrape(str(job.id), reextract_only=not full)
        return Response(
            {
                **SiteScrapeJobListSerializer(job).data,
                "queued": queue_info.get("queued", True),
                "queue_mode": queue_info.get("mode"),
                "reextract_only": not full,
                "full_recrawl": full,
            },
            status=status.HTTP_202_ACCEPTED,
        )


class SiteScrapeAttachView(PlatformAdminMixin, APIView):
    """POST /v1/platform/site-scrapes/{job_id}/attach/ — link directory and/or event."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request, job_id):
        from apps.platform.models.site_scrape import SiteScrapeJob
        from apps.platform.services.site_intelligence.publish import (
            attach_site_scrape_job,
        )

        job = get_object_or_404(SiteScrapeJob, id=job_id)
        serializer = SiteScrapeAttachSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        kwargs = {}
        if "directory_entry_id" in serializer.initial_data:
            kwargs["directory_entry_id"] = data.get("directory_entry_id")
        if "event_id" in serializer.initial_data:
            kwargs["event_id"] = data.get("event_id")

        try:
            job = attach_site_scrape_job(job, **kwargs)
        except Exception as exc:
            return Response(
                {"error": str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(SiteScrapeJobListSerializer(job).data)


class SiteScrapePublishView(PlatformAdminMixin, APIView):
    """POST /v1/platform/site-scrapes/{job_id}/publish/ — promote confirmed entities."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request, job_id):
        from apps.events.models import Event
        from apps.platform.models.event_directory import EventDirectoryEntry
        from apps.platform.models.site_scrape import SiteScrapeJob
        from apps.platform.services.site_intelligence.publish import (
            publish_confirmed_site_scrape,
        )

        job = get_object_or_404(SiteScrapeJob, id=job_id)
        serializer = SiteScrapePublishSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        directory_entry = job.directory_entry
        event = job.target_event
        if data.get("directory_entry_id"):
            directory_entry = get_object_or_404(
                EventDirectoryEntry, id=data["directory_entry_id"]
            )
        if data.get("event_id"):
            event = get_object_or_404(Event, id=data["event_id"])

        try:
            result = publish_confirmed_site_scrape(
                job,
                event=event,
                directory_entry=directory_entry,
                seed_signal_handles=data.get("seed_signal_handles", True),
                entity_types=data.get("entity_types"),
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        job.refresh_from_db()
        return Response(
            {
                **result,
                "job": SiteScrapeJobListSerializer(job).data,
            }
        )


class SiteScrapeExtensionCaptureView(PlatformAdminMixin, APIView):
    """POST /v1/platform/site-scrapes/from-extension/ — visual selector capture."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request, *args, **kwargs):
        from django.conf import settings

        from apps.platform.services.site_intelligence.extension_capture import (
            ingest_extension_capture,
        )

        serializer = SiteScrapeExtensionCaptureSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            result = ingest_extension_capture(
                page_url=data["page_url"],
                html=data.get("html") or "",
                text=data.get("text") or "",
                page_title=data.get("page_title") or "",
                entity_type_hint=data.get("entity_type_hint") or "",
                css_selector=data.get("css_selector") or "",
                frame_url=data.get("frame_url") or "",
                directory_entry_id=data.get("directory_entry_id"),
                job_id=data.get("job_id"),
                user=request.user,
                auto_confirm=bool(data.get("auto_confirm")),
                translate_to_english=data.get("translate_to_english", True),
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        import os

        frontend = (
            getattr(settings, "FRONTEND_BASE_URL", None)
            or os.environ.get("FRONTEND_BASE_URL")
            or os.environ.get("NEXT_PUBLIC_APP_URL")
            or "http://localhost:3000"
        ).rstrip("/")
        review_path = f"/platform/site-scrapes/{result['job_id']}"
        result["review_path"] = review_path
        result["review_url"] = f"{frontend}{review_path}"
        return Response(result, status=status.HTTP_201_CREATED)
