import logging
from collections import defaultdict

from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.db import transaction
from django.db.models import Q

from apps.leads.models import Lead
from apps.linkedin_campaigns.api.serializers import (
    LinkedInConnectionSerializer,
    LinkedInSequenceSerializer,
    LinkedInSequenceWriteSerializer,
    LinkedInSequenceStepSerializer,
    LinkedInSequenceEnrollmentSerializer,
    LinkedInUnsubscribeSerializer,
    LinkedInSendLogSerializer,
)
from apps.linkedin_campaigns.models import (
    ACTIVE_AUTH_STATES,
    LinkedInAuthState,
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInSequence,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSequenceEnrollment,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInUnsubscribe,
    LinkedInEnrollmentStatus,
    get_workspace_daily_limits,
    save_workspace_daily_limits,
)
from apps.linkedin_campaigns.services.audience import preview_audience
from apps.linkedin_campaigns.services.connection import (
    start_linkedin_connection_auth,
    disconnect_linkedin_connection,
    set_default_connection,
    refresh_connection_profile,
    refresh_workspace_connection_profiles,
)
from apps.linkedin_campaigns.services import connection_auth
from apps.linkedin_campaigns.services.connection_auth import (
    AttemptNotFound,
    ChallengeUnavailable,
)
from apps.linkedin_campaigns.services.enrollment import manual_enroll_leads
from apps.workspaces.models import Workspace
from common.mixins import WorkspaceAdminMixin, WorkspaceAdminWriteMixin, WorkspaceMemberMixin

logger = logging.getLogger(__name__)


def _get_workspace(workspace_id):
    return get_object_or_404(Workspace, id=workspace_id)


DAILY_LIMIT_FIELDS = (
    'message_daily_limit',
    'connection_request_daily_limit',
    'inmail_daily_limit',
    'daily_send_limit',
)


def parse_daily_limit_fields(data: dict) -> dict:
    parsed: dict[str, int] = {}
    for field_name in DAILY_LIMIT_FIELDS:
        if field_name not in data or data[field_name] is None:
            continue
        try:
            value = int(data[field_name])
        except (TypeError, ValueError):
            raise ValueError(f'{field_name} must be a positive integer')
        if value < 1 or value > 100_000:
            raise ValueError(f'{field_name} must be between 1 and 100000')
        parsed[field_name] = value
    return parsed


def handle_unipile_view_error(exc: Exception) -> Response:
    from apps.linkedin_campaigns.services.unipile_client import UnipileError
    if isinstance(exc, UnipileError):
        if exc.status in (502, 503, 504):
            return Response(
                {
                    'error': 'Unipile gateway server is temporarily unavailable (502 Bad Gateway). Please try connecting again in a moment.',
                    'status': exc.status,
                },
                status=status.HTTP_502_BAD_GATEWAY if exc.status == 502 else status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        body = exc.body
        msg = None
        if isinstance(body, dict):
            msg = body.get('message') or body.get('title') or body.get('detail') or body.get('error')
            if not msg and 'type' in body:
                msg = body['type']
        elif isinstance(body, str) and not body.strip().startswith('<'):
            msg = body

        final_msg = str(msg) if msg else f"Unipile API error {exc.status}"
        clean_msg = final_msg.strip().lower()
        if clean_msg == 'invalid credentials':
            final_msg = 'Invalid credentials. Please check your LinkedIn email and password and try again.'
        elif clean_msg == 'resource not found.' or clean_msg == 'resource not found':
            final_msg = 'Resource not found. The recipient LinkedIn profile or provider ID could not be found, or you are trying to send a direct message to someone who is not a 1st-degree connection.'
        return Response({'error': final_msg}, status=status.HTTP_400_BAD_REQUEST)

    err_str = str(exc) if exc else ''
    if '502 Bad Gateway' in err_str or '503 Service' in err_str or '<html' in err_str:
        return Response(
            {'error': 'Unipile gateway server (502 Bad Gateway) is temporarily unavailable. Please try again in a moment.'},
            status=status.HTTP_502_BAD_GATEWAY,
        )
    return Response({'error': err_str or 'Failed to connect LinkedIn account'}, status=status.HTTP_400_BAD_REQUEST)


_AUTH_HTTP_STATUS = {
    LinkedInAuthState.CONNECTED: status.HTTP_200_OK,
    LinkedInAuthState.NOT_CONNECTED: status.HTTP_200_OK,
    LinkedInAuthState.AUTH_FAILED: status.HTTP_400_BAD_REQUEST,
    LinkedInAuthState.TWO_FA_FAILED: status.HTTP_400_BAD_REQUEST,
    LinkedInAuthState.TWO_FA_EXPIRED: status.HTTP_400_BAD_REQUEST,
    LinkedInAuthState.CONNECTION_FAILED: status.HTTP_400_BAD_REQUEST,
}


def auth_state_response(attempt, http_status=None):
    connection = connection_auth.current_connection_for(attempt)
    payload = connection_auth.serialize_attempt(
        attempt,
        connection_data=LinkedInConnectionSerializer(connection).data if connection else None,
    )
    resolved = http_status or _AUTH_HTTP_STATUS.get(
        payload['state'], status.HTTP_202_ACCEPTED,
    )
    return Response(payload, status=resolved)


class LinkedInConnectionViewSet(WorkspaceAdminMixin, viewsets.ViewSet):

    permission_classes = [IsAuthenticated]

    def list(self, request, workspace_id=None):
        force = str(request.query_params.get('refresh', '')).lower() in ('1', 'true', 'yes')
        try:
            refresh_workspace_connection_profiles(workspace_id, force=force)
        except Exception:
            pass

        connections = (
            LinkedInConnection.objects.filter(workspace_id=workspace_id)
            .exclude(status=LinkedInConnectionStatus.DISCONNECTED)
            .order_by('-is_default', '-updated_at')
        )
        return Response(LinkedInConnectionSerializer(connections, many=True).data)

    @action(detail=True, methods=['post'], url_path='refresh-profile')
    def refresh_profile(self, request, pk=None, workspace_id=None):
        connection = get_object_or_404(
            LinkedInConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        try:
            refresh_connection_profile(connection, force=True)
        except Exception as exc:
            return handle_unipile_view_error(exc)

        connection.refresh_from_db()
        return Response(LinkedInConnectionSerializer(connection).data)

    @action(detail=False, methods=['post'], url_path='connect')
    def connect(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        success_redirect_url = request.data.get('success_redirect_url')
        failure_redirect_url = request.data.get('failure_redirect_url')
        notify_url = request.data.get('notify_url')

        try:
            url, attempt = start_linkedin_connection_auth(
                workspace,
                request.user,
                success_redirect_url=success_redirect_url,
                failure_redirect_url=failure_redirect_url,
                notify_url=notify_url,
            )
            return Response({
                'url': url,
                'attempt_id': str(attempt.id),
                'expires_at': attempt.expires_at,
            })
        except Exception as exc:
            return handle_unipile_view_error(exc)

    @action(detail=False, methods=['post'], url_path='resend')
    def resend(self, request, workspace_id=None):
        from apps.linkedin_campaigns.services.connection import resend_linkedin_connection_auth

        workspace = _get_workspace(workspace_id)
        success_redirect_url = request.data.get('success_redirect_url')
        failure_redirect_url = request.data.get('failure_redirect_url')
        notify_url = request.data.get('notify_url')

        try:
            url, attempt = resend_linkedin_connection_auth(
                workspace,
                request.user,
                success_redirect_url=success_redirect_url,
                failure_redirect_url=failure_redirect_url,
                notify_url=notify_url,
            )
            return Response({
                'url': url,
                'attempt_id': str(attempt.id),
                'expires_at': attempt.expires_at,
            })
        except Exception as exc:
            return handle_unipile_view_error(exc)

    @action(detail=False, methods=['get'], url_path='attempt-status')
    def attempt_status(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        attempt = connection_auth.get_latest_attempt(workspace, request.user)
        if attempt and attempt.auth_state == LinkedInAuthState.CONNECTED:
            attempt = None

        connection = connection_auth.current_connection_for(attempt)
        payload = connection_auth.serialize_attempt(
            attempt,
            connection_data=LinkedInConnectionSerializer(connection).data if connection else None,
        )
        payload['status'] = attempt.status if attempt else 'none'
        payload['error_message'] = payload.get('error', '')
        return Response(payload)

    @action(detail=False, methods=['post'], url_path='cookie')
    def connect_cookie(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        li_at = request.data.get('li_at', '').strip()
        user_agent = request.data.get('user_agent', '').strip() or None
        if not li_at:
            return Response({'error': 'li_at cookie value is required'}, status=400)

        attempt = connection_auth.start_cookie_auth(
            workspace, request.user, li_at, user_agent,
        )
        return auth_state_response(attempt)

    @action(detail=False, methods=['post'], url_path='credentials')
    def connect_credentials(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        username = request.data.get('username', '').strip()
        password = request.data.get('password', '')
        if not username or not password:
            return Response({'error': 'Username and password are required'}, status=400)

        attempt = connection_auth.start_credentials_auth(
            workspace, request.user, username, password,
        )
        return auth_state_response(attempt)

    def _resolve_attempt(self, request, workspace, source=None):
        data = source if source is not None else request.data
        return connection_auth.resolve_attempt(
            workspace,
            request.user,
            attempt_id=str(data.get('attempt_id') or '').strip() or None,
            account_id=str(data.get('account_id') or '').strip() or None,
        )

    @action(detail=False, methods=['post'], url_path='checkpoint')
    def checkpoint(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        code = str(request.data.get('code') or '').strip()
        if not code:
            return Response({'error': 'Verification code is required'}, status=400)

        try:
            attempt = self._resolve_attempt(request, workspace)
        except AttemptNotFound:
            return Response(
                {
                    'error': 'This verification is no longer valid. Start connecting again.',
                    'state': LinkedInAuthState.NOT_CONNECTED,
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        try:
            attempt = connection_auth.submit_verification_code(
                workspace, request.user, attempt, code,
            )
        except ChallengeUnavailable as exc:
            return Response(
                {'error': str(exc), 'state': attempt.auth_state},
                status=status.HTTP_409_CONFLICT,
            )
        return auth_state_response(attempt)

    @action(detail=False, methods=['post'], url_path='checkpoint/try-another-way')
    def checkpoint_try_another_way(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        try:
            attempt = self._resolve_attempt(request, workspace)
        except AttemptNotFound:
            return Response(
                {
                    'error': 'This verification is no longer valid. Start connecting again.',
                    'state': LinkedInAuthState.NOT_CONNECTED,
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        try:
            attempt = connection_auth.request_alternate_method(
                workspace, request.user, attempt,
            )
        except ChallengeUnavailable as exc:
            return Response(
                {'error': str(exc), 'state': attempt.auth_state},
                status=status.HTTP_409_CONFLICT,
            )
        return auth_state_response(attempt)

    @action(detail=False, methods=['get'], url_path='checkpoint-status')
    def checkpoint_status(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        try:
            attempt = self._resolve_attempt(request, workspace, source=request.query_params)
        except AttemptNotFound:
            attempt = connection_auth.get_active_attempt(workspace, request.user)
            if attempt is None:
                return Response(
                    connection_auth.serialize_attempt(None) | {'status': 'none'},
                )

        attempt = connection_auth.refresh_attempt(workspace, request.user, attempt)

        connection = connection_auth.current_connection_for(attempt)
        payload = connection_auth.serialize_attempt(
            attempt,
            connection_data=LinkedInConnectionSerializer(connection).data if connection else None,
        )
        payload['status'] = (
            'connected' if payload['state'] == LinkedInAuthState.CONNECTED
            else 'pending' if payload['state'] in ACTIVE_AUTH_STATES
            else 'failed'
        )
        return Response(payload)

    @action(detail=False, methods=['post'], url_path='cancel-auth')
    def cancel_auth(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        attempt = connection_auth.get_active_attempt(workspace, request.user)
        if attempt is not None:
            attempt = connection_auth.abandon_attempt(attempt)
        return Response(connection_auth.serialize_attempt(None))

    @action(detail=True, methods=['post'], url_path='set-default')
    def set_default(self, request, pk=None, workspace_id=None):
        connection = get_object_or_404(
            LinkedInConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        if connection.status != LinkedInConnectionStatus.CONNECTED:
            return Response(
                {'error': 'Only connected LinkedIn profiles can be set as default'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        set_default_connection(connection)
        connection.refresh_from_db()
        return Response(LinkedInConnectionSerializer(connection).data)

    @action(detail=True, methods=['post'], url_path='disconnect')
    def disconnect(self, request, pk=None, workspace_id=None):
        connection = get_object_or_404(
            LinkedInConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        disconnect_linkedin_connection(connection)
        return Response({'status': 'disconnected'})

    def partial_update(self, request, pk=None, workspace_id=None):
        connection = get_object_or_404(
            LinkedInConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        if connection.status == LinkedInConnectionStatus.DISCONNECTED:
            return Response({'error': 'LinkedIn account is disconnected'}, status=400)
        data = request.data if isinstance(request.data, dict) else {}
        update_fields = ['updated_at']
        try:
            limits = parse_daily_limit_fields(data)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=400)
        for field_name, field_limit in limits.items():
            setattr(connection, field_name, field_limit)
            update_fields.append(field_name)
        if 'label' in data:
            connection.label = str(data.get('label') or '')[:255]
            update_fields.append('label')

        connection.save(update_fields=update_fields)
        return Response(LinkedInConnectionSerializer(connection).data)

    @action(detail=False, methods=['post'], url_path='disconnect-active')
    def disconnect_active(self, request, workspace_id=None):
        connections = LinkedInConnection.objects.filter(
            workspace_id=workspace_id,
        ).exclude(status=LinkedInConnectionStatus.DISCONNECTED)
        for conn in connections:
            disconnect_linkedin_connection(conn)
        return Response({'status': 'disconnected'})

    @action(detail=False, methods=['post'], url_path='update-global-limits')
    def update_global_limits(self, request, workspace_id=None):
        data = request.data if isinstance(request.data, dict) else {}
        try:
            limits = parse_daily_limit_fields(data)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=400)
        if not limits:
            return Response(
                {'error': f'At least one of {", ".join(DAILY_LIMIT_FIELDS)} is required'},
                status=400,
            )

        effective = save_workspace_daily_limits(workspace_id, limits)

        connections = LinkedInConnection.objects.filter(
            workspace_id=workspace_id,
        ).exclude(status=LinkedInConnectionStatus.DISCONNECTED)

        connections.update(updated_at=timezone.now(), **limits)
        updated = LinkedInConnection.objects.filter(
            workspace_id=workspace_id,
        ).exclude(status=LinkedInConnectionStatus.DISCONNECTED).order_by('-is_default', '-updated_at')

        return Response({
            'limits': effective,
            'connections': LinkedInConnectionSerializer(updated, many=True).data,
        })

    @action(detail=False, methods=['get'], url_path='global-limits')
    def global_limits(self, request, workspace_id=None):
        return Response(get_workspace_daily_limits(workspace_id))

    @action(detail=False, methods=['get'], url_path='relations')
    def list_relations(self, request, workspace_id=None):
        from apps.linkedin_campaigns.services.unipile_client import Unipile, UnipileError

        conn = (
            LinkedInConnection.objects.filter(
                workspace_id=workspace_id,
                status=LinkedInConnectionStatus.CONNECTED,
            )
            .order_by('-is_default', '-updated_at')
            .first()
        )
        if not conn:
            return Response(
                {'error': 'No connected LinkedIn account found for this workspace.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        limit = min(int(request.query_params.get('limit', 100)), 200)
        try:
            client = Unipile()
            raw = client.list_relations(conn.unipile_account_id, max_items=limit)
        except Exception as exc:
            return handle_unipile_view_error(exc)

        contacts = [
            {
                'provider_id': r.get('member_id') or r.get('provider_id') or r.get('id') or r.get('public_identifier'),
                'first_name': r.get('first_name', ''),
                'last_name': r.get('last_name', ''),
                'headline': r.get('headline', ''),
                'profile_picture_url': r.get('profile_picture_url') or r.get('picture_url'),
                'public_profile_url': r.get('public_profile_url') or r.get('profile_url'),
            }
            for r in raw
        ]
        return Response({'results': contacts, 'count': len(contacts)})

    @action(detail=False, methods=['post'], url_path='send-message')
    def send_direct_message(self, request, workspace_id=None):
        import json as _json
        from apps.linkedin_campaigns.services.unipile_client import Unipile, UnipileError

        data = request.data
        if not data or not isinstance(data, dict):
            try:
                data = _json.loads(request.body)
            except Exception:
                data = {}

        provider_id = (data.get('provider_id') or data.get('recipient_id') or data.get('member_id') or '').strip()
        text = (data.get('text') or '').strip()

        if not provider_id:
            return Response({'error': 'provider_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        if not text:
            return Response({'error': 'text is required'}, status=status.HTTP_400_BAD_REQUEST)

        conn = (
            LinkedInConnection.objects.filter(
                workspace_id=workspace_id,
                status=LinkedInConnectionStatus.CONNECTED,
            )
            .order_by('-is_default', '-updated_at')
            .first()
        )
        if not conn:
            return Response(
                {'error': 'No connected LinkedIn account found for this workspace.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            client = Unipile()
            result = client.start_chat(conn.unipile_account_id, [provider_id], text)
        except Exception as exc:
            return handle_unipile_view_error(exc)

        return Response(
            {
                'chat_id': result.get('chat_id') or result.get('id'),
                'message_id': result.get('message_id'),
            },
            status=status.HTTP_201_CREATED,
        )


def _existing_chat_id_for_lead(sequence, lead, enrollment=None):
    from apps.linkedin_campaigns.models import LinkedInMessageHistory

    chat_id = (
        LinkedInMessageHistory.objects.filter(
            workspace_id=sequence.workspace_id,
            sequence=sequence,
            lead=lead,
        )
        .exclude(unipile_chat_id='')
        .order_by('-timestamp', '-created_at')
        .values_list('unipile_chat_id', flat=True)
        .first()
    )
    if chat_id:
        return chat_id

    if enrollment:
        return (
            LinkedInSendLog.objects.filter(
                sequence_enrollment=enrollment,
                status=LinkedInSendLogStatus.SENT,
            )
            .exclude(unipile_chat_id='')
            .order_by('-sent_at', '-created_at')
            .values_list('unipile_chat_id', flat=True)
            .first()
        )
    return None


class LinkedInSequenceViewSet(WorkspaceAdminWriteMixin, WorkspaceMemberMixin, viewsets.ModelViewSet):
    """Members can list/read sequences; only workspace admins may create/update/delete."""

    permission_classes = [IsAuthenticated]

    def get_serializer_class(self):
        if self.action in ('create', 'update', 'partial_update'):
            return LinkedInSequenceWriteSerializer
        return LinkedInSequenceSerializer

    def get_queryset(self):
        return LinkedInSequence.objects.filter(
            workspace_id=self.kwargs['workspace_id']
        ).prefetch_related('steps', 'enrollments')

    def perform_create(self, serializer):
        serializer.save(
            workspace_id=self.kwargs['workspace_id'],
            created_by=self.request.user,
        )

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        return Response(
            LinkedInSequenceSerializer(serializer.instance).data,
            status=status.HTTP_201_CREATED,
        )

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        previous_status = instance.status
        previous_delays = (instance.min_delay_minutes, instance.max_delay_minutes)
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)

        from apps.linkedin_campaigns.services.enrollment import (
            apply_sequence_status_transition,
            reschedule_after_delay_change,
        )
        transition = apply_sequence_status_transition(serializer.instance, previous_status)

        sequence = serializer.instance
        if (sequence.min_delay_minutes, sequence.max_delay_minutes) != previous_delays and transition is None:
            # A resume or pause in the same request already re-planned (or
            # cleared) the queue; otherwise apply the new range to queued sends.
            reschedule_after_delay_change(sequence)

        return Response(LinkedInSequenceSerializer(serializer.instance).data)

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['workspace_id'] = self.kwargs.get('workspace_id')
        return ctx

    @action(detail=True, methods=['get', 'post', 'delete'], url_path='enrollments')
    def enrollments(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        if request.method == 'GET':
            try:
                from apps.linkedin_campaigns.tasks import process_due_linkedin_sequence_enrollments
                process_due_linkedin_sequence_enrollments()
            except Exception:
                pass
            qs = (
                LinkedInSequenceEnrollment.objects
                .filter(sequence=sequence)
                .exclude(status=LinkedInEnrollmentStatus.REMOVED)
                .select_related('lead')
            )
            return Response(LinkedInSequenceEnrollmentSerializer(qs[:100], many=True).data)

        if request.method == 'DELETE':
            from apps.linkedin_campaigns.services.enrollment import (
                remove_enrollments_from_sequence,
            )

            data = request.data if isinstance(request.data, dict) else {}
            enrollment_ids = data.get('enrollment_ids') or []
            lead_ids = data.get('lead_ids') or []
            remove_all_active = bool(data.get('remove_all_active'))
            if not enrollment_ids and not lead_ids and not remove_all_active:
                return Response(
                    {'error': 'Provide enrollment_ids, lead_ids, or remove_all_active=true'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            result = remove_enrollments_from_sequence(
                sequence,
                enrollment_ids=enrollment_ids,
                lead_ids=lead_ids,
                remove_all_active=remove_all_active,
            )
            return Response(result)

        select_all_filtered = request.data.get('select_all_filtered', False)
        lead_ids = request.data.get('lead_ids', [])

        if select_all_filtered:
            from apps.leads.services.lead_list_queryset import (
                filter_workspace_leads_queryset,
                workspace_leads_queryset,
            )
            queryset = workspace_leads_queryset(workspace_id)
            queryset = filter_workspace_leads_queryset(
                queryset,
                request,
                workspace_id=workspace_id,
            )
            enrolled_lead_ids = LinkedInSequenceEnrollment.objects.filter(
                sequence=sequence
            ).exclude(status=LinkedInEnrollmentStatus.REMOVED).values_list('lead_id', flat=True)
            queryset = queryset.exclude(id__in=enrolled_lead_ids).filter(
                linkedin_url__isnull=False
            ).exclude(linkedin_url='')
            lead_ids = list(queryset.values_list('id', flat=True))
        elif not isinstance(lead_ids, list):
            return Response({'error': 'lead_ids must be a list'}, status=status.HTTP_400_BAD_REQUEST)

        already_enrolled_ids = []
        if lead_ids:
            existing_enrollments = LinkedInSequenceEnrollment.objects.filter(
                sequence=sequence,
                lead_id__in=lead_ids,
            ).exclude(
                status=LinkedInEnrollmentStatus.REMOVED,
            ).values_list('lead_id', flat=True)
            already_enrolled_ids = [str(eid) for eid in existing_enrollments]

        new_lead_ids = [
            str(lid) for lid in lead_ids
            if str(lid) not in already_enrolled_ids
        ]

        enrolled_ids = list(already_enrolled_ids)
        skipped_ids = []

        if new_lead_ids:
            from apps.linkedin_campaigns.services.enrollment import manual_enroll_leads
            result = manual_enroll_leads(sequence, new_lead_ids)
            enrolled_ids.extend(result.get('enrolled', []))
            skipped_ids.extend(result.get('skipped', []))

        return Response({
            'enrolled': enrolled_ids,
            'skipped': skipped_ids
        }, status=status.HTTP_200_OK)

    @action(detail=True, methods=['get'], url_path='schedule-preview')
    def schedule_preview(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        enrollments = LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence
        ).exclude(
            status=LinkedInEnrollmentStatus.REMOVED,
        ).select_related('lead', 'sender_connection', 'current_step').order_by('next_send_at')

        by_status = {}
        for enr in enrollments:
            by_status[enr.status] = by_status.get(enr.status, 0) + 1

        timetable = []
        for enr in enrollments:
            step_name = enr.current_step.action_type if enr.current_step else 'Completed'
            lead_name = enr.lead.display_name or enr.lead.email or f"Lead #{str(enr.lead.id)[:8]}"
            next_at_str = enr.next_send_at.isoformat() if enr.next_send_at else None

            timetable.append({
                'enrollment_id': str(enr.id),
                'lead_id': str(enr.lead_id),
                'lead_name': lead_name,
                'linkedin_url': enr.lead.linkedin_url,
                'status': enr.status,
                'step_name': step_name,
                'step_order': enr.current_step_order,
                'scheduled_at': next_at_str,
                'sender_account': enr.sender_connection.linkedin_username if enr.sender_connection else None,
            })

        return Response({
            'sequence_id': str(sequence.id),
            'name': sequence.name,
            'timezone': sequence.timezone or 'UTC',
            'daily_limit': sequence.daily_limit,
            'min_delay_minutes': sequence.min_delay_minutes,
            'max_delay_minutes': sequence.max_delay_minutes,
            'send_window_start': str(sequence.send_window_start) if sequence.send_window_start else '09:00',
            'send_window_end': str(sequence.send_window_end) if sequence.send_window_end else '18:00',
            'start_date': str(sequence.start_date) if sequence.start_date else None,
            'end_date': str(sequence.end_date) if sequence.end_date else None,
            'total_enrollments': len(enrollments),
            'status_counts': {
                'scheduled': by_status.get(LinkedInEnrollmentStatus.ACTIVE, 0) + by_status.get(LinkedInEnrollmentStatus.QUEUED, 0),
                'sent': by_status.get(LinkedInEnrollmentStatus.MESSAGE_SENT, 0) + by_status.get(LinkedInEnrollmentStatus.CONNECTION_SENT, 0),
                'failed': by_status.get(LinkedInEnrollmentStatus.FAILED, 0),
                'skipped': by_status.get(LinkedInEnrollmentStatus.SKIPPED, 0),
                'replied': by_status.get(LinkedInEnrollmentStatus.REPLIED, 0),
                'completed': by_status.get(LinkedInEnrollmentStatus.COMPLETED, 0),
            },
            'timetable': timetable[:200],
        })

    @action(detail=False, methods=['post'], url_path='preview-audience')
    def workspace_preview_audience(self, request, workspace_id=None):
        audience_filter = request.data.get('audience_filter') or {}
        sample_size = int(request.data.get('sample_size') or 5)
        offset = int(request.data.get('offset') or 0)
        require_consent = bool(request.data.get('require_consent', False))
        data = preview_audience(
            workspace_id,
            audience_filter,
            require_consent=require_consent,
            sample_size=sample_size,
            offset=offset,
            user=request.user,
        )
        return Response(data)

    @action(detail=True, methods=['get'], url_path='preview-audience')
    def preview_audience_action(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        try:
            sample_size = int(request.query_params.get('sample_size') or 5)
        except (TypeError, ValueError):
            sample_size = 5
        try:
            offset = int(request.query_params.get('offset') or 0)
        except (TypeError, ValueError):
            offset = 0
        sample_size = max(1, min(200, sample_size))
        offset = max(0, offset)
        data = preview_audience(
            workspace_id,
            sequence.trigger_conditions or {},
            require_consent=bool(sequence.require_consent),
            sample_size=sample_size,
            offset=offset,
            user=request.user,
        )
        return Response(data)

    @action(detail=True, methods=['post'], url_path='enroll-audience')
    def enroll_audience_action(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        audience_filter = request.data.get('audience_filter')
        if audience_filter is not None and not isinstance(audience_filter, dict):
            return Response({'error': 'audience_filter must be an object'}, status=400)

        conditions = dict(sequence.trigger_conditions or {})
        if isinstance(audience_filter, dict):
            conditions.update(audience_filter)
        if 'audience_sync' in request.data:
            conditions['audience_sync'] = bool(request.data.get('audience_sync'))
        elif 'audience_sync' not in conditions:
            conditions['audience_sync'] = True
        sequence.trigger_conditions = conditions
        sequence.save(update_fields=['trigger_conditions', 'updated_at'])

        from apps.linkedin_campaigns.services.enrollment import enroll_audience_for_sequence
        result = enroll_audience_for_sequence(
            sequence,
            audience_filter=conditions,
            user=request.user,
        )
        return Response(result)

    @action(detail=True, methods=['get'], url_path='available-leads')
    def available_leads(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        from apps.leads.services.lead_list_queryset import (
            filter_workspace_leads_queryset,
            workspace_leads_queryset,
        )
        queryset = workspace_leads_queryset(workspace_id)
        queryset = filter_workspace_leads_queryset(
            queryset,
            request,
            workspace_id=workspace_id,
        )

        has_linkedin = request.query_params.get('has_linkedin')
        if has_linkedin == 'true':
            queryset = queryset.filter(linkedin_url__isnull=False).exclude(linkedin_url='')
        elif has_linkedin == 'false':
            queryset = queryset.filter(Q(linkedin_url__isnull=True) | Q(linkedin_url=''))

        enrolled_lead_ids = LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence
        ).exclude(status=LinkedInEnrollmentStatus.REMOVED).values_list('lead_id', flat=True)
        queryset = queryset.exclude(id__in=enrolled_lead_ids)

        page = self.paginate_queryset(queryset)
        leads_list = page if page is not None else queryset



        data = []
        for lead in leads_list:
            data.append({
                "id": str(lead.id),
                "name": lead.display_name or f"{lead.first_name} {lead.last_name}".strip(),
                "first_name": lead.first_name,
                "last_name": lead.last_name,
                "company": lead.company,
                "linkedin_url": lead.linkedin_url,
                "email": lead.email,
                "campaign_status": "not_selected",
            })

        if page is not None:
            return self.get_paginated_response(data)
        return Response(data)

    @action(detail=True, methods=['get'], url_path='selected-leads')
    def selected_leads(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        enrollments = LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence
        ).exclude(status=LinkedInEnrollmentStatus.REMOVED).select_related('lead')

        page = self.paginate_queryset(enrollments)
        target_list = page if page is not None else enrollments

        data = []
        for enr in target_list:
            lead = enr.lead
            if not lead:
                continue
            data.append({
                "id": str(lead.id),
                "name": lead.display_name or f"{lead.first_name} {lead.last_name}".strip(),
                "linkedin_url": lead.linkedin_url or "",
                "campaign_status": "selected",
                "enrollment_id": str(enr.id),
                "enrollment_status": enr.status,
            })

        if page is not None:
            return self.get_paginated_response(data)
        return Response(data)

    @action(detail=True, methods=['delete'], url_path=r'enrollments/(?P<lead_id>[^/.]+)')
    def remove_lead_enrollment(self, request, pk=None, lead_id=None, workspace_id=None):
        from apps.linkedin_campaigns.services.enrollment import (
            remove_enrollments_from_sequence,
        )

        sequence = self.get_object()
        exists = LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence,
            lead_id=lead_id,
        ).exclude(status=LinkedInEnrollmentStatus.REMOVED).exists()
        if not exists:
            return Response(
                {'error': 'Enrollment not found.'},
                status=status.HTTP_404_NOT_FOUND
            )

        remove_enrollments_from_sequence(sequence, lead_ids=[lead_id])
        return Response(status=status.HTTP_204_NO_CONTENT)


    @action(detail=True, methods=['get', 'post'], url_path='steps')
    def steps(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        if request.method == 'GET':
            from apps.linkedin_campaigns.services.sequence_engine import repair_sequence_step_orders
            repair_sequence_step_orders(sequence)
            steps = sequence.steps.all().order_by('step_order')
            return Response(LinkedInSequenceStepSerializer(steps, many=True).data)
        serializer = LinkedInSequenceStepSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        step_order = request.data.get('step_order') or (
            sequence.steps.count() + 1
        )
        step = LinkedInSequenceStep.objects.create(
            sequence=sequence,
            step_order=step_order,
            **{k: v for k, v in serializer.validated_data.items() if k != 'step_order'},
        )
        return Response(LinkedInSequenceStepSerializer(step).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'steps/(?P<step_id>[^/.]+)')
    def step_detail(self, request, pk=None, step_id=None, workspace_id=None):
        sequence = self.get_object()
        step = get_object_or_404(LinkedInSequenceStep, id=step_id, sequence=sequence)
        if request.method == 'DELETE':
            step.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        serializer = LinkedInSequenceStepSerializer(step, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


    @action(detail=True, methods=['post'], url_path='compile-graph')
    def compile_graph(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        from django.core.exceptions import ValidationError as DjangoValidationError
        from apps.linkedin_campaigns.services.sequence_engine import compile_react_flow_to_sequence_steps
        try:
            with transaction.atomic():
                steps = compile_react_flow_to_sequence_steps(sequence)
            data = LinkedInSequenceStepSerializer(steps, many=True).data
        except DjangoValidationError as exc:
            return Response({'error': ' '.join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            # Name the failure instead of Django's bare "Server Error (500)" page, so a
            # save that breaks on a campaign's real data can be diagnosed from the toast.
            logger.exception('compile-graph failed for LinkedIn sequence %s', sequence.id)
            return Response(
                {'error': f"Couldn't save the sequence ({type(exc).__name__}: {exc})"[:500]},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response({
            'status': 'compiled',
            'step_count': len(steps),
            'steps': data,
        }, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='launch')
    def launch(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()

        connection = sequence.sender_connection
        if not connection:
            from apps.linkedin_campaigns.services.sender_pool import resolve_sequence_connection
            connection = resolve_sequence_connection(sequence)
            if connection:
                sequence.sender_connection = connection
                sequence.save(update_fields=['sender_connection'])

        if not connection:
            return Response(
                {'error': 'A connected LinkedIn sender account is required to launch campaign. Please connect a LinkedIn account first.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if connection.workspace_id != sequence.workspace_id:
            return Response(
                {'error': 'Selected LinkedIn sender account does not belong to this workspace.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if connection.status != 'connected' or not connection.unipile_account_id:
            return Response(
                {'error': f'LinkedIn sender account is {connection.status}. Reconnect account before launch.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        enrollment_qs = sequence.enrollments.exclude(
            status=LinkedInEnrollmentStatus.REMOVED,
        )
        enrollments_count = enrollment_qs.count()
        if enrollments_count == 0:
            return Response(
                {'error': 'Campaign must have at least one selected lead before launch.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        steps = list(sequence.steps.filter(is_enabled=True).order_by('step_order'))
        if not steps:
            return Response(
                {'error': 'Campaign sequence must have at least one enabled step before launch.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.linkedin_campaigns.services.sequence_engine import validate_sequence_step_schedule
        try:
            validate_sequence_step_schedule(steps)
        except Exception as schedule_err:
            return Response(
                {'error': f'Invalid schedule order: {str(schedule_err)}'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from django.utils import timezone
        from apps.linkedin_campaigns.services.enrollment import pick_balanced_connection
        from apps.linkedin_campaigns.services.progressive_scheduler import (
            reschedule_sequence_enrollments_progressively,
        )
        first_step = steps[0]
        first_send_at = first_step.scheduled_at or first_step.configured_at or timezone.now()

        for enrollment in enrollment_qs:
            enrollment.current_step = first_step
            enrollment.current_step_order = first_step.step_order
            enrollment.status = 'active'
            update_fields = ['current_step', 'current_step_order', 'status']
            if enrollment.sender_connection_id is None:
                enrollment.sender_connection = pick_balanced_connection(sequence) or connection
                update_fields.append('sender_connection')
            enrollment.save(update_fields=update_fields)

        sequence.status = 'active'
        sequence.save(update_fields=['status'])

        reschedule_sequence_enrollments_progressively(sequence, base_datetime=first_send_at)

        return Response({
            'status': 'launched',
            'sequence_id': str(sequence.id),
            'enrolled_count': enrollments_count,
            'first_step_order': first_step.step_order,
            'first_send_at': first_send_at,
        }, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='pause')
    def pause(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        from apps.linkedin_campaigns.services.enrollment import pause_sequence
        pause_sequence(sequence)
        return Response(LinkedInSequenceSerializer(sequence).data)

    @action(detail=True, methods=['post'], url_path='resume')
    def resume(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        from apps.linkedin_campaigns.services.enrollment import resume_sequence
        resume_sequence(sequence)
        return Response(LinkedInSequenceSerializer(sequence).data)

    @action(detail=True, methods=['post'], url_path='stop')
    def stop(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        sequence.status = LinkedInSequenceStatus.ARCHIVED
        sequence.save(update_fields=['status'])
        return Response(LinkedInSequenceSerializer(sequence).data)

    @action(detail=True, methods=['post'], url_path='duplicate')
    def duplicate(self, request, pk=None, workspace_id=None):
        from apps.linkedin_campaigns.services.sequence_ops import duplicate_sequence

        clone = duplicate_sequence(self.get_object(), user=request.user)
        return Response(LinkedInSequenceSerializer(clone).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['get'], url_path='analytics')
    def analytics(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        from apps.linkedin_campaigns.services.analytics import get_sequence_analytics
        data = get_sequence_analytics(sequence)
        return Response(data)

    @action(detail=True, methods=['get'], url_path='account-stats')
    def account_stats(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        from apps.linkedin_campaigns.services.account_analytics import (
            get_campaign_account_stats,
        )
        return Response(get_campaign_account_stats(sequence))

    @action(detail=True, methods=['get'], url_path='tasks')
    def tasks(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        from apps.linkedin_campaigns.services.account_analytics import get_campaign_tasks

        params = request.query_params
        return Response(get_campaign_tasks(
            sequence,
            page=params.get('page') or 1,
            page_size=params.get('page_size') or 25,
            connection_id=params.get('connection_id') or None,
            task_status=params.get('status') or None,
            action=params.get('action') or None,
            search=params.get('search') or None,
        ))

    @action(detail=True, methods=['get'], url_path='usage')
    def usage(self, request, pk=None, workspace_id=None):
        from datetime import date as _date
        sequence = self.get_object()
        from apps.linkedin_campaigns.models import get_usage_summary
        from apps.linkedin_campaigns.services.sender_pool import check_linkedin_send_limit

        today = _date.today()

        if sequence.daily_send_reset_at != today:
            from apps.linkedin_campaigns.models import LinkedInSequence as _LS
            _LS.objects.filter(pk=sequence.pk).update(daily_send_count=0, daily_send_reset_at=today)
            sequence.daily_send_count = 0

        usage_rows = get_usage_summary(
            workspace_id=sequence.workspace_id,
            sequence_id=sequence.id,
        )

        sender_conn = sequence.sender_connection
        account_stats = None
        if sender_conn:
            check_linkedin_send_limit(sender_conn)
            sender_conn.refresh_from_db(fields=[
                'daily_send_count', 'daily_send_limit', 'daily_send_reset_at',
                'connection_request_note_daily_limit',
                'connection_request_note_daily_send_count',
            ])
            note_limit = sender_conn.connection_request_note_daily_limit or 0
            note_used = sender_conn.connection_request_note_daily_send_count or 0
            account_stats = {
                'id': str(sender_conn.id),
                'label': sender_conn.label or sender_conn.linkedin_username or '',
                'status': sender_conn.status,
                'daily_limit': sender_conn.daily_send_limit,
                'daily_send_count': sender_conn.daily_send_count,
                'remaining': max(0, sender_conn.daily_send_limit - sender_conn.daily_send_count),
                'connection_request_note_limit': note_limit,
                'connection_request_note_used': note_used,
                'connection_request_note_remaining': max(0, note_limit - note_used),
            }

        return Response({
            'date': today.isoformat(),
            'daily_limit': sequence.daily_limit,
            'daily_send_count': sequence.daily_send_count,
            'remaining_capacity': max(0, sequence.daily_limit - sequence.daily_send_count),
            'send_window_start': (
                sequence.send_window_start.strftime('%H:%M') if sequence.send_window_start else None
            ),
            'send_window_end': (
                sequence.send_window_end.strftime('%H:%M') if sequence.send_window_end else None
            ),
            'send_weekdays': sequence.send_weekdays if sequence.send_weekdays else [0, 1, 2, 3, 4],
            'timezone': sequence.timezone or 'UTC',
            'start_date': sequence.start_date.isoformat() if sequence.start_date else None,
            'campaign_status': sequence.status,
            'by_action_type': {
                row['action_type']: row['total']
                for row in usage_rows
            },
            'sender_account': account_stats,
        })


    @action(detail=True, methods=['get'], url_path='history')
    def history(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        enrollments = (
            LinkedInSequenceEnrollment.objects.filter(sequence=sequence)
            .select_related('lead', 'current_step', 'sender_connection')
            .prefetch_related('send_logs', 'send_logs__sequence_step')
            .order_by('-enrolled_at')
        )

        total_enrolled = enrollments.count()
        replied_count = enrollments.filter(status=LinkedInEnrollmentStatus.REPLIED).count()
        completed_count = enrollments.filter(status=LinkedInEnrollmentStatus.COMPLETED).count()

        from apps.linkedin_campaigns.models import LinkedInMessageHistory

        messages_by_lead = defaultdict(list)
        for msg in LinkedInMessageHistory.objects.filter(
            workspace_id=sequence.workspace_id,
            sequence=sequence,
            lead_id__in=[enr.lead_id for enr in enrollments if enr.lead_id],
        ).order_by('timestamp', 'created_at'):
            messages_by_lead[msg.lead_id].append({
                'id': str(msg.id),
                'direction': msg.direction,
                'action_type': msg.action_type,
                'message_text': msg.message_text,
                'unipile_message_id': msg.unipile_message_id,
                'unipile_chat_id': msg.unipile_chat_id,
                'timestamp': msg.timestamp,
            })

        history_items = []
        for enr in enrollments:
            logs = enr.send_logs.all().order_by('created_at')
            log_items = []
            for lg in logs:
                log_items.append({
                    'id': str(lg.id),
                    'action_type': lg.sequence_step.action_type if lg.sequence_step else 'outreach',
                    'step_order': lg.sequence_step.step_order if lg.sequence_step else None,
                    'status': lg.status,
                    'sent_at': lg.sent_at,
                    'replied_at': lg.replied_at,
                    'created_at': lg.created_at,
                    'error_message': lg.error_message,
                    'unipile_chat_id': lg.unipile_chat_id,
                })

            lead = enr.lead
            message_items = messages_by_lead.get(enr.lead_id, []) if lead else []

            history_items.append({
                'id': str(enr.id),
                'lead_id': str(lead.id) if lead else None,
                'lead_name': (lead.display_name if lead else 'Unknown Lead') or 'Unknown Lead',
                'lead_email': (lead.email if lead else '') or '',
                'lead_company': (getattr(lead, 'company_name', '') if lead else '') or '',
                'lead_title': (getattr(lead, 'job_title', '') if lead else '') or '',
                'lead_linkedin_url': (lead.linkedin_url if lead else '') or '',
                'sender_username': (enr.sender_connection.linkedin_username if enr.sender_connection else '') or '',
                'status': enr.status,
                'current_step_order': enr.current_step_order,
                'current_step_action': enr.current_step.action_type if enr.current_step else None,
                'enrolled_at': enr.enrolled_at,
                'next_send_at': enr.next_send_at,
                'last_sent_at': enr.last_sent_at,
                'logs': log_items,
                'messages': message_items,
            })

        return Response({
            'sequence_id': str(sequence.id),
            'sequence_name': sequence.name,
            'stats': {
                'total_enrolled': total_enrolled,
                'replied_count': replied_count,
                'completed_count': completed_count,
            },
            'history': history_items,
        })

    @action(detail=True, methods=['post'], url_path='send-message')
    def send_message(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        lead_id = request.data.get('lead_id')
        message_text = request.data.get('message_text', '').strip()

        if not lead_id or not message_text:
            return Response(
                {'error': 'lead_id and message_text are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            lead = Lead.objects.get(id=lead_id, workspace_id=workspace_id)
        except Lead.DoesNotExist:
            return Response(
                {'error': 'Lead not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        enrollment = LinkedInSequenceEnrollment.objects.filter(
            sequence=sequence,
            lead=lead,
        ).first()

        from apps.linkedin_campaigns.services.sender_pool import resolve_sequence_connection
        connection = (
            enrollment.sender_connection if (enrollment and enrollment.sender_connection)
            else resolve_sequence_connection(sequence)
        )

        if not connection or not connection.unipile_account_id:
            return Response(
                {'error': 'No connected LinkedIn account available.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.linkedin_campaigns.services.unipile_client import Unipile
        from apps.linkedin_campaigns.services.send_orchestrator import (
            extract_linkedin_slug,
            is_connected_from_profile,
            render_linkedin_content,
        )
        from apps.linkedin_campaigns.models import LinkedInMessageHistory, LinkedInMessageDirection

        existing_chat_id = _existing_chat_id_for_lead(sequence, lead, enrollment)

        client = Unipile()
        try:
            sender_name = connection.label or connection.linkedin_username if connection else ""
            rendered_text = render_linkedin_content(message_text, lead, sender_name=sender_name)

            if existing_chat_id:
                sent = client.send_message(existing_chat_id, rendered_text)
                chat_id = existing_chat_id
                msg_id = sent.get("message_id") or sent.get("id") or ""
            else:
                slug = extract_linkedin_slug(lead.linkedin_url or '')
                profile = client.get_profile(connection.unipile_account_id, slug)
                provider_id = profile.get("provider_id")
                if not provider_id:
                    return Response(
                        {'error': 'Could not resolve LinkedIn recipient profile.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if not is_connected_from_profile(profile):
                    return Response(
                        {'error': (
                            'This lead is not a 1st-degree connection yet, so a direct '
                            'message cannot be sent. Connect with them first, or use an '
                            'InMail step in the sequence.'
                        )},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                chat = client.start_chat(connection.unipile_account_id, [provider_id], rendered_text)
                chat_id = chat.get("chat_id") or chat.get("id") or ""
                msg_id = chat.get("message_id") or ""

            hist = LinkedInMessageHistory.objects.create(
                workspace_id=sequence.workspace_id,
                lead=lead,
                sequence=sequence,
                enrollment=enrollment,
                sender_connection=connection,
                direction=LinkedInMessageDirection.OUTBOUND,
                action_type='direct_message',
                message_text=rendered_text,
                unipile_message_id=msg_id,
                unipile_chat_id=chat_id,
                timestamp=timezone.now(),
            )

            return Response({
                'status': 'sent',
                'message': {
                    'id': str(hist.id),
                    'direction': hist.direction,
                    'action_type': hist.action_type,
                    'message_text': hist.message_text,
                    'unipile_message_id': hist.unipile_message_id,
                    'unipile_chat_id': hist.unipile_chat_id,
                    'timestamp': hist.timestamp.isoformat(),
                }
            })
        except Exception as exc:
            return handle_unipile_view_error(exc)


@api_view(['POST'])
@permission_classes([AllowAny])
def unipile_webhook_listener(request):
    payload = request.data or {}

    if not (payload.get('event') or payload.get('type')) and payload.get('name'):
        from apps.linkedin_campaigns.services.connection import resolve_connection_attempt_from_callback
        attempt = resolve_connection_attempt_from_callback(payload)
        if attempt:
            return Response({'status': 'processed', 'attempt_status': attempt.status}, status=status.HTTP_200_OK)
        return Response({'status': 'skipped', 'reason': 'no_matching_attempt'}, status=status.HTTP_200_OK)

    from apps.linkedin_campaigns.services.webhooks import handle_unipile_webhook_event
    res = handle_unipile_webhook_event(payload)
    return Response(res, status=status.HTTP_200_OK)



