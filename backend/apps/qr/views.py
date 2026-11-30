import io
import logging
import zipfile

import qrcode
import qrcode.image.svg
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from datetime import timedelta

from django.db.models import Count
from django.db.models.functions import TruncDate, TruncHour
from django.utils.decorators import method_decorator
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from common.mixins import WorkspaceMemberMixin, WorkspaceModulePermissionMixin
from common.decorators import safe_ratelimit
from common.permissions_service import require_scoped_permission

from apps.events.models import Event
from apps.leads.models import Lead
from apps.leads.serializers.lead_serializer import LeadCreateSerializer
from apps.leads.services.lead_status_service import get_default_status_slug

from .models import QRCode, QRScan, QRType
from .scan_service import process_gate_submit, process_qr_scan
from .serializers import (
    QRCodeCreateSerializer,
    QRCodeSerializer,
    QRCodeUpdateSerializer,
    QRScanSerializer,
    derive_scan_status,
)
from .utils import build_qr_public_url, send_vip_alert
from .qr_activity import (
    build_qr_update_changes,
    log_qr_created,
    log_qr_reverted,
    log_qr_updated,
)

logger = logging.getLogger(__name__)


class EventQRCodeListCreateView(WorkspaceModulePermissionMixin, generics.ListCreateAPIView):
    permission_scope_module = 'assets'
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.request.method == "POST":
            return QRCodeCreateSerializer
        return QRCodeSerializer

    def get_queryset(self):
        return QRCode.objects.filter(
            event_id=self.kwargs["event_id"],
            event__workspace_id=self.kwargs["workspace_id"],
        ).prefetch_related("scans")

    def perform_create(self, serializer):
        event = get_object_or_404(
            Event,
            id=self.kwargs["event_id"],
            workspace_id=self.kwargs["workspace_id"],
        )
        serializer.save(event=event)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        event_id = self.kwargs.get("event_id")
        workspace_id = self.kwargs.get("workspace_id")
        if event_id and workspace_id:
            context["event"] = get_object_or_404(
                Event, id=event_id, workspace_id=workspace_id
            )
        return context

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        instance = serializer.instance
        log_qr_created(instance, user=request.user)
        output = QRCodeSerializer(instance)
        headers = self.get_success_headers(output.data)
        return Response(output.data, status=status.HTTP_201_CREATED, headers=headers)


class EventQRScanLogView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'assets'
    """GET /v1/{workspace_id}/events/{event_id}/qrcodes/scans/ — event scan record log."""

    permission_classes = [permissions.IsAuthenticated]
    DEFAULT_LIMIT = 100
    MAX_LIMIT = 500

    def get(self, request, workspace_id, event_id):
        get_object_or_404(
            Event,
            id=event_id,
            workspace_id=workspace_id,
        )
        status_filter = (request.query_params.get("status") or "all").lower()
        qr_type_filter = (request.query_params.get("qr_type") or "").strip().upper()
        qr_code_id = (request.query_params.get("qr_code_id") or "").strip()
        try:
            limit = min(
                int(request.query_params.get("limit", self.DEFAULT_LIMIT)),
                self.MAX_LIMIT,
            )
        except (TypeError, ValueError):
            limit = self.DEFAULT_LIMIT
        try:
            offset = max(int(request.query_params.get("offset", 0)), 0)
        except (TypeError, ValueError):
            offset = 0

        base_qs = (
            QRScan.objects.filter(
                qr_code__event_id=event_id,
                qr_code__event__workspace_id=workspace_id,
            )
            .select_related("qr_code", "lead")
            .order_by("-scanned_at")
        )

        if status_filter == "repeat":
            base_qs = base_qs.filter(is_unique=False)
        elif status_filter == "vip":
            base_qs = base_qs.filter(
                lead__isnull=False,
                lead__custom_fields_data__tier__iexact="VIP",
            )
        elif status_filter == "lead_saved":
            base_qs = base_qs.filter(lead__isnull=False).exclude(
                lead__custom_fields_data__tier__iexact="VIP",
            )

        if qr_type_filter and qr_type_filter != "ALL":
            if qr_type_filter.startswith("CUSTOM:"):
                custom_name = qr_type_filter[len("CUSTOM:") :]
                base_qs = base_qs.filter(
                    qr_code__type=QRType.CUSTOM,
                    qr_code__custom_type=custom_name,
                )
            else:
                base_qs = base_qs.filter(qr_code__type=qr_type_filter)

        if qr_code_id:
            base_qs = base_qs.filter(qr_code_id=qr_code_id)

        total_scans = base_qs.count()
        page = list(base_qs[offset : offset + limit])

        entries = []
        for i, scan in enumerate(page):
            qr = scan.qr_code
            status_value = derive_scan_status(scan, qr.type)
            tier = (
                (scan.lead.custom_fields_data or {}).get("tier")
                if scan.lead_id
                else None
            )
            entries.append(
                {
                    "id": scan.id,
                    "row_number": total_scans - offset - i,
                    "scanned_at": scan.scanned_at,
                    "qr_code_id": qr.id,
                    "qr_type": qr.type,
                    "qr_custom_type": qr.custom_type,
                    "qr_type_label": (
                        qr.custom_type.strip()
                        if qr.type == "CUSTOM" and qr.custom_type
                        else QRType(qr.type).label
                        if qr.type in QRType.values
                        else qr.type
                    ),
                    "qr_label": qr.label,
                    "attendee_name": scan.lead.display_name if scan.lead_id else None,
                    "company": scan.lead.company if scan.lead_id else None,
                    "device_type": scan.device_type,
                    "os": scan.os,
                    "city": scan.city,
                    "country": scan.country,
                    "status": status_value,
                    "lead_id": scan.lead_id,
                    "is_unique": scan.is_unique,
                    "is_vip": bool(tier and str(tier).upper() == "VIP"),
                }
            )

        return Response(
            {
                "totalScans": total_scans,
                "scans": entries,
                "limit": limit,
                "offset": offset,
            }
        )


def _fill_daily_sparkline(day_counts, days=7):
    """Return [{date, count}] for the last `days` days, filling gaps with zero."""
    today = timezone.localdate()
    by_date = {}
    for row in day_counts:
        d = row.get("date") or row.get("day")
        if d is not None:
            by_date[str(d)] = row.get("count", 0)
    result = []
    for i in range(days - 1, -1, -1):
        d = today - timedelta(days=i)
        key = str(d)
        result.append({"date": key, "count": by_date.get(key, 0)})
    return result


class EventQRAnalyticsView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'assets'
    """GET /v1/{workspace_id}/events/{event_id}/qrcodes/analytics/ — summary sparklines."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        get_object_or_404(
            Event,
            id=event_id,
            workspace_id=workspace_id,
        )
        days = 7
        try:
            days = min(max(int(request.query_params.get("days", 7)), 3), 30)
        except (TypeError, ValueError):
            days = 7

        since = timezone.now() - timedelta(days=days - 1)
        since_date = since.date()

        scans = QRScan.objects.filter(
            qr_code__event_id=event_id,
            qr_code__event__workspace_id=workspace_id,
            scanned_at__date__gte=since_date,
        )

        total_by_day = list(
            scans.annotate(date=TruncDate("scanned_at"))
            .values("date")
            .annotate(count=Count("id"))
            .order_by("date")
        )
        unique_by_day = list(
            scans.filter(is_unique=True)
            .annotate(date=TruncDate("scanned_at"))
            .values("date")
            .annotate(count=Count("id"))
            .order_by("date")
        )

        codes = QRCode.objects.filter(
            event_id=event_id,
            event__workspace_id=workspace_id,
            created_at__date__gte=since_date,
        )
        active_by_day = list(
            codes.annotate(date=TruncDate("created_at"))
            .values("date")
            .annotate(count=Count("id"))
            .order_by("date")
        )

        return Response(
            {
                "sparkline_total": _fill_daily_sparkline(total_by_day, days),
                "sparkline_unique": _fill_daily_sparkline(unique_by_day, days),
                "sparkline_active": _fill_daily_sparkline(active_by_day, days),
            }
        )


class QRCodeDetailView(WorkspaceModulePermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_scope_module = 'assets'
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return QRCodeUpdateSerializer
        return QRCodeSerializer

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        changes = build_qr_update_changes(instance, serializer.validated_data)
        self.perform_update(serializer)
        if changes:
            log_qr_updated(serializer.instance, user=request.user, changes=changes)
        output = QRCodeSerializer(serializer.instance)
        return Response(output.data)

    def partial_update(self, request, *args, **kwargs):
        kwargs["partial"] = True
        return self.update(request, *args, **kwargs)

    def get_queryset(self):
        return QRCode.objects.filter(
            event__workspace_id=self.kwargs["workspace_id"],
        ).prefetch_related("scans")

    def perform_destroy(self, instance):
        from .qr_activity import log_qr_activity

        instance.is_enabled = False
        instance.save(update_fields=["is_enabled"])
        log_qr_activity(
            instance,
            user=self.request.user,
            action="qr_disabled",
            details=f'QR code "{instance.label}" was disabled',
            changes={
                "is_enabled": {
                    "old": True,
                    "new": False,
                    "old_summary": "Active",
                    "new_summary": "Disabled",
                }
            },
        )


class QRCodeActivityLogView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'assets'
    """GET /v1/{workspace_id}/qrcodes/{pk}/activity/"""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        qr = get_object_or_404(
            QRCode,
            pk=pk,
            event__workspace_id=workspace_id,
        )
        from apps.events.services.event_activity import serialize_activity_actor
        from apps.qr.models import QRCodeActivity

        rows = (
            QRCodeActivity.objects.filter(qr_code=qr)
            .select_related("user")
            .order_by("-created_at")[:50]
        )
        activities = []
        for act in rows:
            actor = serialize_activity_actor(act.user)
            activities.append(
                {
                    "id": str(act.id),
                    "action": act.action,
                    "created_at": act.created_at.isoformat() if act.created_at else None,
                    "created_by": actor["name"],
                    "created_by_email": actor["email"],
                    "created_by_avatar_url": actor["avatar_url"],
                    "details": act.details or "",
                    "changes": act.changes or {},
                }
            )
        return Response(activities)


class QRCodeRevertView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'assets'

    def get_required_permission_action(self):
        return 'edit'
    """POST /v1/{workspace_id}/qrcodes/{pk}/revert/ — restore previous field values."""

    permission_classes = [permissions.IsAuthenticated]

    REVERTABLE_ACTIONS = {"qr_updated", "qr_reverted"}

    def post(self, request, workspace_id, pk):
        activity_id = request.data.get("activity_id")
        if not activity_id:
            return Response(
                {"detail": "activity_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        qr = get_object_or_404(
            QRCode,
            pk=pk,
            event__workspace_id=workspace_id,
        )
        from apps.qr.models import QRCodeActivity

        source = get_object_or_404(
            QRCodeActivity,
            id=activity_id,
            qr_code=qr,
        )
        if source.action not in self.REVERTABLE_ACTIONS:
            return Response(
                {"detail": "This history entry cannot be reverted."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        revert_payload = {}
        revert_changes = {}
        for field, entry in (source.changes or {}).items():
            if field.startswith("_"):
                continue
            if "old" not in entry:
                continue
            old_value = entry["old"]
            current_value = getattr(qr, field, None)
            if field == "design_config":
                import json

                if json.dumps(current_value or {}, sort_keys=True) == json.dumps(
                    old_value or {}, sort_keys=True
                ):
                    continue
            elif current_value == old_value:
                continue

            revert_payload[field] = old_value
            revert_changes[field] = {
                "old": current_value,
                "new": old_value,
            }
            if field == "design_config":
                from .qr_activity import summarize_design

                revert_changes[field]["old_summary"] = summarize_design(current_value)
                revert_changes[field]["new_summary"] = summarize_design(old_value)

        if not revert_payload:
            return Response(
                {"detail": "Already at this version."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = QRCodeUpdateSerializer(qr, data=revert_payload, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        qr.refresh_from_db()

        log_qr_reverted(
            qr,
            user=request.user,
            changes=revert_changes,
            source_activity_id=str(source.id),
        )

        return Response(
            QRCodeSerializer(
                QRCode.objects.prefetch_related("scans").get(pk=qr.pk)
            ).data
        )


class QRCodeExportView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'assets'
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        qr_obj = get_object_or_404(
            QRCode,
            pk=pk,
            event__workspace_id=workspace_id,
        )
        # Use export_format — DRF reserves the `format` query param for content negotiation.
        fmt = request.query_params.get("export_format", "png")
        qr_url = build_qr_public_url(qr_obj.slug)

        if fmt == "svg":
            factory = qrcode.image.svg.SvgImage
            img = qrcode.make(qr_url, image_factory=factory)
            resp = HttpResponse(content_type="image/svg+xml")
            img.save(resp)
            resp["Content-Disposition"] = (
                f'attachment; filename="{qr_obj.slug}.svg"'
            )
        else:
            img = qrcode.make(qr_url)
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            resp = HttpResponse(buf.getvalue(), content_type="image/png")
            resp["Content-Disposition"] = (
                f'attachment; filename="{qr_obj.slug}.png"'
            )
        return resp


class QRCodeBulkExportView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'assets'
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        qr_codes = QRCode.objects.filter(
            event_id=event_id,
            event__workspace_id=workspace_id,
            is_enabled=True,
        )
        if not qr_codes.exists():
            return Response(
                {"detail": "No active QR codes for this event."},
                status=status.HTTP_404_NOT_FOUND,
            )

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for qr_obj in qr_codes:
                qr_url = build_qr_public_url(qr_obj.slug)
                img = qrcode.make(qr_url)
                img_buf = io.BytesIO()
                img.save(img_buf, format="PNG")
                safe_label = qr_obj.label.replace(" ", "_").replace("/", "-")
                filename = f"{qr_obj.type}-{safe_label}.png"
                zf.writestr(filename, img_buf.getvalue())

        buf.seek(0)
        resp = HttpResponse(buf.read(), content_type="application/zip")
        resp["Content-Disposition"] = 'attachment; filename="qr-codes.zip"'
        return resp


class QRCodeScansView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'assets'
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        qr = get_object_or_404(QRCode, pk=pk, event__workspace_id=workspace_id)
        scans = qr.scans.all()
        now = timezone.now()

        days = 30
        try:
            days = min(max(int(request.query_params.get("days", 30)), 1), 365)
        except (TypeError, ValueError):
            days = 30
        since = now - timedelta(days=days)

        filtered = scans.filter(scanned_at__gte=since)

        return Response(
            {
                "totalScans": filtered.count(),
                "uniqueScans": filtered.filter(is_unique=True).count(),
                "repeatScans": filtered.filter(is_unique=False).count(),
                "byHour": list(
                    filtered.filter(scanned_at__gte=now - timedelta(hours=24))
                    .annotate(hour=TruncHour("scanned_at"))
                    .values("hour")
                    .annotate(count=Count("id"))
                    .order_by("hour")
                ),
                "byDay": list(
                    filtered.annotate(date=TruncDate("scanned_at"))
                    .values("date")
                    .annotate(count=Count("id"))
                    .order_by("date")
                ),
                "byDayUnique": list(
                    filtered.filter(is_unique=True)
                    .annotate(date=TruncDate("scanned_at"))
                    .values("date")
                    .annotate(count=Count("id"))
                    .order_by("date")
                ),
                "byDevice": list(
                    filtered.values("device_type").annotate(count=Count("id"))
                ),
                "byCountry": list(
                    filtered.values("country")
                    .annotate(count=Count("id"))
                    .order_by("-count")[:10]
                ),
                "recentScans": QRScanSerializer(
                    filtered.order_by("-scanned_at")[:20],
                    many=True,
                ).data,
            }
        )


class QRScanLookupView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'leads'

    def get_required_permission_action(self):
        return 'read'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        lead_slug = (request.data.get("slug") or "").strip()
        event_id = (request.data.get("event_id") or "").strip()
        if not event_id:
            return Response(
                {"error": "event_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        leads = Lead.objects.filter(event_id=event_id, workspace_id=workspace_id)
        lead = None
        if lead_slug:
            # Passes now encode only the code; a code read off the badge may be typed in any case.
            lead = leads.filter(slug=lead_slug).first() or leads.filter(slug__iexact=lead_slug).first()
        if lead is None and lead_slug:
            # Hosted events also issue ticket codes; accept those at the same scanner.
            from apps.events.models.hosting import EventParticipant

            participant = (
                EventParticipant.objects.filter(
                    event_id=event_id, workspace_id=workspace_id,
                    ticket_code__iexact=lead_slug, lead__isnull=False,
                )
                .select_related("lead")
                .first()
            )
            lead = participant.lead if participant else None
        if lead is None:
            raise Http404("No attendee matches this code.")
        checked_in = bool((lead.custom_fields_data or {}).get("checked_in"))
        return Response(
            {
                "lead_id": str(lead.id),
                "name": lead.display_name,
                "email": lead.email or "",
                "company": lead.company or "",
                "tier": (lead.custom_fields_data or {}).get("tier"),
                "source": lead.source,
                "event_id": str(lead.event_id) if lead.event_id else None,
                "checked_in": checked_in,
                "slug": lead.slug or lead_slug,
            }
        )


class QRCheckinView(WorkspaceMemberMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        workspace_id = self.check_workspace_membership(request)
        action = request.data.get("action", "checkin")
        perm_action = 'create' if action == 'add_lead' else 'edit'
        require_scoped_permission(request.user, workspace_id, 'leads', perm_action)

        lead_id = request.data.get("lead_id")
        qr_code_id = request.data.get("qr_code_id")
        action = request.data.get("action", "checkin")

        lead = get_object_or_404(Lead, pk=lead_id, workspace_id=workspace_id)
        qr = None
        if qr_code_id:
            qr = get_object_or_404(
                QRCode,
                pk=qr_code_id,
                event__workspace_id=workspace_id,
            )

        custom = dict(lead.custom_fields_data or {})
        was_checked_in = bool(custom.get("checked_in"))
        custom["checked_in"] = True
        lead.custom_fields_data = custom
        lead.save(update_fields=["custom_fields_data"])

        if not was_checked_in:
            from apps.leads.services.lead_event_attendance import log_lead_checkin

            log_lead_checkin(lead, user=request.user)

        # Owned events keep an attendee record; mirror the check-in there too.
        try:
            from apps.events.services.hosting import sync_checkin_from_lead

            sync_checkin_from_lead(lead, user=request.user)
        except Exception:
            logger.exception("Attendee check-in sync failed for lead %s", lead.id)

        if (lead.custom_fields_data or {}).get("tier") == "VIP" and qr:
            send_vip_alert(lead, qr)

        if action == "add_lead" and lead.email and lead.person_id:
            person = lead.person
            existing = Lead.objects.filter(
                workspace_id=workspace_id,
                person=person,
                source="qr",
            ).exclude(pk=lead.pk)
            if not existing.exists():
                data = {
                    "email": lead.email,
                    "person": str(person.id),
                    "event": str(lead.event_id) if lead.event_id else None,
                    "first_name": lead.first_name or lead.display_name,
                    "last_name": lead.last_name or "",
                    "display_name": lead.display_name,
                    "company": lead.company,
                    "source": "qr",
                    "status": get_default_status_slug(workspace_id),
                }
                serializer = LeadCreateSerializer(
                    data=data,
                    context={"workspace_id": workspace_id},
                )
                if serializer.is_valid():
                    serializer.save(
                        workspace_id=workspace_id,
                        workspace_assignment_source="explicit",
                        captured_by=request.user,
                    )

        return Response(
            {
                "status": "ok",
                "lead_id": str(lead.id),
                "checked_in": True,
                "already_checked_in": was_checked_in,
                "name": lead.display_name,
                "event_id": str(lead.event_id) if lead.event_id else None,
            }
        )


class QRPublicMetaView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        from .scan_service import get_qr_or_none, qr_redirect_blocked_reason

        qr = get_qr_or_none(slug)
        if not qr:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        blocked = qr_redirect_blocked_reason(qr)
        return Response(
            {
                "slug": qr.slug,
                "label": qr.label,
                "gated": qr.gated,
                "blocked": blocked,
                "type": qr.type,
            }
        )


@method_decorator(safe_ratelimit(key='ip', rate='120/h', method='GET'), name='dispatch')
class QRPublicScanView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        result = process_qr_scan(request, slug)
        if result["action"] == "not_found":
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        if result["action"] == "expired":
            return Response({"detail": "Expired."}, status=status.HTTP_410_GONE)
        return Response(result)


@method_decorator(safe_ratelimit(key='ip', rate='60/h', method='POST'), name='dispatch')
class QRPublicGateView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request, slug):
        email = (request.data.get("email") or "").strip()
        if not email:
            return Response(
                {"detail": "Email is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        result = process_gate_submit(request, slug, email)
        if result["action"] == "not_found":
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        if result["action"] == "expired":
            return Response({"detail": "Expired."}, status=status.HTTP_410_GONE)
        if result["action"] == "error":
            return Response(
                {"detail": result.get("message", "Invalid request.")},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(result)
