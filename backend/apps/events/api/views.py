# event-management/backend/apps/events/api/views.py
import logging

from rest_framework import generics, permissions, status, viewsets
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from django.db.models import (
    Count,
    DecimalField,
    F,
    IntegerField,
    OuterRef,
    Q,
    Subquery,
    Sum,
    Value,
)
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from datetime import datetime
from common.decorators import safe_ratelimit
from common.mixins import WorkspaceMemberMixin, WorkspaceModulePermissionMixin
from ..models.event import Event, EventAssetGroup
from ..services.event_lifecycle import auto_complete_past_events_for_workspace
from ..services.list_cache import (
    active_events_list_cacheable,
    get_cached_active_events_list,
    invalidate_workspace_active_events_cache,
)
from .serializers import (
    EventSerializer,
    EventAssetGroupSerializer,
    PublicEventLandingSerializer,
)
from apps.workspaces.models import Workspace
from apps.expenses.models.expense import Expense, ExpenseStatus
from apps.landing_pages.services import apply_landing_template_to_event
from apps.landing_pages.models import LandingPage
from apps.leads.models import DemoBooking, Lead

logger = logging.getLogger(__name__)


def _event_metric_annotations():
    """Per-event metrics via subqueries (avoids multi-join row explosion)."""
    # Distinct people: repeat captures of the same person are duplicates.
    leads_sq = (
        Lead.objects.filter(event_id=OuterRef("pk"))
        .order_by()
        .values("event_id")
        .annotate(_c=Count("person_id", distinct=True))
        .values("_c")[:1]
    )
    lead_rows_sq = (
        Lead.objects.filter(event_id=OuterRef("pk"))
        .order_by()
        .values("event_id")
        .annotate(_c=Count("id"))
        .values("_c")[:1]
    )
    demos_sq = (
        DemoBooking.objects.filter(workspace_event_id=OuterRef("pk"))
        .order_by()
        .values("workspace_event_id")
        .annotate(_c=Count("id"))
        .values("_c")[:1]
    )
    expenses_sq = (
        Expense.objects.filter(
            event_id=OuterRef("pk"),
            status=ExpenseStatus.APPROVED,
        )
        .order_by()
        .values("event_id")
        .annotate(_s=Sum("amount_base"))
        .values("_s")[:1]
    )
    return {
        "actual_leads": Coalesce(
            Subquery(leads_sq, output_field=IntegerField()),
            Value(0),
        ),
        "_lead_rows": Coalesce(
            Subquery(lead_rows_sq, output_field=IntegerField()),
            Value(0),
        ),
        "actual_demo_bookings": Coalesce(
            Subquery(demos_sq, output_field=IntegerField()),
            Value(0),
        ),
        "_actual_expenses_sum": Coalesce(
            Subquery(
                expenses_sq,
                output_field=DecimalField(max_digits=14, decimal_places=2),
            ),
            Value(0),
            output_field=DecimalField(max_digits=14, decimal_places=2),
        ),
    }


class WorkspaceEventListPagination(PageNumberPagination):
    """Allow larger page_size for dropdowns (e.g. budget linked event)."""

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 500


class EventListCreateView(WorkspaceModulePermissionMixin, generics.ListCreateAPIView):
    permission_module = 'event'
    serializer_class = EventSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = WorkspaceEventListPagination

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        auto_complete_past_events_for_workspace(workspace_id)
        queryset = (
            Event.objects
            .filter(workspace_id=workspace_id)
            .annotate(**_event_metric_annotations())
        )

        # Filters: segment (events list tabs) or legacy status
        segment = self.request.query_params.get("segment")
        if segment == "completed":
            queryset = queryset.filter(status=Event.EventStatus.COMPLETED)
        elif segment == "active":
            queryset = queryset.filter(status=Event.EventStatus.ACTIVE)
        elif segment == "all":
            # All events tab — no status filter
            pass
        else:
            status = self.request.query_params.get("status")
            if status and status not in ("all", ""):
                queryset = queryset.filter(status=status)

        category = self.request.query_params.get('category')
        if category and category != 'all':
            queryset = queryset.filter(category_id=category)

        objective = self.request.query_params.get('objective')
        if objective and objective != 'all':
            queryset = queryset.filter(event_goals__has_key=objective)

        event_type = self.request.query_params.get('event_type')
        if event_type and event_type != 'all':
            queryset = queryset.filter(event_type_id=event_type)

        team_id = self.request.query_params.get('team_id')
        if team_id and team_id != 'all':
            queryset = queryset.filter(team_id=team_id)

        # Owned vs sponsored (custom_fields_data.event_participation).
        # Missing/legacy values are treated as sponsored (matches is_sponsored_from_custom_fields).
        participation = self.request.query_params.get("participation")
        if participation == "owned":
            queryset = queryset.filter(
                custom_fields_data__event_participation="owned"
            )
        elif participation == "sponsored":
            # Use contains + negate so rows missing the key are kept (exclude on
            # nested JSON keys drops NULL/missing in PostgreSQL).
            queryset = queryset.exclude(
                custom_fields_data__contains={"event_participation": "owned"}
            )

        # Search filter
        search = self.request.query_params.get('search')
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search) |
                Q(description__icontains=search) |
                Q(venue_name__icontains=search) |
                Q(city__icontains=search)
            )

        return queryset.select_related(
            'team', 'category', 'event_type', 'workspace', 'landing_page_template',
            'owned_landing_page',
            'event_subtype', 'external_lead_template', 'internal_lead_template',
            'budget', 'owner',
        )

    def list(self, request, *args, **kwargs):
        workspace_id = self.kwargs.get('workspace_id')
        if active_events_list_cacheable(request):
            payload = get_cached_active_events_list(self, request, workspace_id)
            return Response(payload)
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        workspace = get_object_or_404(Workspace, id=workspace_id)
        
        # Check if owner is provided in the data (as ID)
        owner_id = self.request.data.get('owner')
        if owner_id:
            event = serializer.save(workspace=workspace, owner_id=owner_id)
        else:
            event = serializer.save(workspace=workspace, owner=self.request.user)

        template_id = self.request.data.get("landing_page_template")
        if template_id in ("", None):
            template_id = None
        apply_landing_template_to_event(
            event,
            template_id=template_id,
            name=f"{(event.name or 'Event').strip()} landing"[:255],
            created_by=self.request.user if self.request.user.is_authenticated else None,
        )

        from apps.events.services.company_participation import is_sponsored_from_custom_fields
        from apps.forms.services.form_templates import provision_registration_form_for_event
        from apps.landing_pages.services import attach_registration_form_to_event_landing

        if not is_sponsored_from_custom_fields(event.custom_fields_data):
            reg_form = provision_registration_form_for_event(
                event,
                created_by=self.request.user,
            )
            if reg_form:
                attach_registration_form_to_event_landing(event, str(reg_form.id))

        invalidate_workspace_active_events_cache(workspace_id)

        landing_payload = self.request.data.get("landing_page")
        if isinstance(landing_payload, dict) and landing_payload.get("enabled") is False:
            settings = dict(event.landing_page or {})
            settings["enabled"] = False
            event.landing_page = settings
            event.save(update_fields=["landing_page", "updated_at"])

        # Sync to Google Calendar automatically if enabled
        from apps.integrations.services.calendar_service import CalendarService
        if event.calendar_sync_enabled:
            print(f"[DEBUG] View: Triggering Google Calendar sync for new event {event.id}")
            try:
                CalendarService.sync_event_to_google_calendar(event, self.request.user, workspace)
            except Exception as e:
                print(f"[ERROR] View: Google Calendar sync call failed: {str(e)}")

        # Sync to Microsoft Calendar automatically if enabled
        from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService
        if event.calendar_sync_enabled:
            try:
                MicrosoftCalendarService.sync_event_to_microsoft_calendar(event, self.request.user, workspace)
            except Exception as e:
                logger.debug("Microsoft Calendar sync on create skipped/failed: %s", e)

        from apps.events.services.event_activity import log_event_activity

        log_event_activity(
            event,
            user=self.request.user,
            action="event_created",
            details=f'Event "{event.name}" was created',
        )

class EventDetailView(WorkspaceModulePermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_module = 'event'
    serializer_class = EventSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        return (
            Event.objects
            .filter(workspace_id=workspace_id)
            .annotate(**_event_metric_annotations())
            .select_related(
                'team',
                'category',
                'event_type',
                'workspace',
                'landing_page_template',
                'owned_landing_page',
                'budget',
            )
        )

    def get_object(self):
        workspace_id = self.kwargs.get("workspace_id")
        auto_complete_past_events_for_workspace(workspace_id)
        event = super().get_object()
        from apps.landing_pages.services import (
            ensure_event_landing_template_link,
            ensure_event_owned_landing_page,
            ensure_workspace_default_landing_page,
        )

        workspace = getattr(event, "workspace", None)
        if workspace is not None:
            ensure_workspace_default_landing_page(workspace)
        if ensure_event_landing_template_link(event):
            event.refresh_from_db()
        if ensure_event_owned_landing_page(event):
            event.refresh_from_db()
        return event

    def perform_update(self, serializer):
        # Store old cover image for cleanup
        old_instance = self.get_object()
        old_cover_image = old_instance.cover_image

        old_data = {}
        for field in serializer.validated_data:
            try:
                val = getattr(old_instance, field)
                if hasattr(val, "id"):
                    old_data[field] = str(val.id)
                else:
                    old_data[field] = val
            except AttributeError:
                pass

        event = serializer.save()
        workspace_id = self.kwargs.get('workspace_id')
        workspace = get_object_or_404(Workspace, id=workspace_id)

        from apps.landing_pages.services import (
            refresh_event_landing_hydration,
            sync_event_owned_landing_page_from_document,
        )

        # The landing editor sends the full document. Do not copy the event
        # description back into blocks the user just cleared. Fact sync still
        # runs when the event form itself is saved.
        if "landing_document" not in self.request.data:
            refresh_event_landing_hydration(event)
        raw_name = self.request.data.get("landing_page_name")
        page_name = (
            str(raw_name).strip()[:255] if raw_name not in (None, "") else None
        )
        sync_event_owned_landing_page_from_document(
            event,
            name=page_name,
            created_by=(
                self.request.user if self.request.user.is_authenticated else None
            ),
        )
        
        # If thumbnail was replaced or removed, delete the old attachment record (triggers S3 deletion)
        if old_cover_image and old_cover_image != event.cover_image:
            from apps.attachments.models import Attachment
            Attachment.objects.filter(
                module='event_thumbnail', 
                module_id=str(event.id), 
                preview_url=old_cover_image
            ).delete()
            print(f"[DEBUG] View: Cleaned up old thumbnail for event {event.id}")

        # Sync update to Google Calendar automatically if enabled
        from apps.integrations.services.calendar_service import CalendarService
        if event.calendar_sync_enabled:
            print(f"[DEBUG] View: Triggering Google Calendar sync for UPDATED event {event.id}")
            try:
                CalendarService.sync_event_to_google_calendar(event, self.request.user, workspace)
            except Exception as e:
                print(f"[ERROR] View: Google Calendar update sync call failed: {str(e)}")

        # Sync update to Microsoft Calendar automatically if enabled
        from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService
        if event.calendar_sync_enabled:
            try:
                MicrosoftCalendarService.sync_event_to_microsoft_calendar(event, self.request.user, workspace)
            except Exception as e:
                logger.debug("Microsoft Calendar sync on update skipped/failed: %s", e)

        try:
            from apps.notifications.emitters import emit_notification_event
            event_type = 'event.cancelled' if event.status == 'cancelled' else 'event.updated'
            emit_notification_event(
                workspace_id=workspace_id,
                event_type=event_type,
                payload={
                    'event_id': str(event.id),
                    'actor_id': str(self.request.user.id),
                    'target_url': f'/events/{workspace_id}/{event.id}',
                },
            )
        except Exception:
            pass

        from apps.events.services.event_activity import (
            build_event_update_changes,
            format_event_update_details,
            log_event_activity,
        )

        changes = build_event_update_changes(old_instance, serializer.validated_data)

        if changes:
            log_event_activity(
                event,
                user=self.request.user,
                action="event_updated",
                details=format_event_update_details(
                    changes, event_name=event.name
                ),
                changes=changes,
            )
        elif "status" in serializer.validated_data:
            from apps.events.services.event_activity import normalize_event_field_value

            log_event_activity(
                event,
                user=self.request.user,
                action="status_changed",
                details=f"Status changed to {event.status}",
                changes={
                    "status": {
                        "old": normalize_event_field_value(old_data.get("status")),
                        "new": normalize_event_field_value(event.status),
                    }
                },
            )

        invalidate_workspace_active_events_cache(workspace_id)

    def perform_destroy(self, instance):
        # 1a. Sync deletion to Google Calendar
        if instance.google_calendar_event_id:
            self._delete_from_google_calendar(instance)

        # 1b. Sync deletion to Microsoft Calendar
        if getattr(instance, 'microsoft_calendar_event_id', None):
            self._delete_from_microsoft_calendar(instance)
        
        # 2. Delete associated attachments (this triggers S3 deletion signal in Attachment model)
        from apps.attachments.models import Attachment
        thumbnail_attachments = Attachment.objects.filter(module='event_thumbnail', module_id=str(instance.id))
        count = thumbnail_attachments.count()
        thumbnail_attachments.delete()
        print(f"[DEBUG] View: Deleted {count} thumbnail attachments for event {instance.id}")

        workspace_id = self.kwargs.get('workspace_id')
        invalidate_workspace_active_events_cache(workspace_id)

        # 3. Finally delete the event
        instance.delete()

    def _delete_from_google_calendar(self, event):
        """Delete event from Google Calendar."""
        from apps.integrations.services.calendar_service import CalendarService

        try:
            workspace = event.workspace
            user = event.owner if event.owner else self.request.user

            oauth_token = CalendarService.get_workspace_google_token(workspace, user)
            if not oauth_token:
                return

            access_token = CalendarService.ensure_valid_token(oauth_token)
            CalendarService.delete_calendar_event(access_token, event.google_calendar_event_id)
            
        except Exception as e:
            # Just log, don't prevent deletion of local event
            print(f"Failed to delete Google Calendar event: {str(e)}")

    def _delete_from_microsoft_calendar(self, event):
        """Delete event from Microsoft Calendar."""
        from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService

        try:
            workspace = event.workspace
            user = event.owner if event.owner else self.request.user

            oauth_token = MicrosoftCalendarService.get_workspace_microsoft_token(workspace, user)
            if not oauth_token:
                return

            access_token = MicrosoftCalendarService.ensure_valid_token(oauth_token)
            MicrosoftCalendarService.delete_calendar_event(
                access_token, event.microsoft_calendar_event_id
            )
        except Exception as e:
            logger.debug("Failed to delete Microsoft Calendar event: %s", e)


class EventApplyLandingTemplateView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'event'

    def get_required_permission_action(self):
        return 'edit'
    """
    Apply a workspace landing template to an event (or workspace default).
    POST /v1/{workspace_id}/events/{pk}/landing/apply-template/
    Body: { "template_id": "<uuid>" | null }
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        event = get_object_or_404(Event, id=pk, workspace_id=workspace_id)

        template_id = request.data.get("template_id")

        # Validation 1: template_id is required
        if not template_id:
            return Response(
                {
                    "template_id": [
                        "This field is required."
                    ]
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Validation 2: template must exist in this workspace
        template = LandingPage.objects.filter(
            id=template_id,
            workspace_id=workspace_id,
            event__isnull=True,
        ).first()

        if not template:
            return Response(
                {
                    "template_id": [
                        "Invalid template_id."
                    ]
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_name = request.data.get("name")
        name = str(raw_name).strip() if raw_name is not None else None
        from django.core.exceptions import ObjectDoesNotExist

        try:
            owned = event.owned_landing_page
        except (ObjectDoesNotExist, AttributeError):
            owned = None
        if owned is None and not name:
            return Response(
                {"name": ["Enter a landing page name."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        apply_landing_template_to_event(
            event,
            template_id=template_id,
            name=name,
            created_by=request.user if request.user.is_authenticated else None,
        )
        event = (
            Event.objects.select_related(
                "landing_page_template",
                "owned_landing_page",
                "workspace",
            )
            .filter(pk=event.pk)
            .first()
        )
        return Response(EventSerializer(event).data)


@method_decorator(safe_ratelimit(key="user", rate="30/h", method="POST"), name="dispatch")
class EventLandingRefineFromPromptView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'event'

    def get_required_permission_action(self):
        return 'edit'
    """POST /v1/{workspace_id}/events/{pk}/landing/refine-from-prompt/"""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        from apps.landing_pages.services.landing_generator import (
            is_ai_available,
            refine_event_landing_from_prompt,
        )
        from apps.events.services.event_landing_ai_chat import append_chat_message

        if not is_ai_available():
            return Response(
                {"detail": "AI landing page editing is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        event = get_object_or_404(Event, id=pk, workspace_id=workspace_id)
        prompt = str(request.data.get("prompt") or "").strip()
        if len(prompt) < 3:
            return Response(
                {"detail": "Prompt must be at least 3 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        append_chat_message(event, "user", prompt)
        event.refresh_from_db()

        try:
            updated = refine_event_landing_from_prompt(event=event, prompt=prompt)
            assistant_text = (
                "Done — I updated the landing page. Review the canvas and save when ready."
            )
            messages = append_chat_message(updated, "assistant", assistant_text)
        except ValueError as exc:
            messages = append_chat_message(event, "assistant", str(exc))
            return Response(
                {"detail": str(exc), "messages": messages},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except RuntimeError as exc:
            messages = append_chat_message(event, "assistant", str(exc))
            return Response(
                {"detail": str(exc), "messages": messages},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except Exception:
            logger.exception("Event landing AI refine failed for event %s", pk)
            err = "Could not apply AI changes. Please try again."
            messages = append_chat_message(event, "assistant", err)
            return Response(
                {"detail": err, "messages": messages},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            {
                "landing_document": updated.landing_document,
                "messages": messages,
            }
        )


class EventLandingAiChatView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'event'
    """GET /v1/{workspace_id}/events/{pk}/landing/ai-chat/"""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        from apps.events.services.event_landing_ai_chat import get_chat_history

        event = get_object_or_404(Event, id=pk, workspace_id=workspace_id)
        messages = get_chat_history(event, seed_welcome=True)
        return Response({"messages": messages})


class EventCompleteView(WorkspaceModulePermissionMixin, APIView):
    """
    Mark an active event as completed.
    POST /v1/{workspace_id}/events/{pk}/complete/
    """

    permission_module = 'event'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'edit'

    def post(self, request, workspace_id, pk):
        event = get_object_or_404(Event, id=pk, workspace_id=workspace_id)
        # Idempotent: already completed is a success (avoids false errors after
        # a prior save when a post-complete side effect failed).
        if event.status == Event.EventStatus.COMPLETED:
            serializer = EventSerializer(event)
            return Response(
                {"message": "Event already completed", "event": serializer.data},
                status=status.HTTP_200_OK,
            )
        if event.status != Event.EventStatus.ACTIVE:
            return Response(
                {"error": "Only active events can be marked as completed."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        event.status = Event.EventStatus.COMPLETED
        event.save(update_fields=["status", "updated_at"])
        from apps.events.services.event_activity import log_event_activity

        log_event_activity(
            event,
            user=request.user,
            action="event_completed",
            details=f'Event "{event.name}" was marked as completed',
            changes={"status": {"old": Event.EventStatus.ACTIVE, "new": event.status}},
        )
        try:
            from apps.pre_event_signals.tasks import generate_post_event_accuracy_report

            generate_post_event_accuracy_report.delay(str(event.id))
        except Exception:
            logger.exception(
                "Post-complete accuracy report failed for event %s", event.id
            )
        invalidate_workspace_active_events_cache(workspace_id)
        if event.calendar_sync_enabled:
            from apps.integrations.services.calendar_service import CalendarService
            workspace = get_object_or_404(Workspace, id=workspace_id)
            try:
                CalendarService.sync_event_to_google_calendar(event, request.user, workspace)
            except Exception:
                pass

        if event.calendar_sync_enabled:
            from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService
            workspace = get_object_or_404(Workspace, id=workspace_id)
            try:
                MicrosoftCalendarService.sync_event_to_microsoft_calendar(event, request.user, workspace)
            except Exception as e:
                logger.debug("Microsoft Calendar sync on complete skipped/failed: %s", e)
        serializer = EventSerializer(event)
        return Response(
            {"message": "Event marked as completed", "event": serializer.data},
            status=status.HTTP_200_OK,
        )


class EventReopenView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'event'

    def get_required_permission_action(self):
        return 'edit'
    """
    Move a completed event back to active.
    POST /v1/{workspace_id}/events/{pk}/reopen/
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        event = get_object_or_404(Event, id=pk, workspace_id=workspace_id)
        if event.status != Event.EventStatus.COMPLETED:
            return Response(
                {"error": "Only completed events can be reopened."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        event.status = Event.EventStatus.ACTIVE
        event.save()
        from apps.events.services.event_activity import log_event_activity

        log_event_activity(
            event,
            user=request.user,
            action="event_reopened",
            details=f'Event "{event.name}" was reopened',
            changes={"status": {"old": Event.EventStatus.COMPLETED, "new": event.status}},
        )
        invalidate_workspace_active_events_cache(workspace_id)
        if event.calendar_sync_enabled:
            from apps.integrations.services.calendar_service import CalendarService
            workspace = get_object_or_404(Workspace, id=workspace_id)
            try:
                CalendarService.sync_event_to_google_calendar(event, request.user, workspace)
            except Exception:
                pass

        if event.calendar_sync_enabled:
            from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService
            workspace = get_object_or_404(Workspace, id=workspace_id)
            try:
                MicrosoftCalendarService.sync_event_to_microsoft_calendar(event, request.user, workspace)
            except Exception as e:
                logger.debug("Microsoft Calendar sync on reopen skipped/failed: %s", e)
        serializer = EventSerializer(event)
        return Response(
            {"message": "Event is active again", "event": serializer.data},
            status=status.HTTP_200_OK,
        )


class EventActivityLogView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'event'
    """List activity log for a specific event."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        event = get_object_or_404(
            Event.objects.select_related("owner"),
            id=event_id,
            workspace_id=workspace_id,
        )
        from apps.events.models.event_activity import EventActivity
        from apps.events.services.event_activity import serialize_activity_actor

        db_activities = (
            EventActivity.objects.filter(event=event)
            .select_related("user")
            .order_by("-created_at")
        )

        activities = []
        for act in db_activities:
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

        if not activities:
            owner_actor = serialize_activity_actor(event.owner)
            if event.created_at:
                activities.append(
                    {
                        "id": f"{event.id}_created",
                        "action": "event_created",
                        "created_at": event.created_at.isoformat(),
                        "created_by": owner_actor["name"],
                        "created_by_email": owner_actor["email"],
                        "created_by_avatar_url": owner_actor["avatar_url"],
                        "details": f'Event "{event.name}" was created',
                        "changes": {},
                    }
                )
            if event.updated_at and event.updated_at != event.created_at:
                activities.append(
                    {
                        "id": f"{event.id}_updated",
                        "action": "event_updated",
                        "created_at": event.updated_at.isoformat(),
                        "created_by": owner_actor["name"],
                        "created_by_email": owner_actor["email"],
                        "created_by_avatar_url": owner_actor["avatar_url"],
                        "details": f'Event "{event.name}" was updated',
                        "changes": {},
                    }
                )

        return Response(activities)


class SyncAllEventsView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'event'

    def get_required_permission_action(self):
        return 'edit'
    """
    Sync all workspace events to Google Calendar and Microsoft Calendar.
    POST /v1/{workspace_id}/events/sync-all/
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        workspace = get_object_or_404(Workspace, id=workspace_id)
        events = Event.objects.filter(workspace=workspace, calendar_sync_enabled=True)
        
        from apps.integrations.services.calendar_service import CalendarService
        from apps.integrations.services.microsoft_calendar_service import MicrosoftCalendarService
        from apps.integrations.services.credential_resolver import get_active_connection
        
        has_google = bool(get_active_connection(workspace.id, 'google-calendar', user=request.user))
        has_microsoft = bool(get_active_connection(workspace.id, 'microsoft-calendar', user=request.user))
        
        synced_count = 0
        errors = []
        
        for event in events:
            if has_google:
                try:
                    CalendarService.sync_event_to_google_calendar(event, request.user, workspace)
                    synced_count += 1
                except Exception as e:
                    errors.append(f"Google Calendar Event {event.id}: {str(e)}")
            
            if has_microsoft:
                try:
                    MicrosoftCalendarService.sync_event_to_microsoft_calendar(event, request.user, workspace)
                    if not has_google:
                        synced_count += 1
                except Exception as e:
                    errors.append(f"Microsoft Calendar Event {event.id}: {str(e)}")
        
        provider_names = []
        if has_google:
            provider_names.append("Google Calendar")
        if has_microsoft:
            provider_names.append("Microsoft Calendar")
            
        providers_str = " and ".join(provider_names) if provider_names else "Calendar"
        
        return Response({
            'message': f'Successfully synced {synced_count} events to {providers_str}',
            'errors': errors
        }, status=status.HTTP_200_OK)



class EventAssetGroupViewSet(WorkspaceModulePermissionMixin, viewsets.ModelViewSet):
    permission_scope_module = 'assets'
    serializer_class = EventAssetGroupSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        event_id = self.kwargs.get('event_id')
        return EventAssetGroup.objects.filter(
            event_id=event_id,
            event__workspace_id=workspace_id
        )
    
    def perform_create(self, serializer):
        event_id = self.kwargs.get('event_id')
        event = get_object_or_404(Event, id=event_id)
        serializer.save(event=event, created_by=self.request.user)


class PublicEventDetailView(generics.RetrieveAPIView):
    """
    Public share / landing page. Safe serializer; increments landing_page_view_count
    when landing_page.enabled is true.
    """

    serializer_class = PublicEventLandingSerializer
    permission_classes = [permissions.AllowAny]
    queryset = Event.objects.select_related(
        "workspace",
        "workspace__logo",
        "event_type",
        "landing_page_template",
    )

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        from apps.workspaces.services.tenant_public import assert_public_resource_tenant

        assert_public_resource_tenant(request, instance.workspace)
        prefetch = request.query_params.get("prefetch") == "1"
        from apps.events.api.serializers import _event_landing_is_public

        if _event_landing_is_public(instance) and not prefetch:
            Event.objects.filter(pk=instance.pk).update(
                landing_page_view_count=F("landing_page_view_count") + 1
            )
            instance.refresh_from_db(fields=["landing_page_view_count"])
        serializer = self.get_serializer(instance)
        data = serializer.data
        from apps.events.services.hosting import public_registration_state

        registration = public_registration_state(instance)
        if registration is not None:
            data = {**data, "registration": registration}
        return Response(data)

from django.http import HttpResponse
from icalendar import Calendar, Event as ICalEvent
from django.utils import timezone

class PublicEventCalendarIcsView(APIView):
    """
    Generates and returns an iCalendar (.ics) file for the given event.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, pk, *args, **kwargs):
        event = get_object_or_404(Event, id=pk)

        cal = Calendar()
        cal.add('prodid', '-//Pana Outbound//panaevents.com//')
        cal.add('version', '2.0')

        ical_event = ICalEvent()
        ical_event.add('summary', event.name)
        
        if event.description:
            ical_event.add('description', event.description)
            
        location_parts = [p for p in [event.venue_name, event.address, event.city, event.country] if p]
        if location_parts:
            ical_event.add('location', ', '.join(location_parts))

        if event.start_datetime:
            ical_event.add('dtstart', event.start_datetime)
            
            # Sanity check: Ensure end_datetime is valid and strictly after start_datetime
            if event.end_datetime and event.end_datetime > event.start_datetime:
                ical_event.add('dtend', event.end_datetime)
            else:
                from datetime import timedelta
                ical_event.add('dtend', event.start_datetime + timedelta(hours=1))
        elif event.end_datetime:
            # Fallback if only end_datetime is set (rare edge case)
            ical_event.add('dtstart', event.end_datetime)
            ical_event.add('dtend', event.end_datetime)

        ical_event.add('dtstamp', timezone.now())
        ical_event.add('uid', str(event.id) + '@panaevents.com')

        cal.add_component(ical_event)

        response = HttpResponse(cal.to_ical(), content_type='text/calendar')
        response['Content-Disposition'] = f'attachment; filename="event_{event.id}.ics"'
        return response

from django.http import HttpResponseRedirect
import os

class PublicEventRedirectView(APIView):
    """
    Generic view to redirect to a specific URL field on an Event (like survey_url or recording_url).
    Includes fallbacks for missing events, empty URLs, and basic security checks against javascript/data URIs.
    """
    permission_classes = [permissions.AllowAny]
    url_field_name = None

    def get(self, request, pk, *args, **kwargs):
        frontend_url = os.environ.get('FRONTEND_URL', 'https://events.pana.space/').rstrip('/')
        
        try:
            event = Event.objects.get(id=pk)
        except Event.DoesNotExist:
            return HttpResponseRedirect(f"{frontend_url}/link-unavailable?reason=not_found")
            
        target_url = getattr(event, self.url_field_name, None)
        
        if not target_url:
            return HttpResponseRedirect(f"{frontend_url}/link-unavailable?reason=missing")
            
        target_url_lower = target_url.lower().strip()
        if not (target_url_lower.startswith('http://') or target_url_lower.startswith('https://')):
            return HttpResponseRedirect(f"{frontend_url}/link-unavailable?reason=invalid")
            
        return HttpResponseRedirect(target_url)
