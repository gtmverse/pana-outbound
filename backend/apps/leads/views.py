# event-management/backend/apps/leads/views.py
import logging
from contextlib import nullcontext

from rest_framework import generics, permissions, status, parsers, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.pagination import PageNumberPagination
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.db import models
from .models.lead import Lead
from .models.person import Person
from .models.booking import DemoBooking
from .models.asset_group import LeadAssetGroup
from .serializers.lead_serializer import (
    LeadSerializer,
    LeadCreateSerializer,
    PersonSerializer,
    DemoBookingSerializer,
    PersonEventHistoryEntrySerializer,
    LeadAssetGroupSerializer,
    LeadCardScanBatchSerializer,
)
from .services.lead_ocr_service import LeadOcrService
from apps.events.models import Event
from apps.tasks.models import Task
from apps.tasks.serializers import TaskSerializer
from apps.workspaces.models import Workspace
import json
import csv
import io
import secrets
import string
import uuid
from django.db import transaction

from apps.integrations.services.apollo_service import ApolloService
from apps.leads.services.enrichment import (
    apollo_reveal_params_for_workspace,
    build_apollo_match_params,
    enrich_lead,
    map_apollo_person_to_enriched_data,
)
from common.mixins import WorkspaceMemberMixin, WorkspaceModulePermissionMixin
from common.permissions_service import require_permission, require_scoped_permission

logger = logging.getLogger(__name__)


def _attach_card_image_from_request(request, lead) -> None:
    """Optional multipart `card_image` on lead create/recapture → lead assets."""
    file_obj = request.FILES.get('card_image') or request.FILES.get('scan_image')
    if not file_obj:
        return
    try:
        from apps.leads.services.lead_card_scan_service import (
            attach_card_image_to_lead,
            validate_upload_file,
        )

        document_bytes, content_type, filename = validate_upload_file(file_obj)
        attach_card_image_to_lead(
            lead,
            document_bytes=document_bytes,
            content_type=content_type,
            filename=filename,
            user=request.user if request.user.is_authenticated else None,
        )
    except Exception:
        logger.exception("Failed to attach card image for lead %s", lead.id)


class LeadOcrView(WorkspaceModulePermissionMixin, APIView):
    """
    POST /api/v1/{workspace_id}/leads/ocr/ (workspace-level, no event)
    POST /api/v1/{workspace_id}/leads/events/{event_id}/leads/ocr/ (event-scoped)
    Accepts multipart/form-data with 'image' (JPEG/PNG).
    Returns extracted contact fields for mobile to pre-fill lead form.
    Uses OpenAI vision when OPENAI_API_KEY is set (LEAD_OCR_PROVIDER=auto|vision),
    with AWS Textract as fallback. Response includes method: vision|textract.
    Event is optional — when event_id is in the URL, includes event_id/event_name in response.
    """
    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def initial(self, request, *args, **kwargs):
        WorkspaceMemberMixin.initial(self, request, *args, **kwargs)
        workspace_id = self.get_workspace_id()
        action = self.get_required_permission_action()
        if kwargs.get('event_id'):
            require_scoped_permission(
                request.user,
                workspace_id,
                'leads',
                action,
            )
        else:
            require_permission(
                request.user,
                workspace_id,
                self.permission_module,
                action,
            )

    def post(self, request, workspace_id=None, event_id=None):
        workspace = get_object_or_404(Workspace, id=workspace_id)
        event = None
        if event_id:
            event = get_object_or_404(Event, id=event_id, workspace=workspace)

        file_obj = request.FILES.get('image') or request.FILES.get('file')
        if not file_obj:
            return Response(
                {'error': 'image or file is required'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Validate file type (Textract DetectDocumentText: JPEG, PNG)
        content_type = (getattr(file_obj, 'content_type', '') or '').lower()
        allowed = {'image/jpeg', 'image/jpg', 'image/png'}
        if content_type not in allowed:
            return Response(
                {'error': 'Only JPEG or PNG images are supported'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Read bytes (max 5MB for Textract sync)
        try:
            document_bytes = file_obj.read()
        except Exception as e:
            return Response(
                {'error': f'Failed to read file: {str(e)}'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if len(document_bytes) > 5 * 1024 * 1024:
            return Response(
                {'error': 'File too large. Maximum 5 MB for OCR.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        from apps.billing.entitlements import PlanGateError
        from apps.billing.services.scans import precheck_ocr_scan, settle_ocr_scan

        try:
            precheck_ocr_scan(workspace)
        except PlanGateError as exc:
            return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)

        try:
            from apps.billing.services.credits.context import credits_scope
            import uuid as _uuid

            ocr_ref = _uuid.uuid4().hex
            service = LeadOcrService()
            with credits_scope(
                workspace_id=workspace_id,
                user_id=getattr(request.user, "id", None),
                feature="lead_ocr",
                reference_type="ocr_extract",
                reference_id=ocr_ref,
            ):
                extracted, confidence, method = service.extract_from_bytes(
                    document_bytes,
                    content_type=content_type or 'image/jpeg',
                )
            try:
                settle_ocr_scan(
                    workspace=workspace,
                    user=request.user,
                    extracted=extracted,
                    reference_type='ocr_extract',
                    reference_id=ocr_ref,
                )
            except PlanGateError as exc:
                return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)
            response_data = {
                'extracted': extracted,
                'confidence': round(confidence, 2),
                'method': method,
            }
            if event:
                response_data['event_id'] = str(event.id)
                response_data['event_name'] = event.name or ''
            return Response(response_data)
        except Exception:
            logger.exception('Lead OCR processing failed')
            return Response(
                {'error': 'OCR processing failed'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class LeadQuickLeadView(WorkspaceModulePermissionMixin, APIView):
    """
    POST /api/v1/{workspace_id}/leads/quick-lead/
    POST /api/v1/{workspace_id}/leads/events/{event_id}/leads/quick-lead/
    Multipart: image (JPEG/PNG, max 5 MB) plus optional bulk-OCR capture fields.
    OCR then create/recapture the lead in one request. Not a batch/poll flow.
    """

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def get_required_permission_action(self):
        return "create"

    def initial(self, request, *args, **kwargs):
        WorkspaceMemberMixin.initial(self, request, *args, **kwargs)
        workspace_id = self.get_workspace_id()
        action = self.get_required_permission_action()
        if kwargs.get("event_id"):
            require_scoped_permission(
                request.user,
                workspace_id,
                "leads",
                action,
            )
        else:
            require_permission(
                request.user,
                workspace_id,
                self.permission_module,
                action,
            )

    def post(self, request, workspace_id=None, event_id=None):
        from apps.leads.services.lead_card_scan_service import create_quick_lead

        workspace = get_object_or_404(Workspace, id=workspace_id)
        resolved_event_id = (
            event_id or request.data.get("event_id") or request.data.get("event")
        )
        event = None
        if resolved_event_id:
            event = get_object_or_404(
                Event, id=resolved_event_id, workspace_id=workspace_id
            )

        file_obj = request.FILES.get("image") or request.FILES.get("file")
        if not file_obj:
            return Response(
                {"error": "image or file is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        enrich = _parse_enrich_flag(request.data.get("enrich", False))
        from apps.billing.entitlements import PlanGateError

        try:
            result = create_quick_lead(
                workspace=workspace,
                event=event,
                user=request.user,
                file_obj=file_obj,
                request_data=request.data,
                enrich=enrich,
            )
        except PlanGateError as exc:
            return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            logger.exception("Quick-lead OCR processing failed")
            return Response(
                {"error": "OCR processing failed"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        lead = result["lead"]
        attachment = result.get("attachment")
        payload = {
            "outcome": result["outcome"],
            "lead": LeadSerializer(
                lead,
                context={"request": request, "workspace_id": workspace_id},
            ).data,
            "extracted": result["extracted"],
            "confidence": round(float(result["confidence"] or 0), 2),
            "method": result["method"],
            "needs_email": bool(result.get("needs_email")),
            "needs_review": bool(
                (result.get("extracted") or {}).get("needs_review")
            ),
            "validation_issues": (
                (result.get("extracted") or {}).get("validation_issues") or []
            ),
            "attachment_id": str(attachment.id) if attachment else None,
        }
        if event:
            payload["event_id"] = str(event.id)
            payload["event_name"] = event.name or ""

        status_code = (
            status.HTTP_201_CREATED
            if result["outcome"] == "created"
            else status.HTTP_200_OK
        )
        return Response(payload, status=status_code)


class LeadsPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 200


def _workspace_leads_queryset(workspace_id):
    from apps.leads.services.lead_list_queryset import workspace_leads_queryset

    return workspace_leads_queryset(workspace_id)


def _lead_notification_display_name(lead):
    return (
        getattr(lead, 'display_name', None)
        or getattr(lead, 'email', None)
        or str(lead.id)
    )


def _record_follow_up_change(lead, *, before, actor):
    """Stamp a (re)scheduled follow-up and notify the assignee; never fails the request."""
    try:
        from apps.leads.services.lead_follow_up_notifications import record_follow_up_change

        record_follow_up_change(lead, before=before, actor=actor)
    except Exception:
        logger.exception('Failed to record follow-up change for lead %s', getattr(lead, 'id', None))


def _emit_lead_assigned_notification(*, workspace_id, lead, assigned_to_id, actor_id):
    """Notify the assignee when a lead is assigned to them."""
    if not workspace_id or not assigned_to_id:
        return
    from apps.notifications.emitters import emit_notification_event

    emit_notification_event(
        workspace_id=workspace_id,
        event_type='lead.assigned',
        payload={
            'lead_id': str(lead.id),
            'assigned_to_id': str(assigned_to_id),
            'actor_id': str(actor_id),
            'display_name': _lead_notification_display_name(lead),
            'target_url': f'/events/{workspace_id}/leads/{lead.slug or lead.id}',
        },
    )


def _normalize_change_value(value):
    if value is None:
        return ''
    if hasattr(value, 'id'):
        return str(value.id)
    return str(value)


class LeadListCreateView(WorkspaceModulePermissionMixin, generics.ListCreateAPIView):
    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = LeadsPagination
    parser_classes = [
        parsers.JSONParser,
        parsers.MultiPartParser,
        parsers.FormParser,
    ]

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['workspace_id'] = self.kwargs.get('workspace_id')
        return ctx

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return LeadCreateSerializer
        return LeadSerializer

    def perform_create(self, serializer):
        conversation = getattr(self, '_source_conversation', None)
        with transaction.atomic() if conversation else nullcontext():
            serializer.save(
                workspace_id=self.kwargs.get('workspace_id'),
                workspace_assignment_source='explicit',
            )
            if conversation:
                # source "conversation": link the new lead to it; a failed link saves nothing.
                from apps.conversations.services.lead_create import link_new_lead

                link_new_lead(self.request, conversation, serializer.instance)

    def get_queryset(self):
        from apps.leads.services.lead_list_queryset import (
            filter_workspace_leads_queryset,
            workspace_leads_queryset,
        )

        workspace_id = self.kwargs.get('workspace_id')
        event_id = self.kwargs.get('event_id') or self.request.query_params.get('event_id')

        queryset = Lead.objects.all()
        if workspace_id:
            queryset = workspace_leads_queryset(workspace_id)
        return filter_workspace_leads_queryset(
            queryset,
            self.request,
            event_id=event_id,
            workspace_id=workspace_id,
        ).select_related(
            'event',
            'assigned_to',
            'team',
            'person',
            'captured_by',
            'capture_activation',
            'capture_activation__touchpoint_type',
        )

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        leads = list(page) if page is not None else list(queryset)
        from apps.events.services.activation_attendance import (
            build_activations_attended_by_lead,
        )
        from apps.leads.models.workspace_contact import WorkspaceContact

        context = self.get_serializer_context()
        context["activations_attended_by_lead"] = build_activations_attended_by_lead(
            [lead.id for lead in leads]
        )
        person_ids = [lead.person_id for lead in leads if lead.person_id]
        workspace_id = self.kwargs.get("workspace_id")
        contacts_by_person = {}
        if workspace_id and person_ids:
            for contact in WorkspaceContact.objects.filter(
                workspace_id=workspace_id,
                person_id__in=person_ids,
            ).select_related("owner"):
                contacts_by_person[str(contact.person_id)] = contact
        context["workspace_contacts_by_person"] = contacts_by_person
        try:
            from apps.leads.services.lead_notes import attach_lead_note_previews

            attach_lead_note_previews(leads)
        except Exception:
            logger.exception("Failed to attach lead note previews")
        serializer = self.get_serializer(leads, many=True, context=context)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    def create(self, request, *args, **kwargs):
        """Override create to handle person creation/lookup and event data auto-population"""
        workspace_id = self.kwargs.get('workspace_id')
        data = request.data.copy()

        from apps.leads.services.demo_booking_create import (
            DemoBookingCreateError,
            create_demo_booking_for_lead,
            pop_demo_booking_payload,
            require_demo_create_permission,
            serialize_demo_booking_summary,
            validate_demo_booking_schedule,
        )
        from rest_framework.exceptions import PermissionDenied
        from apps.billing.entitlements import PlanGateError, assert_contacts

        try:
            demo_booking_payload = pop_demo_booking_payload(data)
        except DemoBookingCreateError as exc:
            return Response(exc.payload, status=exc.status_code)

        workspace = Workspace.objects.filter(pk=workspace_id).first()

        # source "conversation" (AI Notetaker): source_id is the conversation. Checked before
        # anything is saved; the lead (new or recaptured) is then linked to it.
        self._source_conversation = None
        if data.get('source') == 'conversation':
            from apps.conversations.services.lead_create import conversation_for_new_lead

            self._source_conversation = conversation_for_new_lead(request, workspace_id, data.get('source_id'))
            if not (data.get('event') or data.get('event_id')) and self._source_conversation.event_id:
                data['event'] = str(self._source_conversation.event_id)

        if demo_booking_payload is not None:
            if not workspace:
                return Response(
                    {'error': 'Workspace not found'},
                    status=status.HTTP_404_NOT_FOUND,
                )
            try:
                require_demo_create_permission(request.user, workspace)
            except PermissionDenied:
                return Response(
                    {
                        'detail': 'You do not have permission to create demo bookings.',
                        'code': 'demo_create_forbidden',
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
            try:
                # Fail fast on schedule/overlap before mutating the lead.
                validate_demo_booking_schedule(workspace, demo_booking_payload)
            except DemoBookingCreateError as exc:
                return Response(exc.payload, status=exc.status_code)
        
        from apps.leads.services.lead_dedup import (
            clean_identity_value,
            email_duplicate_payload,
            find_duplicate_lead,
            find_lead_sharing_email,
            lead_identity_name,
            lock_lead_identity,
            normalize_lead_email,
        )

        # Name (Display Name, else First + Last) + Company identify the lead;
        # First Name and Company are required, email is optional.
        first_name = clean_identity_value(data.get('first_name'))
        company = clean_identity_value(data.get('company'))
        identity_errors = {}
        if not first_name:
            identity_errors['first_name'] = ['First name is required.']
        if not company:
            identity_errors['company'] = ['Company is required.']
        if identity_errors:
            return Response(
                {
                    'error': ' '.join(msgs[0] for msgs in identity_errors.values()),
                    **identity_errors,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        data['first_name'] = first_name
        data['company'] = company
        if data.get('display_name'):
            data['display_name'] = clean_identity_value(data.get('display_name'))
        identity_name = lead_identity_name(
            data.get('display_name'), first_name, data.get('last_name'),
        )
        email = normalize_lead_email(data.get('email'))
        data['email'] = email or None

        # Event is optional - use if provided, otherwise create lead without event
        event_id = data.get('event') or data.get('event_id') or self.kwargs.get('event_id')
        event = None
        if event_id:
            try:
                event = Event.objects.get(id=event_id, workspace_id=workspace_id)
            except Event.DoesNotExist:
                return Response(
                    {'error': 'Event not found'},
                    status=status.HTTP_404_NOT_FOUND
                )

        # Set event (optional)
        data['event'] = str(event.id) if event else None
        
        # Auto-populate event-related fields from Event if provided, else use request data or empty
        data['event_name'] = event.name if event else data.get('event_name', '')
        data['event_date'] = event.start_date if event else data.get('event_date')
        data['event_channel'] = data.get('event_channel', '')
        data['venue_name'] = event.venue_name if event else data.get('venue_name', '')
        data['address'] = event.address if event else data.get('address', '')
        if event:
            if 'city' not in data or not str(data.get('city', '')).strip():
                data['city'] = event.city or ''
            if 'state' not in data or not str(data.get('state', '')).strip():
                data['state'] = event.state or ''
            if 'country' not in data or not str(data.get('country', '')).strip():
                data['country'] = event.country or ''
        else:
            data.setdefault('city', '')
            data.setdefault('state', '')
            data.setdefault('country', '')

        if any(str(data.get(f, '')).strip() for f in ('city', 'state', 'country')):
            data['location_source'] = 'contact'
        
        # Set source to manual if not provided
        if 'source' not in data:
            data['source'] = 'manual'
        
        # Set captured_by to current user
        data['captured_by'] = request.user.id

        from apps.leads.services.lead_recapture import (
            recapture_lead,
            recapture_response_payload,
        )

        def _attach_optional_demo_booking(lead, response_data):
            if demo_booking_payload is None:
                return response_data
            ws = workspace or lead.workspace
            try:
                booking = create_demo_booking_for_lead(
                    workspace=ws,
                    lead=lead,
                    user=request.user,
                    payload=demo_booking_payload,
                    preserve_lead_source=True,
                )
                response_data['demo_booking'] = serialize_demo_booking_summary(booking)
                lead.refresh_from_db()
                response_data['demo_booking_id'] = lead.demo_booking_id or str(booking.id)
            except DemoBookingCreateError as exc:
                response_data['demo_booking_error'] = exc.payload
                logger.warning(
                    'Lead %s saved but nested demo_booking failed: %s',
                    lead.id,
                    exc.payload,
                )
            except Exception:
                logger.exception(
                    'Unexpected failure creating nested demo_booking for lead %s',
                    lead.id,
                )
                response_data['demo_booking_error'] = {
                    'error': 'Failed to create demo booking.',
                    'code': 'demo_booking_create_failed',
                }
            return response_data

        # Second layer: no lead has this name + company, but one already has the
        # email — open that lead instead; nothing is created or changed.
        same_email_lead = find_lead_sharing_email(
            workspace_id,
            name=identity_name,
            company=company,
            email=email,
            event_id=event.id if event else None,
        )
        if same_email_lead:
            response_data = LeadSerializer(
                same_email_lead,
                context=self.get_serializer_context(),
            ).data
            response_data.update(email_duplicate_payload(same_email_lead))
            return Response(response_data, status=status.HTTP_200_OK)

        from apps.leads.services.person_identity import resolve_person_for_new_lead

        try:
            with transaction.atomic():
                # Held to commit, so a concurrent create of the same identity
                # waits and then finds this lead instead of adding a second.
                lock_lead_identity(workspace_id, identity_name, company)
                existing_lead = find_duplicate_lead(
                    workspace_id,
                    name=identity_name,
                    company=company,
                    email=email,
                    event_id=event.id if event else None,
                )
                if existing_lead:
                    person = existing_lead.person
                else:
                    person = resolve_person_for_new_lead(
                        email=email,
                        first_name=first_name,
                        last_name=data.get('last_name') or '',
                        display_name=data.get('display_name') or '',
                        company=company,
                        job_title=data.get('job_title') or '',
                        phone=data.get('phone') or '',
                    )
                data['person'] = str(person.id)

                serializer = LeadCreateSerializer(
                    data=data,
                    context=self.get_serializer_context(),
                )
                serializer.is_valid(raise_exception=True)

                if existing_lead:
                    from apps.leads.services.lead_follow_up_notifications import (
                        follow_up_snapshot,
                    )

                    follow_up_before = follow_up_snapshot(existing_lead)
                    lead = recapture_lead(
                        existing_lead,
                        incoming_data=serializer.validated_data,
                        user=request.user,
                        source=serializer.validated_data.get('source', 'manual'),
                    )
                    conversation = self._source_conversation
                    if conversation:
                        # The visitor is already this lead: the conversation is linked to it.
                        from apps.conversations.services.lead_create import link_new_lead

                        link_new_lead(request, conversation, lead)
                else:
                    if workspace:
                        assert_contacts(workspace, delta=1)
                    self.perform_create(serializer)
        except PlanGateError as exc:
            return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)

        if existing_lead:
            incoming_photo = getattr(serializer, '_incoming_photo_url', '')
            if incoming_photo:
                from apps.leads.services.lead_photo_fields import apply_incoming_photo_url

                apply_incoming_photo_url(lead, incoming_photo)
            _attach_card_image_from_request(request, lead)
            try:
                from apps.leads.services.lead_follow_up import sync_individual_follow_up_for_lead

                sync_individual_follow_up_for_lead(lead, user=request.user)
            except Exception:
                logger.exception("Failed to sync individual follow-up on recapture")
            _record_follow_up_change(lead, before=follow_up_before, actor=request.user)
            response_data = LeadSerializer(
                lead,
                context=self.get_serializer_context(),
            ).data
            response_data.update(recapture_response_payload(lead))
            response_data = _attach_optional_demo_booking(lead, response_data)
            try:
                from apps.leads.tasks import schedule_lead_profile_photo_enrichment

                schedule_lead_profile_photo_enrichment(lead)
            except Exception:
                logger.exception("Failed to schedule profile photo enrichment")
            return Response(response_data, status=status.HTTP_200_OK)

        # Return response with full LeadSerializer (which includes event object)
        lead = serializer.instance

        incoming_photo = getattr(serializer, '_incoming_photo_url', '')
        if incoming_photo:
            from apps.leads.services.lead_photo_fields import apply_incoming_photo_url

            apply_incoming_photo_url(lead, incoming_photo)

        _attach_card_image_from_request(request, lead)

        try:
            from apps.leads.services.lead_follow_up import sync_individual_follow_up_for_lead

            sync_individual_follow_up_for_lead(lead, user=request.user)
        except Exception:
            logger.exception("Failed to sync individual follow-up on lead create")

        if (lead.notes or "").strip():
            try:
                from apps.leads.services.lead_notes import seed_lead_note_from_legacy

                seed_lead_note_from_legacy(lead=lead, created_by=request.user)
            except Exception:
                logger.exception("Failed to seed lead note from create payload")

        # Log activity
        try:
            from .models.activity import LeadActivity
            source_detail = "scanning event badge" if lead.source == "ocr" else lead.source
            LeadActivity.objects.create(
                lead=lead,
                user=request.user,
                action='lead_created',
                details=f'Lead created via {source_detail}'
            )
            from apps.leads.services.lead_event_attendance import log_lead_event_attendance
            log_lead_event_attendance(lead, user=request.user)
        except Exception as e:
            print(f"Failed to log lead creation: {e}")

        try:
            from apps.notifications.emitters import emit_notification_event
            emit_notification_event(
                workspace_id=workspace_id,
                event_type='lead.created',
                payload={
                    'lead_id': str(lead.id),
                    'actor_id': str(request.user.id),
                    'display_name': lead.display_name or lead.email,
                    'target_url': f'/events/{workspace_id}/leads/{lead.slug or lead.id}',
                },
            )
            if lead.assigned_to_id:
                _emit_lead_assigned_notification(
                    workspace_id=workspace_id,
                    lead=lead,
                    assigned_to_id=lead.assigned_to_id,
                    actor_id=request.user.id,
                )
        except Exception:
            logger.exception('Failed to emit lead create/assign notifications')

        from apps.leads.services.lead_follow_up_notifications import FollowUpSnapshot

        _record_follow_up_change(
            lead, before=FollowUpSnapshot(None, False), actor=request.user,
        )

        try:
            from apps.leads.services.attribution import apply_attribution_and_save
            from apps.leads.services.lifecycle import promote_from_lead

            apply_attribution_and_save(lead, created=True)
            promote_from_lead(lead, source="event")
            lead.refresh_from_db()
        except Exception:
            logger.exception("Failed to apply contact lifecycle/attribution on create")

        try:
            from apps.leads.services.lead_scoring import recompute_and_persist_lead_scores

            recompute_and_persist_lead_scores(
                lead,
                workspace=lead.workspace,
                event=lead.event,
            )
            lead.refresh_from_db()
        except Exception:
            logger.exception('Failed to compute lead scores on create')

        try:
            from apps.leads.tasks import schedule_lead_profile_photo_enrichment

            schedule_lead_profile_photo_enrichment(lead)
        except Exception:
            logger.exception('Failed to schedule profile photo enrichment')

        response_data = LeadSerializer(
            lead,
            context=self.get_serializer_context(),
        ).data
        response_data = _attach_optional_demo_booking(lead, response_data)
        headers = self.get_success_headers(serializer.data)
        
        return Response(response_data, status=status.HTTP_201_CREATED, headers=headers)

class LeadDetailView(WorkspaceModulePermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_module = 'lead'
    serializer_class = LeadSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['workspace_id'] = self.kwargs.get('workspace_id')
        return context

    def get_object(self):
        queryset = self.get_queryset()
        pk_or_slug = self.kwargs.get('pk')
        
        try:
            # Try to see if it's a valid UUID
            import uuid
            uuid.UUID(pk_or_slug)
            return get_object_or_404(queryset, pk=pk_or_slug)
        except (ValueError, TypeError):
            # If not a UUID, try to look up by slug
            return get_object_or_404(queryset, slug=pk_or_slug)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        from apps.events.services.activation_attendance import (
            build_activations_attended_by_lead,
        )

        context = self.get_serializer_context()
        context["activations_attended_by_lead"] = build_activations_attended_by_lead(
            [instance.id]
        )
        serializer = self.get_serializer(instance, context=context)
        return Response(serializer.data)

    def perform_update(self, serializer):
        from apps.leads.services.lead_follow_up_notifications import follow_up_snapshot

        instance = self.get_object()
        old_assigned_to_id = instance.assigned_to_id
        old_status = instance.status
        follow_up_before = follow_up_snapshot(instance)
        old_data = {}
        for field in serializer.validated_data:
            try:
                val = getattr(instance, field)
                old_data[field] = _normalize_change_value(val)
            except AttributeError:
                pass

        updated_instance = serializer.save()

        if "notes" in serializer.validated_data:
            try:
                from apps.leads.services.lead_notes import sync_legacy_notes_to_thread

                sync_legacy_notes_to_thread(
                    lead=updated_instance,
                    created_by=self.request.user,
                )
            except Exception:
                logger.exception("Failed to sync lead notes thread from form payload")

        if any(
            field in serializer.validated_data
            for field in ("next_follow_up_date", "next_action", "detailed_next_action")
        ):
            try:
                from apps.leads.services.lead_follow_up import sync_individual_follow_up_for_lead

                sync_individual_follow_up_for_lead(updated_instance, user=self.request.user)
            except Exception:
                logger.exception("Failed to sync individual follow-up on lead update")

        _record_follow_up_change(
            updated_instance, before=follow_up_before, actor=self.request.user,
        )

        changes = {}
        for field, new_value in serializer.validated_data.items():
            str_old = old_data.get(field, '')
            str_new = _normalize_change_value(new_value)
            if str_old != str_new:
                changes[field] = {
                    'old': str_old or None,
                    'new': str_new or None,
                }

        if changes:
            try:
                from .models.activity import LeadActivity
                filtered_changes = {
                    k: v for k, v in changes.items()
                    if k not in ['raw_payload', 'attachments']
                }

                if filtered_changes:
                    LeadActivity.objects.create(
                        lead=updated_instance,
                        user=self.request.user,
                        action='lead_updated',
                        details=f'Updated {", ".join(filtered_changes.keys())}',
                        changes=filtered_changes,
                    )
            except Exception:
                logger.exception('Failed to log lead update activity')

            try:
                from apps.notifications.emitters import emit_notification_event

                workspace_id = (
                    self.kwargs.get('workspace_id') or updated_instance.workspace_id
                )
                display_name = _lead_notification_display_name(updated_instance)

                if 'status' in changes and updated_instance.status != old_status:
                    emit_notification_event(
                        workspace_id=workspace_id,
                        event_type='lead.status_changed',
                        payload={
                            'lead_id': str(updated_instance.id),
                            'new_status': str(updated_instance.status),
                            'old_status': str(old_status or ''),
                            'actor_id': str(self.request.user.id),
                            'display_name': display_name,
                            'target_url': f'/events/{workspace_id}/leads/{updated_instance.slug or updated_instance.id}',
                        },
                    )

                new_assigned = updated_instance.assigned_to_id
                if new_assigned and str(new_assigned) != str(old_assigned_to_id or ''):
                    _emit_lead_assigned_notification(
                        workspace_id=workspace_id,
                        lead=updated_instance,
                        assigned_to_id=new_assigned,
                        actor_id=self.request.user.id,
                    )
            except Exception:
                logger.exception('Failed to emit lead update notifications')

        from apps.leads.services.lead_scoring import maybe_recompute_lead_scores_after_update

        if maybe_recompute_lead_scores_after_update(
            updated_instance,
            set(changes.keys()),
            workspace=updated_instance.workspace,
            event=updated_instance.event,
            lead_score_manually_set='lead_score' in changes,
        ):
            updated_instance.refresh_from_db()

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        if workspace_id:
            return _workspace_leads_queryset(workspace_id)
        return Lead.objects.all()

def _get_workspace_lead(workspace_id, lead_id):
    queryset = _workspace_leads_queryset(workspace_id)
    try:
        uuid.UUID(str(lead_id))
        return get_object_or_404(queryset, id=lead_id)
    except (ValueError, AttributeError, TypeError):
        return get_object_or_404(queryset, slug=lead_id)


class PersonDetailView(WorkspaceModulePermissionMixin, generics.RetrieveAPIView):
    permission_module = 'lead'
    serializer_class = PersonSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        return Person.objects.filter(
            leads__workspace_id=workspace_id,
        ).distinct()

class PersonEventHistoryView(WorkspaceModulePermissionMixin, generics.ListAPIView):
    permission_module = 'lead'
    serializer_class = PersonEventHistoryEntrySerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        person_id = self.kwargs.get('person_id')
        workspace_id = self.kwargs.get('workspace_id')
        return _workspace_leads_queryset(workspace_id).filter(
            person_id=person_id,
        ).order_by('-event_date', '-captured_at')

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['workspace_id'] = self.kwargs.get('workspace_id')
        current_lead_id = self.request.query_params.get('current_lead_id')
        if current_lead_id:
            context['current_lead_id'] = current_lead_id
        return context

    def list(self, request, *args, **kwargs):
        from apps.leads.services.person_event_history import (
            build_person_event_history_entries,
        )

        entries = build_person_event_history_entries(
            self.kwargs.get('workspace_id'),
            self.kwargs.get('person_id'),
            current_lead_id=request.query_params.get('current_lead_id'),
        )
        return Response(entries)

class DemoBookingCreateView(WorkspaceModulePermissionMixin, generics.CreateAPIView):
    permission_module = 'demo'
    serializer_class = DemoBookingSerializer
    permission_classes = [permissions.IsAuthenticated]

class LeadTasksView(WorkspaceModulePermissionMixin, generics.ListAPIView):
    """List all tasks for a specific lead"""
    permission_scope_module = 'tasks'
    serializer_class = TaskSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        lead_id = self.kwargs.get('lead_id')
        _get_workspace_lead(workspace_id, lead_id)
        return Task.objects.filter(workspace_id=workspace_id, module_type='lead', module_id=lead_id)

class LeadDemosView(WorkspaceModulePermissionMixin, generics.ListAPIView):
    """List all demo bookings for a specific lead"""
    permission_module = 'demo'
    serializer_class = DemoBookingSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        lead_id = self.kwargs.get('lead_id')
        _get_workspace_lead(workspace_id, lead_id)
        return DemoBooking.objects.filter(lead_id=lead_id)



class LeadActivityLogView(WorkspaceModulePermissionMixin, generics.ListAPIView):
    """List activity log for a specific lead"""
    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]
    
    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        lead_id = self.kwargs.get('lead_id')
        _get_workspace_lead(workspace_id, lead_id)
        return []
    
    def list(self, request, *args, **kwargs):
        """Return activity log for the lead"""
        workspace_id = self.kwargs.get('workspace_id')
        lead_id = self.kwargs.get('lead_id')
        lead = _get_workspace_lead(workspace_id, lead_id)
        
        # Build activity log from LeadActivity model
        from .models.activity import LeadActivity
        db_activities = LeadActivity.objects.filter(lead=lead).order_by('-created_at')
        
        activities = []
        
        # Map DB activities to the frontend format
        def _user_display_name(user):
            """Safely get display name for any User model (custom or Django default)."""
            if not user:
                return None
            try:
                for attr in ('name', 'get_full_name', 'email'):
                    val = getattr(user, attr, None)
                    if callable(val):
                        val = val()
                    if val:
                        return str(val).strip()
                return "Unknown"
            except (AttributeError, TypeError):
                return getattr(user, 'email', '') or "Unknown"

        def _activity_actor_user(user=None):
            if user:
                return user
            if lead.captured_by_id:
                return lead.captured_by
            return None

        def _activity_actor_name(user=None):
            actor = _activity_actor_user(user)
            if actor:
                return _user_display_name(actor)
            if lead.source:
                return lead.get_source_display()
            return None

        def _activity_actor_email(user=None):
            actor = _activity_actor_user(user)
            if not actor:
                return None
            return getattr(actor, 'email', None) or None

        def _activity_actor_avatar(user=None):
            try:
                from apps.events.services.event_activity import user_avatar_url
                actor = _activity_actor_user(user)
                if not actor:
                    return None
                return user_avatar_url(actor)
            except Exception:
                logger.exception('Failed to resolve activity actor avatar')
                return None

        from apps.leads.services.lead_activity_log import normalize_activity_changes

        for act in db_activities:
            act_details = act.details or ''
            if act_details.lower() in ('lead created via ocr', 'lead was created via ocr'):
                act_details = 'Lead created via scanning event badge'
            elif 'via ocr' in act_details.lower():
                import re
                act_details = re.sub(r'(?i)\bvia ocr\b', 'via scanning event badge', act_details)
            activities.append({
                'id': str(act.id),
                'action': act.action,
                'created_at': act.created_at.isoformat() if act.created_at else None,
                'created_by': _activity_actor_name(act.user),
                'created_by_email': _activity_actor_email(act.user),
                'created_by_avatar_url': _activity_actor_avatar(act.user),
                'details': act_details,
                'changes': normalize_activity_changes(act.changes),
            })

        from apps.leads.services.lead_event_attendance import (
            build_previous_event_attendance_activities,
        )
        try:
            history_activities = build_previous_event_attendance_activities(lead)
        except Exception:
            logger.exception(
                'Failed to build previous event attendance for lead %s',
                lead.id,
            )
            history_activities = []
        activities.extend(history_activities)

        # A form or sync contact can already have an email or visit row and still
        # never have recorded that the contact was created. Keep that entry.
        has_capture = any(
            row.get('action') in ('lead_created', 'lead_recaptured')
            for row in activities
        )
        if not has_capture and lead.created_at:
            actor_name = _activity_actor_name()
            source_label = (
                "scanning event badge"
                if lead.source == "ocr"
                else lead.get_source_display()
            )
            created_details = (
                "Lead was created"
                if actor_name == source_label
                else f"Lead was created via {source_label}"
            )
            activities.append({
                'id': str(lead.id) + '_created',
                'action': 'lead_created',
                'created_at': lead.created_at.isoformat() if lead.created_at else None,
                'created_by': actor_name,
                'created_by_email': _activity_actor_email(),
                'created_by_avatar_url': _activity_actor_avatar(),
                'details': created_details,
            })
        if (
            not db_activities.exists()
            and lead.updated_at
            and lead.updated_at != lead.created_at
        ):
            actor_name = _activity_actor_name()
            source_label = lead.get_source_display()
            updated_details = (
                "Lead was updated"
                if actor_name == source_label
                else f"Lead was updated via {source_label}"
            )
            activities.append({
                'id': str(lead.id) + '_updated',
                'action': 'lead_updated',
                'created_at': lead.updated_at.isoformat() if lead.updated_at else None,
                'created_by': actor_name,
                'created_by_email': _activity_actor_email(),
                'created_by_avatar_url': _activity_actor_avatar(),
                'details': updated_details,
            })

        activities.sort(
            key=lambda a: a.get('created_at') or '',
            reverse=True,
        )

        return Response(activities)


class LeadPreEventSignalsView(WorkspaceModulePermissionMixin, generics.ListAPIView):
    """List pre-event social signals linked to a lead."""

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]

    def list(self, request, *args, **kwargs):
        workspace_id = self.kwargs.get("workspace_id")
        lead_id = self.kwargs.get("lead_id")
        lead = _get_workspace_lead(workspace_id, lead_id)

        from apps.pre_event_signals.services.signal_lead_context import (
            list_pre_event_context_for_lead,
        )

        results = list_pre_event_context_for_lead(lead, workspace_id=workspace_id)
        return Response({"results": results, "count": len(results)})


class LeadEnrichmentView(WorkspaceModulePermissionMixin, APIView):
    """
    Enrich lead data using Apollo.io
    POST /v1/{workspace_id}/leads/enrich/
    Body: {
        "email": "...",
        "first_name": "...",
        "last_name": "...",
        "display_name": "...",
        "company": "...",
        "linkedin_url": "..."
    }
    At least one identity hint is required. All provided hints are sent to Apollo.
    Response includes photo_url (same key accepted on POST /leads/ create).
    """
    permission_module = 'lead'

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        data = request.data
        from apps.workspaces.models import Workspace

        workspace = Workspace.objects.filter(id=workspace_id).first()
        # Preview enrich has no lead_id — email reveal only (phone needs webhook).
        reveal = apollo_reveal_params_for_workspace(
            workspace, include_phone=False
        )
        params = build_apollo_match_params(
            email=data.get('email'),
            first_name=data.get('first_name'),
            last_name=data.get('last_name'),
            display_name=data.get('display_name'),
            company=data.get('company') or data.get('organization_name'),
            job_title=data.get('job_title') or data.get('title'),
            website=data.get('website'),
            linkedin_url=data.get('linkedin_url'),
            reveal_personal_emails=reveal.get('reveal_personal_emails'),
        )
        identity_keys = {
            k for k in params if k != 'reveal_personal_emails'
        }
        if not identity_keys:
            return Response(
                {
                    'error': (
                        'At least one of email, name, company, or linkedin_url '
                        'is required for enrichment'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.billing.services.credits.context import credits_scope

        with credits_scope(
            workspace_id=workspace_id,
            user_id=getattr(request.user, "id", None),
            feature="lead_enrich",
            reference_type="workspace",
            reference_id=str(workspace_id),
        ):
            person_data, apollo_status = ApolloService.match_person_params(**params)

        if apollo_status == 401:
            return Response(
                {'error': 'Contact enrichment is not available right now. Please try again later.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if not person_data:
            return Response(
                {'error': 'No enrichment data found for the provided details.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response(
            map_apollo_person_to_enriched_data(person_data),
            status=status.HTTP_200_OK,
        )


class LeadRecordEnrichmentView(WorkspaceModulePermissionMixin, APIView):
    """
    Persist Apollo enrichment onto an existing lead (fill-empty for email/phone).
    POST /v1/{workspace_id}/leads/{lead_id}/enrich/

    Optional body {"focus": "email"|"phone"|"linkedin"} reveals and persists
    only that field. LinkedIn needs no reveal, so it never spends a phone/email reveal. Email reveal is synchronous when apollo_reveal_personal_emails is
    enabled. Phone reveal is async (Apollo webhook) when
    apollo_reveal_phone_number is enabled and API_BASE_URL is set.
    """
    permission_module = 'lead'

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, lead_id):
        lead = _get_workspace_lead(workspace_id, lead_id)
        focus = str(request.data.get("focus") or "").strip().lower()
        if focus not in ("email", "phone", "linkedin"):
            focus = None
        result = enrich_lead(
            lead,
            workspace=getattr(lead, "workspace", None),
            focus=focus,
        )
        status_name = result.get("status")
        reason = result.get("reason")

        if status_name == "skipped" and reason == "no_match_keys":
            return Response(
                {
                    "error": (
                        "At least one of email, name, company, or linkedin_url "
                        "is required for enrichment"
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if status_name == "failed":
            if reason == "apollo_not_configured":
                return Response(
                    {
                        "error": (
                            "Contact enrichment is not available right now. "
                            "Please try again later."
                        ),
                    },
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            if reason == "no_data":
                return Response(
                    {
                        "error": (
                            "No enrichment data found for the provided details."
                        ),
                    },
                    status=status.HTTP_404_NOT_FOUND,
                )
            return Response(
                {"error": reason or "Failed to enrich lead"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        return Response(result, status=status.HTTP_200_OK)


def _bulk_import_csv_file_response(request, workspace_id, *, require_mapping: bool):
    """Shared validation for bulk-import preview and import."""
    file = request.FILES.get("file")
    event_id = request.data.get("event_id")

    if not file:
        return None, Response(
            {"error": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST
        )

    if not file.name.lower().endswith(".csv"):
        return None, Response(
            {"error": "File is not a CSV"}, status=status.HTTP_400_BAD_REQUEST
        )

    event = None
    if event_id:
        event = get_object_or_404(Event, id=event_id, workspace_id=workspace_id)

    try:
        from .services.csv_import import parse_csv_upload, resolve_mapping

        rows, headers = parse_csv_upload(file)
        if not headers:
            return None, Response(
                {"error": "CSV has no column headers"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        mapping_param = request.data.get("mapping")
        if require_mapping and not mapping_param:
            return None, Response(
                {"error": "Column mapping is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        mapping, used_llm, map_err = resolve_mapping(
            headers, mapping_param, workspace_id=workspace_id
        )
        if map_err:
            return None, Response({"error": map_err}, status=status.HTTP_400_BAD_REQUEST)

        return (rows, headers, mapping, used_llm, event), None
    except json.JSONDecodeError:
        return None, Response(
            {"error": "Invalid mapping JSON"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    except Exception as e:
        import traceback

        print(traceback.format_exc())
        return None, Response(
            {"error": f"Failed to process CSV file: {str(e)}"},
            status=status.HTTP_400_BAD_REQUEST,
        )


class LeadExportView(WorkspaceModulePermissionMixin, APIView):
    """
    Export leads as CSV using the same filters as the list view.
    GET /v1/{workspace_id}/leads/export/ — all rows matching query filters.
    POST body { "lead_ids": ["uuid", ...] } — selected rows (preferred for multi-page selection).
    GET ?ids=uuid1,uuid2 also supported for small selections.
    """

    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'read'

    def get(self, request, workspace_id):
        return self._gated_export(request, workspace_id)

    def post(self, request, workspace_id):
        return self._gated_export(request, workspace_id)

    def _gated_export(self, request, workspace_id):
        # Pana Olai: contact export is Starter and up.
        from apps.billing.entitlements.olai import olai_feature_gate_error

        plan_error = olai_feature_gate_error(workspace_id, 'export')
        if plan_error is not None:
            return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)
        return self._export(request, workspace_id)

    def _export(self, request, workspace_id):
        from apps.leads.services.csv_export import build_leads_csv_response
        from apps.leads.services.lead_list_queryset import (
            resolve_leads_export_queryset,
            workspace_leads_queryset,
        )

        event_id = request.query_params.get('event_id')
        queryset = resolve_leads_export_queryset(
            workspace_leads_queryset(workspace_id),
            request,
            event_id=event_id,
            workspace_id=workspace_id,
        )
        try:
            return build_leads_csv_response(queryset, workspace_id=workspace_id)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class BulkLeadDeleteView(WorkspaceModulePermissionMixin, APIView):
    """
    Delete multiple leads in the workspace.
    POST /v1/{workspace_id}/leads/bulk-delete/
    Body: { "lead_ids": ["uuid", ...] }
    """

    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'delete'

    def post(self, request, workspace_id):
        lead_ids = request.data.get('lead_ids')
        if not isinstance(lead_ids, list) or not lead_ids:
            return Response(
                {'error': 'lead_ids must be a non-empty list.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # distinct() queryset cannot call .delete(); resolve PKs then delete plainly.
        lead_pks = list(
            _workspace_leads_queryset(workspace_id)
            .filter(id__in=lead_ids)
            .values_list('id', flat=True)
        )
        if not lead_pks:
            return Response(
                {'error': 'No matching leads found to delete.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        Lead.objects.filter(id__in=lead_pks).delete()
        count = len(lead_pks)
        return Response(
            {'deleted': count, 'message': f'Deleted {count} lead(s).'},
            status=status.HTTP_200_OK,
        )


class BulkLeadAssignView(WorkspaceModulePermissionMixin, APIView):
    """
    Assign multiple leads to a workspace member.
    POST /v1/{workspace_id}/leads/bulk-assign/
    Body: { "lead_ids": ["uuid", ...], "assigned_to_id": "uuid" | null }
    """

    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'edit'

    def post(self, request, workspace_id):
        from django.contrib.auth import get_user_model
        from apps.leads.services.lead_assignee import resolve_workspace_assignee_user_id

        User = get_user_model()
        lead_ids = request.data.get('lead_ids')
        if not isinstance(lead_ids, list) or not lead_ids:
            return Response(
                {'error': 'lead_ids must be a non-empty list.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if 'assigned_to_id' not in request.data:
            return Response(
                {'error': 'assigned_to_id is required (use null to unassign).'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_assignee = request.data.get('assigned_to_id')
        assignee = None
        if raw_assignee:
            resolved_id = resolve_workspace_assignee_user_id(workspace_id, raw_assignee)
            if resolved_id:
                assignee = User.objects.filter(id=resolved_id).first()
            if not assignee:
                return Response(
                    {'error': 'Invalid assignee for this workspace.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        leads = list(
            _workspace_leads_queryset(workspace_id)
            .filter(id__in=lead_ids)
            .select_related('assigned_to')
        )
        if not leads:
            return Response(
                {'error': 'No matching leads found.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        new_assignee_id = assignee.id if assignee else None
        updated = 0
        actor_id = request.user.id

        for lead in leads:
            if lead.assigned_to_id == new_assignee_id:
                continue
            old_assignee_id = lead.assigned_to_id
            lead.assigned_to_id = new_assignee_id
            lead.save(update_fields=['assigned_to_id'])
            updated += 1

            try:
                from .models.activity import LeadActivity
                LeadActivity.objects.create(
                    lead=lead,
                    user=request.user,
                    action='lead_updated',
                    details='Updated assigned_to',
                    changes={
                        'assigned_to': {
                            'old': str(old_assignee_id or ''),
                            'new': str(new_assignee_id or ''),
                        },
                    },
                )
            except Exception:
                logger.exception(
                    'Failed to log bulk assign activity for lead %s',
                    lead.id,
                )

            if new_assignee_id:
                _emit_lead_assigned_notification(
                    workspace_id=workspace_id,
                    lead=lead,
                    assigned_to_id=new_assignee_id,
                    actor_id=actor_id,
                )

        if assignee:
            assignee_label = assignee.name or assignee.email
        else:
            assignee_label = 'Unassigned'

        if updated == 0:
            message = 'Selected leads already have that assignee.'
        else:
            message = f'Assigned {updated} lead(s) to {assignee_label}.'

        return Response(
            {
                'updated': updated,
                'assigned_to_id': str(new_assignee_id) if new_assignee_id else None,
                'message': message,
            },
            status=status.HTTP_200_OK,
        )


class BulkLeadImportPreviewView(WorkspaceModulePermissionMixin, APIView):
    """
    Preview CSV headers and suggested column mapping before import.
    POST /v1/{workspace_id}/leads/bulk-import/preview/
    """

    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def get_required_permission_action(self):
        return 'create'

    def post(self, request, workspace_id):
        # Pana Olai: contact import is Starter and up.
        from apps.billing.entitlements.olai import olai_feature_gate_error

        plan_error = olai_feature_gate_error(workspace_id, 'contact_import')
        if plan_error is not None:
            return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)

        file = request.FILES.get("file")
        if not file:
            return Response(
                {"error": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST
            )
        if not file.name.lower().endswith(".csv"):
            return Response(
                {"error": "File is not a CSV"}, status=status.HTTP_400_BAD_REQUEST
            )
        try:
            from .services.csv_import import build_preview_payload, parse_csv_upload

            rows, headers = parse_csv_upload(file)
            if not headers:
                return Response(
                    {"error": "CSV has no column headers"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response(build_preview_payload(rows, headers, workspace_id))
        except Exception as e:
            import traceback

            print(traceback.format_exc())
            return Response(
                {"error": f"Failed to process CSV file: {str(e)}"},
                status=status.HTTP_400_BAD_REQUEST,
            )


class BulkLeadImportView(WorkspaceModulePermissionMixin, APIView):
    """
    Bulk import leads from a CSV file with optional user column mapping.
    POST /v1/{workspace_id}/leads/bulk-import/
    """

    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def get_required_permission_action(self):
        return 'create'

    def post(self, request, workspace_id):
        # Pana Olai: contact import is Starter and up.
        from apps.billing.entitlements.olai import olai_feature_gate_error

        plan_error = olai_feature_gate_error(workspace_id, 'contact_import')
        if plan_error is not None:
            return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)

        parsed, err = _bulk_import_csv_file_response(
            request, workspace_id, require_mapping=False
        )
        if err:
            return err

        rows, _, mapping, used_llm, event = parsed
        from apps.billing.entitlements import PlanGateError
        from .services.csv_import import run_bulk_lead_import

        try:
            result = run_bulk_lead_import(
                rows,
                mapping,
                event=event,
                user=request.user,
                workspace_id=workspace_id,
                enrich_missing_emails=_parse_enrich_flag(
                    request.data.get("enrich_missing_emails", False)
                ),
            )
        except PlanGateError as exc:
            return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)
        result["mapping_inferred_by_ai"] = used_llm
        return Response(result, status=status.HTTP_201_CREATED)


class BulkLeadImportEnrichmentStatusView(WorkspaceModulePermissionMixin, APIView):
    """
    Progress and net product credits consumed by an import's "Find missing
    emails" lookups.
    POST /v1/{workspace_id}/leads/bulk-import/enrichment-status/
    Body: {"lead_ids": [...], "since": "<enrichment_started_at>"}
    """

    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'read'

    def post(self, request, workspace_id):
        from .services.import_enrichment import import_enrichment_status

        lead_ids = request.data.get("lead_ids") or []
        if not isinstance(lead_ids, list):
            return Response(
                {"error": "lead_ids must be a list"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            import_enrichment_status(
                workspace_id, lead_ids, request.data.get("since") or None
            )
        )


class BulkLeadEnrichView(WorkspaceModulePermissionMixin, APIView):
    """
    Enrich selected leads in the background (same as each lead's Enrich).
    POST /v1/{workspace_id}/leads/bulk-enrich/   Body: {"lead_ids": [...]}
    Poll bulk-enrich/status/ with the returned lead_ids + started_at (as
    "since") for progress and net product credits consumed.
    """

    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]
    MAX_LEADS = 500

    def get_required_permission_action(self):
        return 'edit'

    def get(self, request, workspace_id):
        """Product credits per lead, for the confirm dialog's estimate."""
        from .services.import_enrichment import lead_enrich_credit_cost_str

        workspace = get_object_or_404(Workspace, id=workspace_id)
        return Response(
            {
                "credits_per_lead": lead_enrich_credit_cost_str(workspace),
                "max_leads": self.MAX_LEADS,
            }
        )

    def post(self, request, workspace_id):
        from django.utils import timezone

        from .services.import_enrichment import lead_enrich_credit_cost_str
        from .tasks import lead_has_enrich_match_keys, schedule_lead_enrichment

        lead_ids = request.data.get("lead_ids") or []
        if not isinstance(lead_ids, list) or not lead_ids:
            return Response(
                {"error": "lead_ids must be a non-empty list"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(lead_ids) > self.MAX_LEADS:
            return Response(
                {"error": "Enrich at most %d leads at a time" % self.MAX_LEADS},
                status=status.HTTP_400_BAD_REQUEST,
            )

        workspace = get_object_or_404(Workspace, id=workspace_id)
        leads = list(
            Lead.objects.filter(workspace_id=workspace_id, id__in=lead_ids).only(
                "id", "email", "linkedin_url", "first_name", "display_name", "company"
            )
        )
        queued = [str(lead.id) for lead in leads if lead_has_enrich_match_keys(lead)]
        started_at = timezone.now().isoformat()
        schedule_lead_enrichment(queued)
        return Response(
            {
                "queued_count": len(queued),
                "skipped_count": len(leads) - len(queued),
                "lead_ids": queued,
                "started_at": started_at,
                "credits_per_lead": lead_enrich_credit_cost_str(workspace),
            },
            status=status.HTTP_202_ACCEPTED,
        )


class LeadAssetGroupViewSet(WorkspaceModulePermissionMixin, viewsets.ModelViewSet):
    permission_scope_module = "assets"
    serializer_class = LeadAssetGroupSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        workspace_id = self.kwargs.get("workspace_id")
        lead_id = self.kwargs.get("lead_id")
        lead = _get_workspace_lead(workspace_id, lead_id)
        return LeadAssetGroup.objects.filter(lead=lead)

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get("workspace_id")
        lead_id = self.kwargs.get("lead_id")
        lead = _get_workspace_lead(workspace_id, lead_id)
        serializer.save(lead=lead, created_by=self.request.user)


def _parse_enrich_flag(value) -> bool:
    if value is True or value is False:
        return bool(value)
    return str(value or "").strip().lower() in {"1", "true", "yes", "on"}


class LeadCardScanBatchCreateView(WorkspaceModulePermissionMixin, APIView):
    """
    POST /api/v1/{workspace_id}/leads/bulk-ocr/
    Multipart: images[] (or image/file repeated), optional event_id, enrich (default false).
    Prefer bulk-ocr/presign/ for large batches (direct S3 upload).
    """

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def get_required_permission_action(self):
        return "create"

    def post(self, request, workspace_id=None, event_id=None):
        from apps.leads.services.lead_card_scan_service import (
            create_batch_from_uploads,
            enqueue_batch_items,
        )

        workspace = get_object_or_404(Workspace, id=workspace_id)
        resolved_event_id = (
            event_id
            or request.data.get("event_id")
            or request.data.get("event")
        )
        event = None
        if resolved_event_id:
            event = get_object_or_404(
                Event, id=resolved_event_id, workspace_id=workspace_id
            )

        files = []
        for key in ("images", "image", "file", "files"):
            files.extend(request.FILES.getlist(key))
        # Deduplicate if the same UploadedFile appears under multiple keys
        seen = set()
        unique_files = []
        for f in files:
            marker = id(f)
            if marker in seen:
                continue
            seen.add(marker)
            unique_files.append(f)

        enrich = _parse_enrich_flag(request.data.get("enrich", False))

        try:
            batch = create_batch_from_uploads(
                workspace=workspace,
                event=event,
                user=request.user,
                files=unique_files,
                enrich=enrich,
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        enqueue_batch_items(batch)
        batch.refresh_from_db()
        return Response(
            LeadCardScanBatchSerializer(batch).data,
            status=status.HTTP_202_ACCEPTED,
        )


class LeadCardScanPresignView(WorkspaceModulePermissionMixin, APIView):
    """
    POST /api/v1/{workspace_id}/leads/bulk-ocr/presign/
    JSON body: {
      files: [{filename, content_type, file_size?}, ...],
      event_id?, enrich?
    }
    Returns batch + per-file presigned PUT URLs for direct S3 upload.
    """

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.JSONParser]

    def get_required_permission_action(self):
        return "create"

    def post(self, request, workspace_id=None, event_id=None):
        from apps.leads.services.lead_card_scan_service import create_batch_for_presign

        workspace = get_object_or_404(Workspace, id=workspace_id)
        data = request.data if isinstance(request.data, dict) else {}
        resolved_event_id = (
            event_id or data.get("event_id") or data.get("event")
        )
        event = None
        if resolved_event_id:
            event = get_object_or_404(
                Event, id=resolved_event_id, workspace_id=workspace_id
            )

        files_meta = data.get("files") or data.get("images") or []
        if not isinstance(files_meta, list):
            return Response(
                {"error": "files must be a list of {filename, content_type}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        enrich = _parse_enrich_flag(data.get("enrich", False))
        try:
            batch, uploads = create_batch_for_presign(
                workspace=workspace,
                event=event,
                user=request.user,
                files_meta=files_meta,
                enrich=enrich,
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            {
                "batch": LeadCardScanBatchSerializer(batch).data,
                "uploads": uploads,
            },
            status=status.HTTP_201_CREATED,
        )


class LeadCardScanBatchStartView(WorkspaceModulePermissionMixin, APIView):
    """
    POST /api/v1/{workspace_id}/leads/bulk-ocr/{batch_id}/start/
    After client finishes PUT uploads, verify objects and enqueue OCR.
    """

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "create"

    def post(self, request, workspace_id=None, batch_id=None):
        from apps.leads.models.card_scan import LeadCardScanBatch
        from apps.leads.services.lead_card_scan_service import start_presigned_batch

        batch = get_object_or_404(
            LeadCardScanBatch.objects.prefetch_related("items"),
            id=batch_id,
            workspace_id=workspace_id,
        )
        try:
            batch = start_presigned_batch(batch)
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            LeadCardScanBatchSerializer(batch).data,
            status=status.HTTP_202_ACCEPTED,
        )


class LeadCardScanBatchDetailView(WorkspaceModulePermissionMixin, APIView):
    """
    GET /api/v1/{workspace_id}/leads/bulk-ocr/{batch_id}/
    Poll batch + per-item OCR / lead create status.
    """

    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id=None, batch_id=None):
        from apps.leads.models.card_scan import LeadCardScanBatch

        batch = get_object_or_404(
            LeadCardScanBatch.objects.prefetch_related("items"),
            id=batch_id,
            workspace_id=workspace_id,
        )
        return Response(LeadCardScanBatchSerializer(batch).data)
