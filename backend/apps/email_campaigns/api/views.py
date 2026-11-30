from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods

from apps.email_campaigns.api.serializers import (
    EmailCampaignSerializer,
    EmailCampaignWriteSerializer,
    EmailSendLogSerializer,
    EmailSequenceSerializer,
    EmailSequenceWriteSerializer,
    EmailUnsubscribeSerializer,
    MailboxConnectionSerializer,
    SequenceEnrollmentSerializer,
    SequenceStepSerializer,
)
from apps.email_campaigns.models import (
    CampaignStatus,
    EmailCampaign,
    EmailSendLog,
    EmailSequence,
    EmailUnsubscribe,
    EnrollmentStatus,
    MAILBOX_DAILY_SEND_LIMIT_MAX,
    MAILBOX_DAILY_SEND_LIMIT_MIN,
    MailboxConnection,
    MailboxConnectionStatus,
    SendLogSource,
    SendLogStatus,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
    UnsubscribeSource,
)
from apps.email_campaigns.services.audience import (
    parse_require_consent,
    preview_audience,
)
from apps.email_campaigns.services.billing_gate import workspace_has_email_campaigns_access
from apps.email_campaigns.services.broadcast import (
    estimate_send,
    start_broadcast_campaign,
)
from apps.email_campaigns.services.enrollment import (
    enroll_audience_for_sequence,
    manual_enroll_leads,
)
from apps.email_campaigns.services.mailbox_defaults import set_default_mailbox
from apps.email_campaigns.services.mailbox_oauth import (
    complete_mailbox_oauth,
    create_or_update_smtp_mailbox,
    disconnect_mailbox,
    start_mailbox_oauth,
)
from apps.email_campaigns.services.mailbox_send import send_via_mailbox
from apps.email_campaigns.services.outreach_automations import (
    find_outreach_overlaps,
    list_outreach_automations,
    set_automation_paused,
)
from apps.email_campaigns.services.unsubscribe import record_unsubscribe
from common.csv_safety import SafeCsvWriter
from apps.email_campaigns.tasks import start_broadcast_campaign_task
from apps.workspaces.models import Workspace, WorkspaceMembership
from common.mixins import WorkspaceAdminMixin, WorkspaceAdminWriteMixin, WorkspaceMemberMixin


def _get_workspace(workspace_id):
    return get_object_or_404(Workspace, id=workspace_id)


def _check_member(user, workspace_id):
    return WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=user,
        is_active=True,
    ).exists()


def _check_billing(workspace):
    if not workspace_has_email_campaigns_access(workspace):
        return Response(
            {'error': 'Email campaigns require a Business plan or higher.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


class MailboxConnectionViewSet(WorkspaceAdminMixin, viewsets.ViewSet):
    """Admin-only workspace mailbox management (no campaigns billing gate)."""

    permission_classes = [IsAuthenticated]

    def list(self, request, workspace_id=None):
        # Defer credentials — list serializer never needs secrets, and a
        # FERNET_KEY mismatch must not 500 the whole mailbox page.
        connections = (
            MailboxConnection.objects.filter(workspace_id=workspace_id)
            .exclude(status=MailboxConnectionStatus.DISCONNECTED)
            .defer('credentials')
            .order_by('-is_default', '-updated_at')
        )
        return Response(MailboxConnectionSerializer(connections, many=True).data)

    @action(detail=False, methods=['post'], url_path='connect')
    def connect(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        provider = request.data.get('provider', '')
        redirect_uri = request.data.get('redirect_uri', '')
        app_domain = request.data.get('app_domain', '')
        try:
            payload = start_mailbox_oauth(
                workspace,
                request.user,
                provider,
                redirect_uri=redirect_uri,
                app_domain=app_domain or None,
            )
            return Response(payload)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='callback')
    def callback(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        provider = request.data.get('provider', '')
        try:
            payload = complete_mailbox_oauth(
                workspace,
                request.user,
                provider,
                code=request.data.get('code', ''),
                state=request.data.get('state', ''),
                redirect_uri=request.data.get('redirect_uri') or None,
            )
            return Response(payload)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='smtp')
    def create_smtp(self, request, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        try:
            connection = create_or_update_smtp_mailbox(
                workspace,
                request.user,
                request.data if isinstance(request.data, dict) else {},
            )
            return Response(
                MailboxConnectionSerializer(connection).data,
                status=status.HTTP_201_CREATED,
            )
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['patch', 'put'], url_path='smtp')
    def update_smtp(self, request, pk=None, workspace_id=None):
        workspace = _get_workspace(workspace_id)
        connection = get_object_or_404(
            MailboxConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        if connection.status == MailboxConnectionStatus.DISCONNECTED:
            return Response({'error': 'Mailbox is disconnected'}, status=400)
        try:
            updated = create_or_update_smtp_mailbox(
                workspace,
                request.user,
                request.data if isinstance(request.data, dict) else {},
                connection=connection,
            )
            return Response(MailboxConnectionSerializer(updated).data)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='set-default')
    def set_default(self, request, pk=None, workspace_id=None):
        connection = get_object_or_404(
            MailboxConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        if connection.status != MailboxConnectionStatus.CONNECTED:
            return Response(
                {'error': 'Only connected mailboxes can be set as default'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        set_default_mailbox(connection)
        connection.refresh_from_db()
        return Response(MailboxConnectionSerializer(connection).data)

    def partial_update(self, request, pk=None, workspace_id=None):
        """Update non-secret mailbox settings (e.g. daily_send_limit, label)."""
        connection = get_object_or_404(
            MailboxConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        if connection.status == MailboxConnectionStatus.DISCONNECTED:
            return Response({'error': 'Mailbox is disconnected'}, status=400)
        data = request.data if isinstance(request.data, dict) else {}
        update_fields = ['updated_at']
        if 'daily_send_limit' in data:
            try:
                limit = int(data['daily_send_limit'])
            except (TypeError, ValueError):
                return Response(
                    {'error': 'daily_send_limit must be a positive integer'},
                    status=400,
                )
            if limit < MAILBOX_DAILY_SEND_LIMIT_MIN or limit > MAILBOX_DAILY_SEND_LIMIT_MAX:
                return Response(
                    {
                        'error': (
                            'daily_send_limit must be between '
                            f'{MAILBOX_DAILY_SEND_LIMIT_MIN} and '
                            f'{MAILBOX_DAILY_SEND_LIMIT_MAX}'
                        ),
                    },
                    status=400,
                )
            connection.daily_send_limit = limit
            update_fields.append('daily_send_limit')
        if 'label' in data:
            connection.label = str(data.get('label') or '')[:255]
            update_fields.append('label')
        if 'display_name' in data:
            connection.display_name = str(data.get('display_name') or '')[:255]
            update_fields.append('display_name')
        if len(update_fields) == 1:
            return Response(
                {'error': 'No updatable fields provided'},
                status=400,
            )
        limit_changed = 'daily_send_limit' in update_fields
        if limit_changed:
            from apps.email_campaigns.services.sequence_ops import (
                PAUSE_BEFORE_CAPACITY_EDIT_MESSAGE,
                active_sequences_using_mailbox,
            )

            active = active_sequences_using_mailbox(
                workspace_id=workspace_id,
                mailbox_id=connection.id,
            )
            if active:
                names = ', '.join(s.name for s in active[:3])
                extra = f' ({len(active) - 3} more)' if len(active) > 3 else ''
                return Response(
                    {
                        'error': (
                            f'{PAUSE_BEFORE_CAPACITY_EDIT_MESSAGE} '
                            f'Active campaign(s) using this mailbox: {names}{extra}.'
                        ),
                    },
                    status=400,
                )
        connection.save(update_fields=update_fields)
        return Response(MailboxConnectionSerializer(connection).data)

    def destroy(self, request, pk=None, workspace_id=None):
        connection = get_object_or_404(
            MailboxConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        disconnect_mailbox(connection)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def test(self, request, pk=None, workspace_id=None):
        connection = get_object_or_404(
            MailboxConnection,
            id=pk,
            workspace_id=workspace_id,
        )
        result = send_via_mailbox(
            connection,
            to=connection.email_address,
            subject='Test email from Mathiverse',
            html='<p>This is a test email from your connected mailbox.</p>',
        )
        EmailSendLog.objects.create(
            workspace_id=workspace_id,
            recipient_email=connection.email_address,
            mailbox_connection=connection,
            source=SendLogSource.MAILBOX_TEST,
            provider_message_id=result.provider_message_id,
            status=SendLogStatus.SENT if result.success else SendLogStatus.FAILED,
            error_message=result.error or '',
            sent_at=timezone.now() if result.success else None,
        )
        if result.success:
            return Response({'sent': True, 'message_id': result.provider_message_id})
        return Response({'error': result.error}, status=status.HTTP_400_BAD_REQUEST)


class OutreachAutomationsViewSet(WorkspaceAdminWriteMixin, WorkspaceMemberMixin, viewsets.ViewSet):
    """
    Catalog of customer-facing one-shot emails (event/form/card/template triggers)
    surfaced in the Outreach hub. Pause/resume toggles underlying enabled flags.
    """

    permission_classes = [IsAuthenticated]
    permission_module = 'email_campaign'

    def list(self, request, workspace_id=None):
        items = list_outreach_automations(workspace_id)
        status_filter = (request.query_params.get('status') or '').strip().lower()
        if status_filter in ('active', 'paused'):
            items = [i for i in items if i.get('status') == status_filter]
        return Response({'results': items, 'count': len(items)})

    @action(detail=False, methods=['get'], url_path='overlaps')
    def overlaps(self, request, workspace_id=None):
        trigger = request.query_params.get('trigger') or ''
        if not trigger:
            return Response(
                {'error': 'trigger query param is required'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        overlaps = find_outreach_overlaps(
            workspace_id,
            trigger=trigger,
            scope_type=request.query_params.get('scope_type') or None,
            scope_id=request.query_params.get('scope_id') or None,
        )
        return Response({'results': overlaps, 'count': len(overlaps)})

    @action(detail=False, methods=['post'], url_path='pause')
    def pause(self, request, workspace_id=None):
        automation_id = (request.data.get('id') or '').strip()
        paused = request.data.get('paused')
        if not automation_id:
            return Response({'error': 'id is required'}, status=status.HTTP_400_BAD_REQUEST)
        if paused is None:
            return Response(
                {'error': 'paused (boolean) is required'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            item = set_automation_paused(
                workspace_id,
                automation_id,
                paused=bool(paused),
            )
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(item)


class EmailCampaignViewSet(WorkspaceAdminWriteMixin, WorkspaceMemberMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    permission_module = 'email_campaign'

    def get_serializer_class(self):
        if self.action in ('create', 'update', 'partial_update'):
            return EmailCampaignWriteSerializer
        return EmailCampaignSerializer

    def get_queryset(self):
        return EmailCampaign.objects.filter(
            workspace_id=self.kwargs['workspace_id']
        ).select_related('sender_connection', 'email_template')

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        workspace = _get_workspace(self.kwargs.get('workspace_id'))
        billing_err = _check_billing(workspace)
        if billing_err:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied(billing_err.data['error'])

    def perform_create(self, serializer):
        serializer.save(
            workspace_id=self.kwargs['workspace_id'],
            created_by=self.request.user,
        )

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['workspace_id'] = self.kwargs.get('workspace_id')
        return ctx

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        return Response(
            EmailCampaignSerializer(serializer.instance).data,
            status=status.HTTP_201_CREATED,
        )

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return Response(EmailCampaignSerializer(serializer.instance).data)

    def destroy(self, request, pk=None, workspace_id=None):
        """Delete legacy one-time sends (blocked while actively sending)."""
        campaign = self.get_object()
        if campaign.status == CampaignStatus.SENDING:
            return Response(
                {
                    'error': (
                        'This one-time send is still sending. '
                        'Cancel it first, then delete.'
                    ),
                },
                status=400,
            )
        campaign.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path='preview-audience')
    def preview_audience_action(self, request, pk=None, workspace_id=None):
        campaign = self.get_object()
        data = preview_audience(
            workspace_id,
            campaign.audience_filter,
            require_consent=campaign.require_consent,
            user=request.user,
        )
        estimate = estimate_send(campaign, recipient_count=data['count'])
        data.update(estimate)
        return Response(data)

    @action(detail=True, methods=['get'], url_path='send-estimate')
    def send_estimate_action(self, request, pk=None, workspace_id=None):
        campaign = self.get_object()
        return Response(estimate_send(campaign))

    @action(detail=True, methods=['get'], url_path='analytics')
    def analytics(self, request, pk=None, workspace_id=None):
        from apps.email_campaigns.services.analytics import build_broadcast_analytics

        campaign = self.get_object()
        return Response(build_broadcast_analytics(campaign))

    @action(detail=True, methods=['post'])
    def send(self, request, pk=None, workspace_id=None):
        campaign = self.get_object()
        if campaign.status not in (CampaignStatus.DRAFT, CampaignStatus.SCHEDULED):
            return Response(
                {'error': 'Campaign cannot be sent in its current status'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not campaign.sender_connection_id and not (
            isinstance(campaign.sender_pool, list) and campaign.sender_pool
        ):
            return Response(
                {'error': 'Select at least one sender mailbox before sending'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not (campaign.subject or '').strip() or not (campaign.body_html or '').strip():
            return Response(
                {'error': 'Subject and body are required before sending'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        scheduled_at = request.data.get('scheduled_at') or campaign.scheduled_at
        if scheduled_at:
            # Accept ISO string or already-parsed datetime from prior save
            if isinstance(scheduled_at, str):
                from django.utils.dateparse import parse_datetime

                parsed = parse_datetime(scheduled_at)
                if parsed is None:
                    return Response(
                        {'error': 'Invalid scheduled_at'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                scheduled_at = parsed
            if timezone.is_naive(scheduled_at):
                scheduled_at = timezone.make_aware(scheduled_at, timezone.utc)
            if scheduled_at > timezone.now():
                campaign.scheduled_at = scheduled_at
                campaign.status = CampaignStatus.SCHEDULED
                campaign.save(
                    update_fields=['scheduled_at', 'status', 'updated_at']
                )
                # Ensure freeze happens at start time via beat; also schedule a kick.
                start_broadcast_campaign_task.apply_async(
                    args=[str(campaign.id)],
                    eta=scheduled_at,
                )
                return Response({
                    'scheduled': True,
                    'scheduled_at': scheduled_at,
                    'estimate': estimate_send(campaign),
                })

        start_broadcast_campaign(campaign)
        # Kick the first tick immediately when inside the send window.
        from apps.email_campaigns.tasks import process_broadcast_send_tick

        process_broadcast_send_tick.delay()
        return Response({
            'queued': True,
            'status': campaign.status,
            'total_recipients': campaign.total_recipients,
            'estimate': estimate_send(campaign),
        })

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None, workspace_id=None):
        campaign = self.get_object()
        if campaign.status in (CampaignStatus.COMPLETED, CampaignStatus.CANCELLED):
            return Response({'error': 'Campaign already finished'}, status=400)
        campaign.status = CampaignStatus.CANCELLED
        campaign.save(update_fields=['status', 'updated_at'])
        return Response({'cancelled': True})


class EmailSequenceViewSet(WorkspaceAdminWriteMixin, WorkspaceMemberMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    permission_module = 'email_campaign'

    def get_serializer_class(self):
        if self.action in ('create', 'update', 'partial_update'):
            return EmailSequenceWriteSerializer
        return EmailSequenceSerializer

    def get_queryset(self):
        return EmailSequence.objects.filter(
            workspace_id=self.kwargs['workspace_id']
        ).prefetch_related('steps', 'enrollments')

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        workspace = _get_workspace(self.kwargs.get('workspace_id'))
        billing_err = _check_billing(workspace)
        if billing_err:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied(billing_err.data['error'])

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
            EmailSequenceSerializer(serializer.instance).data,
            status=status.HTTP_201_CREATED,
        )

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        data = EmailSequenceSerializer(serializer.instance).data
        rebalanced = int(getattr(serializer.instance, '_schedule_rebalanced', 0) or 0)
        if rebalanced:
            data['schedule_rebalanced'] = True
            data['rebalanced_enrollments'] = rebalanced
        return Response(data)

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['workspace_id'] = self.kwargs.get('workspace_id')
        return ctx

    def destroy(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        if sequence.status == SequenceStatus.ACTIVE:
            return Response(
                {
                    'error': (
                        'Pause or archive this campaign before deleting. '
                        'Active campaigns cannot be deleted.'
                    ),
                },
                status=400,
            )
        sequence.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None, workspace_id=None):
        from apps.email_campaigns.services.sequence_ops import duplicate_sequence

        sequence = self.get_object()
        clone = duplicate_sequence(sequence, user=request.user)
        return Response(
            EmailSequenceSerializer(clone).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['post'])
    def activate(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        if sequence.status == SequenceStatus.ARCHIVED:
            return Response(
                {
                    'error': (
                        'Archived campaigns cannot be activated. '
                        'Duplicate it to create a new draft.'
                    ),
                },
                status=400,
            )
        from apps.email_campaigns.services.sender_pool import (
            sequence_has_senders,
            validate_sender_pool_healthy,
        )

        if not sequence_has_senders(sequence):
            return Response(
                {'error': 'Configure at least one sender mailbox with weight'},
                status=400,
            )
        try:
            validate_sender_pool_healthy(
                sequence.workspace_id,
                sender_pool=sequence.sender_pool,
                sender_connection_id=sequence.sender_connection_id,
            )
        except ValueError as exc:
            return Response({'error': str(exc)}, status=400)
        if not sequence.steps.filter(is_enabled=True).exists():
            return Response({'error': 'Add at least one enabled step'}, status=400)
        sequence.status = SequenceStatus.ACTIVE
        sequence.save(update_fields=['status', 'updated_at'])
        from apps.email_campaigns.services.enrollment import (
            audience_sync_enabled,
            enroll_audience_for_sequence,
            rebalance_sequence_send_schedule,
        )

        if audience_sync_enabled(sequence):
            enroll_audience_for_sequence(sequence, user=request.user)
        rebalance_sequence_send_schedule(sequence)
        return Response(EmailSequenceSerializer(sequence).data)

    @action(detail=True, methods=['post'])
    def pause(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        sequence.status = SequenceStatus.PAUSED
        sequence.save(update_fields=['status', 'updated_at'])
        return Response(EmailSequenceSerializer(sequence).data)

    @action(detail=True, methods=['post'])
    def archive(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        if sequence.status == SequenceStatus.ACTIVE:
            return Response(
                {
                    'error': 'Pause this campaign before archiving.',
                },
                status=400,
            )
        sequence.status = SequenceStatus.ARCHIVED
        sequence.save(update_fields=['status', 'updated_at'])
        return Response(EmailSequenceSerializer(sequence).data)

    @action(detail=True, methods=['get'], url_path='analytics')
    def analytics(self, request, pk=None, workspace_id=None):
        from apps.email_campaigns.services.analytics import build_sequence_analytics

        sequence = self.get_object()
        return Response(build_sequence_analytics(sequence))

    @action(detail=True, methods=['get'], url_path='send-activity')
    def send_activity(self, request, pk=None, workspace_id=None):
        from apps.email_campaigns.services.analytics import (
            list_sequence_recently_sent,
            list_sequence_upcoming_sends,
        )

        sequence = self.get_object()
        kind = (request.query_params.get('kind') or 'upcoming').strip().lower()
        try:
            limit = int(request.query_params.get('limit') or 100)
        except (TypeError, ValueError):
            limit = 100
        try:
            offset = int(request.query_params.get('offset') or 0)
        except (TypeError, ValueError):
            offset = 0
        limit = max(1, min(200, limit))
        offset = max(0, offset)
        if kind in ('recent', 'recently_sent', 'sent'):
            return Response(
                list_sequence_recently_sent(sequence, limit=limit, offset=offset)
            )
        return Response(
            list_sequence_upcoming_sends(sequence, limit=limit, offset=offset)
        )

    @action(detail=True, methods=['get', 'post', 'delete'], url_path='enrollments')
    def enrollments(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        if request.method == 'GET':
            qs = (
                SequenceEnrollment.objects.filter(sequence=sequence)
                .exclude(status=EnrollmentStatus.REMOVED)
                .select_related('lead')
                .order_by('-enrolled_at')
            )
            total = qs.count()
            try:
                limit = int(request.query_params.get('limit') or 100)
            except (TypeError, ValueError):
                limit = 100
            try:
                offset = int(request.query_params.get('offset') or 0)
            except (TypeError, ValueError):
                offset = 0
            limit = max(1, min(200, limit))
            offset = max(0, offset)
            return Response(
                {
                    'total': total,
                    'limit': limit,
                    'offset': offset,
                    'results': SequenceEnrollmentSerializer(
                        qs[offset : offset + limit], many=True
                    ).data,
                }
            )
        if request.method == 'DELETE':
            from apps.email_campaigns.services.enrollment import (
                remove_enrollments_from_sequence,
            )

            enrollment_ids = request.data.get('enrollment_ids') or []
            lead_ids = request.data.get('lead_ids') or []
            remove_all_active = bool(request.data.get('remove_all_active'))
            if not enrollment_ids and not lead_ids and not remove_all_active:
                return Response(
                    {
                        'error': (
                            'Provide enrollment_ids, lead_ids, or '
                            'remove_all_active=true'
                        ),
                    },
                    status=400,
                )
            result = remove_enrollments_from_sequence(
                sequence,
                enrollment_ids=enrollment_ids,
                lead_ids=lead_ids,
                remove_all_active=remove_all_active,
            )
            return Response(result)

        lead_ids = request.data.get('lead_ids', [])
        if not lead_ids:
            return Response({'error': 'lead_ids required'}, status=400)
        result = manual_enroll_leads(sequence, lead_ids)
        return Response(result)

    @action(detail=True, methods=['get'], url_path='preview-audience')
    def preview_audience_action(self, request, pk=None, workspace_id=None):
        from apps.email_campaigns.services.enrollment import sequence_membership_q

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
        # The list toggle refetches before the sequence PATCH commits.
        # Honor the requested flag so that preview is not one click behind.
        require_consent = parse_require_consent(
            request.query_params.get('require_consent'),
            default=bool(sequence.require_consent),
        )
        membership = (request.query_params.get('membership') or 'all').strip()
        if membership not in ('all', 'added', 'not_added'):
            membership = 'all'
        data = preview_audience(
            workspace_id,
            sequence.trigger_conditions or {},
            require_consent=require_consent,
            user=request.user,
            sample_size=sample_size,
            offset=offset,
            membership_q=sequence_membership_q(sequence),
            membership=membership,
        )
        if require_consent:
            # How many the consent switch hides, so the builder can say why
            # an audience looks smaller (or empty) than the event or view.
            from apps.email_campaigns.services.audience import build_audience_queryset

            without_consent = build_audience_queryset(
                workspace_id,
                sequence.trigger_conditions or {},
                require_consent=False,
                user=request.user,
            ).count()
            data['hidden_by_consent'] = max(0, without_consent - data['counts']['all'])
        else:
            data['hidden_by_consent'] = 0
        # Mark who is already in this campaign, so the builder can show one list.
        enrolled = {
            str(e['lead_id']): e
            for e in SequenceEnrollment.objects.filter(
                sequence=sequence,
                lead_id__in=[row['id'] for row in data['sample']],
            )
            .exclude(status=EnrollmentStatus.REMOVED)
            .values('id', 'lead_id', 'status', 'current_step_order')
        }
        # Same email enrolled through another lead counts as in the campaign.
        missing_emails = {
            (row.get('email') or '').strip().lower()
            for row in data['sample']
            if str(row['id']) not in enrolled and (row.get('email') or '').strip()
        }
        enrolled_by_email = {}
        if missing_emails:
            from django.db.models.functions import Lower

            for e in (
                SequenceEnrollment.objects.filter(sequence=sequence)
                .exclude(status=EnrollmentStatus.REMOVED)
                .annotate(_email=Lower('lead__email'))
                .filter(_email__in=missing_emails)
                .values('id', '_email', 'status', 'current_step_order')
            ):
                enrolled_by_email.setdefault(e['_email'], e)
        for row in data['sample']:
            e = enrolled.get(str(row['id'])) or enrolled_by_email.get(
                (row.get('email') or '').strip().lower()
            )
            row['enrollment'] = (
                {
                    'id': str(e['id']),
                    'status': e['status'],
                    'current_step_order': e['current_step_order'],
                }
                if e
                else None
            )
        return Response(data)

    @action(detail=True, methods=['post'], url_path='enroll-audience')
    def enroll_audience_action(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        if sequence.trigger_type != 'audience' and not request.data.get('force'):
            return Response(
                {
                    'error': (
                        'Set audience mode to “From a list or view” before adding '
                        'people, or pass force=true.'
                    ),
                },
                status=400,
            )

        audience_filter = request.data.get('audience_filter')
        if audience_filter is not None and not isinstance(audience_filter, dict):
            return Response({'error': 'audience_filter must be an object'}, status=400)

        conditions = dict(sequence.trigger_conditions or {})
        if isinstance(audience_filter, dict):
            conditions.update(audience_filter)
        if 'audience_sync' in request.data:
            conditions['audience_sync'] = bool(request.data.get('audience_sync'))
        elif 'audience_sync' not in conditions:
            conditions['audience_sync'] = False
        sequence.trigger_conditions = conditions
        sequence.save(update_fields=['trigger_conditions', 'updated_at'])

        result = enroll_audience_for_sequence(
            sequence,
            audience_filter=conditions,
            user=request.user,
        )
        return Response(result)

    @action(detail=True, methods=['post'], url_path='preview-spam-check')
    def preview_spam_check(self, request, pk=None, workspace_id=None):
        """Score draft subject/body for spam risk (does not persist)."""
        from apps.email_campaigns.services.spam_check import score_email_spam_risk

        self.get_object()  # workspace/sequence ACL
        subject = request.data.get('subject') or ''
        body_html = request.data.get('body_html') or ''
        return Response(score_email_spam_risk(subject=subject, body_html=body_html))

    @action(detail=True, methods=['post'], url_path='send-test')
    def send_test(self, request, pk=None, workspace_id=None):
        """
        Send a one-off test of draft sequence email content with sample merge data.
        Uses a mailbox from the sequence sender pool (does not enroll anyone).
        """
        from django.conf import settings

        from apps.email_campaigns.models import EmailSendLog, SendLogSource, SendLogStatus
        from apps.email_campaigns.services.mailbox_send import send_via_mailbox
        from apps.email_campaigns.services.sender_pool import resolve_weighted_sender
        from apps.email_campaigns.services.template_render import (
            _substitute,
            mailbox_sender_email,
            mailbox_sender_name,
        )
        from apps.email_campaigns.services.unsubscribe import (
            append_signature,
            append_test_unsubscribe_footer,
        )

        sequence = self.get_object()
        to_email = (request.data.get('to_email') or getattr(request.user, 'email', '') or '').strip()
        subject = request.data.get('subject') or ''
        body_html = request.data.get('body_html') or ''
        if not to_email:
            return Response(
                {'error': 'to_email is required'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not (subject or '').strip() and not (body_html or '').strip():
            return Response(
                {'error': 'subject or body_html is required'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        connection = resolve_weighted_sender(
            workspace_id=workspace_id,
            sender_pool=sequence.sender_pool,
            sender_connection_id=getattr(sequence, 'sender_connection_id', None),
            allow_over_limit_fallback=True,
        )
        if connection is None:
            return Response(
                {
                    'error': (
                        'Select at least one connected sender mailbox on '
                        'Mailbox config before sending a test.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        workspace = sequence.workspace
        app_domain = getattr(settings, 'APP_DOMAIN', 'https://app.pana.space').rstrip('/')
        viewer_name = (
            getattr(request.user, 'name', None)
            or getattr(request.user, 'get_full_name', lambda: '')()
            or request.user.email
        )
        sample_context = {
            'workspace_name': getattr(workspace, 'name', '') or 'Your Company',
            'company_name': getattr(workspace, 'name', '') or 'Your Company',
            'sender_name': mailbox_sender_name(connection),
            'sender_email': mailbox_sender_email(connection),
            'event_name': 'Sample Event',
            'event_date': 'March 15, 2026',
            'event_time': '10:00 AM',
            'event_location': 'Virtual',
            'event_description': 'This is a sample event description.',
            'attendee_name': viewer_name,
            'attendee_email': to_email,
            'lead_name': 'Alex Johnson',
            'lead_first_name': 'Alex',
            'lead_last_name': 'Johnson',
            'lead_email': to_email,
            'lead_company': 'Tech Corp',
            'lead_phone': '+1 555 0100',
            'lead_source': 'Website',
            'lead_status': 'New',
            'assigned_to': viewer_name,
            'assigned_to_name': viewer_name,
            'assigned_to_email': request.user.email,
            'team_member_name': viewer_name,
            'team_member_email': request.user.email,
            'lead_url': f'{app_domain}/events/{workspace_id}/leads/sample',
        }
        rendered_subject = _substitute(subject, sample_context)
        rendered_body = _substitute(body_html, sample_context)
        rendered_body = append_signature(rendered_body, request.data.get('signature_html') or '')
        rendered_body = append_test_unsubscribe_footer(rendered_body)

        result = send_via_mailbox(
            connection,
            to=to_email,
            subject=rendered_subject or '(no subject)',
            html=rendered_body,
        )
        EmailSendLog.objects.create(
            workspace_id=workspace_id,
            recipient_email=to_email,
            mailbox_connection=connection,
            source=SendLogSource.MAILBOX_TEST,
            provider_message_id=result.provider_message_id or '',
            status=SendLogStatus.SENT if result.success else SendLogStatus.FAILED,
            error_message=result.error or '',
            sent_at=timezone.now() if result.success else None,
        )
        if result.success:
            return Response(
                {
                    'sent': True,
                    'message_id': result.provider_message_id,
                    'from_email': connection.email_address,
                    'to_email': to_email,
                }
            )
        return Response(
            {'error': result.error or 'Failed to send test email'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    @action(detail=True, methods=['get', 'post'], url_path='steps')
    def steps(self, request, pk=None, workspace_id=None):
        sequence = self.get_object()
        if request.method == 'GET':
            steps = sequence.steps.all()
            return Response(SequenceStepSerializer(steps, many=True).data)
        serializer = SequenceStepSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        step_order = request.data.get('step_order') or (
            sequence.steps.count() + 1
        )
        step = SequenceStep.objects.create(
            sequence=sequence,
            step_order=step_order,
            **{k: v for k, v in serializer.validated_data.items() if k != 'step_order'},
        )
        return Response(SequenceStepSerializer(step).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'steps/(?P<step_id>[^/.]+)')
    def step_detail(self, request, pk=None, step_id=None, workspace_id=None):
        sequence = self.get_object()
        step = get_object_or_404(SequenceStep, id=step_id, sequence=sequence)
        if request.method == 'DELETE':
            step.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        serializer = SequenceStepSerializer(step, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class EmailSendLogViewSet(WorkspaceMemberMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [IsAuthenticated]
    serializer_class = EmailSendLogSerializer

    def get_queryset(self):
        qs = EmailSendLog.objects.filter(
            workspace_id=self.kwargs['workspace_id']
        ).select_related('lead', 'campaign', 'sequence_step', 'sequence_enrollment__sequence')
        campaign_id = self.request.query_params.get('campaign_id')
        sequence_id = self.request.query_params.get('sequence_id')
        lead_id = self.request.query_params.get('lead_id')
        source = self.request.query_params.get('source')
        opened = self.request.query_params.get('opened')
        clicked = self.request.query_params.get('clicked')
        if campaign_id:
            qs = qs.filter(campaign_id=campaign_id)
        if sequence_id:
            qs = qs.filter(sequence_enrollment__sequence_id=sequence_id)
        if lead_id:
            qs = qs.filter(lead_id=lead_id)
        if source:
            qs = qs.filter(source=source)
        if opened == 'true':
            qs = qs.filter(opened_at__isnull=False)
        elif opened == 'false':
            qs = qs.filter(opened_at__isnull=True)
        if clicked == 'true':
            qs = qs.filter(clicked_at__isnull=False)
        elif clicked == 'false':
            qs = qs.filter(clicked_at__isnull=True)
        return qs.order_by('-created_at')


class EmailUnsubscribeViewSet(WorkspaceAdminWriteMixin, WorkspaceMemberMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    permission_module = 'email_campaign'
    serializer_class = EmailUnsubscribeSerializer
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def get_queryset(self):
        return EmailUnsubscribe.objects.filter(
            workspace_id=self.kwargs['workspace_id']
        ).order_by('-unsubscribed_at')

    def perform_create(self, serializer):
        email = EmailUnsubscribe.normalize_email(serializer.validated_data['email'])
        obj, _ = EmailUnsubscribe.objects.get_or_create(
            workspace_id=self.kwargs['workspace_id'],
            email=email,
            defaults={'source': UnsubscribeSource.MANUAL},
        )
        from apps.email_campaigns.services.unsubscribe import (
            stop_enrollments_for_unsubscribe,
        )

        stop_enrollments_for_unsubscribe(self.kwargs['workspace_id'], email)
        serializer.instance = obj

    @action(detail=False, methods=['get'], url_path='export')
    def export(self, request, workspace_id=None):
        import csv

        from django.http import HttpResponse

        response = HttpResponse(content_type='text/csv')
        response['Content-Disposition'] = (
            'attachment; filename="unsubscribed-emails.csv"'
        )
        # Wrapped so a value beginning with = + - @ is written as text.
        # Those come from public form submissions and would otherwise run
        # as a formula when somebody opens the file (CSV injection).
        writer = SafeCsvWriter(csv.writer(response))
        writer.writerow(['email', 'source', 'unsubscribed_at'])
        for row in self.get_queryset():
            writer.writerow(
                [
                    row.email,
                    row.source,
                    row.unsubscribed_at.isoformat() if row.unsubscribed_at else '',
                ]
            )
        return response


def _wants_json_unsubscribe(request) -> bool:
    accept = (request.META.get('HTTP_ACCEPT') or '').lower()
    html_at = accept.find('text/html')
    json_at = accept.find('application/json')
    if json_at != -1 and (html_at == -1 or json_at < html_at):
        return True
    return False


@csrf_exempt
@require_http_methods(['GET', 'POST'])
def unsubscribe_view(request, workspace_id, token):
    from apps.email_campaigns.services.unsubscribe import (
        record_unsubscribe,
        render_unsubscribe_html,
        verify_unsubscribe_token,
    )

    email = (
        request.GET.get('email')
        or request.POST.get('email')
        or ''
    ).strip()
    if not email or not verify_unsubscribe_token(workspace_id, email, token):
        error = 'Invalid or expired unsubscribe link.'
        if _wants_json_unsubscribe(request):
            return JsonResponse(
                {'unsubscribed': False, 'error': error},
                status=400,
            )
        return HttpResponse(
            render_unsubscribe_html(success=False, message=error),
            status=400,
            content_type='text/html',
        )
    record_unsubscribe(workspace_id, email, source=UnsubscribeSource.LINK)
    message = 'You have been unsubscribed from marketing emails.'
    if _wants_json_unsubscribe(request):
        return JsonResponse({'unsubscribed': True, 'message': message})
    return HttpResponse(
        render_unsubscribe_html(success=True, message=message),
        content_type='text/html',
    )


@api_view(['GET'])
@permission_classes([AllowAny])
def tracking_open_view(request, tracking_token):
    from apps.email_campaigns.services.unsubscribe import mark_opened

    mark_opened(tracking_token)
    from django.http import HttpResponse

    pixel = b'\x47\x49\x46\x38\x39\x61\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;'
    return HttpResponse(pixel, content_type='image/gif')


@api_view(['GET'])
@permission_classes([AllowAny])
def tracking_click_view(request, tracking_token):
    from django.http import HttpResponse, HttpResponseRedirect

    from apps.email_campaigns.services.unsubscribe import (
        mark_clicked,
        sanitize_click_redirect,
    )

    target = sanitize_click_redirect(request.query_params.get('url', ''))
    if not target:
        return HttpResponse(status=400)
    mark_clicked(tracking_token)
    return HttpResponseRedirect(target)
