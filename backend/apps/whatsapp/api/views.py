import json
import re
import logging
from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from rest_framework.views import APIView
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from django.utils import timezone
from django.utils.text import slugify
from apps.whatsapp.models import WhatsAppMessageLog
from common.csv_safety import SafeCsvWriter
from apps.whatsapp.services.webhook import verify_signature
from rest_framework.parsers import MultiPartParser, FormParser

from apps.whatsapp.models.campaign import (
    EnrollmentStatus,
    WhatsAppCampaign,
    WhatsAppCampaignStep,
    WhatsAppCampaignEnrollment,
)
from apps.whatsapp.api.serializers import WhatsAppCampaignSerializer, WhatsAppCampaignStepSerializer
from apps.whatsapp.tasks import enroll_existing_leads_in_campaign


def shift_steps_down(campaign):
    """Free up step_order 1 by pushing every existing step one place later."""
    for step in campaign.steps.order_by('-step_order'):
        step.step_order += 1
        step.save(update_fields=['step_order'])


def gate_step_after_invitation(campaign):
    """The step directly after the invitation must wait for the RSVP.

    _validate_step_rules rejects the sequence otherwise, and without it the
    confirmation would send before the person had answered.
    """
    follower = campaign.steps.order_by('step_order').filter(step_order__gt=1).first()
    if follower is not None and follower.wait_for_condition != 'rsvp_accepted':
        follower.wait_for_condition = 'rsvp_accepted'
        follower.save(update_fields=['wait_for_condition'])


def renumber_steps(campaign):
    """Close the gap a removed step leaves so orders stay 1..n.

    Walks in ascending order and only ever lowers a step_order, so the
    (campaign, step_order) unique constraint is never transiently violated.
    """
    for index, step in enumerate(campaign.steps.order_by('step_order'), start=1):
        if step.step_order != index:
            step.step_order = index
            step.save(update_fields=['step_order'])


def insert_invitation_first(campaign):
    """Put an Event Invitation at step 1, if the campaign has not got one."""
    from apps.whatsapp.models.campaign import TemplateType

    if campaign.steps.filter(template_type=TemplateType.EVENT_INVITATION).exists():
        return

    with transaction.atomic():
        shift_steps_down(campaign)
        WhatsAppCampaignStep.objects.create(
            campaign=campaign,
            step_order=1,
            template_type=TemplateType.EVENT_INVITATION,
            delay_days=0,
            delay_hours=0,
            delay_minutes=0,
            delay_anchor=WhatsAppCampaignStep.anchor_for(TemplateType.EVENT_INVITATION),
        )
        gate_step_after_invitation(campaign)


def remove_invitation_first(campaign):
    """Drop the Event Invitation from a campaign moved off the RSVP trigger.

    Mirror of insert_invitation_first, which had no counterpart: switching
    rsvp_accepted → form_submitted left the invitation in place, so the campaign
    kept four steps instead of three and sat in a sequence _validate_step_rules
    itself rejects (event_invitation is not allowed under form_submitted).
    """
    from apps.whatsapp.models.campaign import TemplateType

    if not campaign.steps.filter(template_type=TemplateType.EVENT_INVITATION).exists():
        return

    with transaction.atomic():
        campaign.steps.filter(template_type=TemplateType.EVENT_INVITATION).delete()
        # The RSVP gate only means anything behind an invitation.
        campaign.steps.filter(
            wait_for_condition=WhatsAppCampaignStep.WaitCondition.RSVP_ACCEPTED,
        ).update(wait_for_condition=None)
        renumber_steps(campaign)
from apps.whatsapp.services.campaign_enrollment import (
    audience_is_whole_contact_list,
    enroll_audience_for_campaign,
    manual_enroll_leads,
)
from apps.email_campaigns.services.audience import preview_audience
from apps.workspaces.models.membership import WorkspaceMembership

logger = logging.getLogger(__name__)

class IsWorkspaceMember(permissions.BasePermission):
    def has_permission(self, request, view):
        workspace_id = view.kwargs.get('workspace_id')
        if not workspace_id:
            return True
        return WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True
        ).exists()

class WorkspaceWhatsAppCampaignViewSet(viewsets.ModelViewSet):
    serializer_class = WhatsAppCampaignSerializer
    permission_classes = [permissions.IsAuthenticated, IsWorkspaceMember]

    def get_queryset(self):
        return WhatsAppCampaign.objects.filter(workspace_id=self.kwargs['workspace_id'])

    def perform_create(self, serializer):
        campaign = serializer.save(workspace_id=self.kwargs['workspace_id'])
        # A campaign is about one event, so its send window should be read in
        # that event's timezone. The model default is UTC, which silently turned
        # a "9am-5pm" window into 2:30pm-10:30pm for an IST event.
        if not serializer.validated_data.get('timezone') and campaign.event_id:
            event_tz = getattr(campaign.event, 'timezone', None)
            if event_tz and event_tz != campaign.timezone:
                campaign.timezone = event_tz
                campaign.save(update_fields=['timezone'])
        self._auto_fill_steps(campaign)
        self._handle_activation(campaign, was_active=False)

    def perform_update(self, serializer):
        # Capture the pre-save status: backfill must run on the draft/paused →
        # active transition only. It used to fire on *every* save of an active
        # campaign, so renaming one re-dispatched a full bulk enrollment.
        was_active = serializer.instance.status == 'active'
        campaign = serializer.save()
        self._auto_fill_steps(campaign)
        self._handle_activation(campaign, was_active=was_active)

    def _auto_fill_steps(self, campaign):
        if campaign.steps.exists():
            # An already-built campaign keeps the steps it has, so a changed
            # trigger has to be reconciled in both directions: without the
            # first branch an rsvp_accepted campaign confirms a registration
            # nobody was asked for, and without the second a campaign switched
            # back to form_submitted keeps an invitation that _validate_step_rules
            # rejects — four steps where the trigger calls for three.
            if campaign.trigger_type == 'rsvp_accepted':
                insert_invitation_first(campaign)
            else:
                remove_invitation_first(campaign)
            return

        from apps.whatsapp.models.campaign import WhatsAppCampaignStep, TemplateType
        
        if campaign.trigger_type == 'form_submitted':
            WhatsAppCampaignStep.objects.create(
                campaign=campaign, step_order=1, template_type=TemplateType.REGISTRATION_CONFIRMATION,
                delay_days=0, delay_hours=0, delay_minutes=0,
                delay_anchor=WhatsAppCampaignStep.anchor_for(TemplateType.REGISTRATION_CONFIRMATION),
            )
            WhatsAppCampaignStep.objects.create(
                campaign=campaign, step_order=2, template_type=TemplateType.PRE_EVENT_REMINDER,
                delay_days=1, delay_hours=0, delay_minutes=0,
                delay_anchor=WhatsAppCampaignStep.anchor_for(TemplateType.PRE_EVENT_REMINDER),
            )
            WhatsAppCampaignStep.objects.create(
                campaign=campaign, step_order=3, template_type=TemplateType.POST_EVENT_THANK_YOU,
                delay_days=0, delay_hours=2, delay_minutes=0,
                delay_anchor=WhatsAppCampaignStep.anchor_for(TemplateType.POST_EVENT_THANK_YOU),
            )
        elif campaign.trigger_type == 'rsvp_accepted':
            WhatsAppCampaignStep.objects.create(
                campaign=campaign, step_order=1, template_type=TemplateType.EVENT_INVITATION,
                delay_days=0, delay_hours=0, delay_minutes=0,
                delay_anchor=WhatsAppCampaignStep.anchor_for(TemplateType.EVENT_INVITATION),
            )
            WhatsAppCampaignStep.objects.create(
                campaign=campaign, step_order=2, template_type=TemplateType.REGISTRATION_CONFIRMATION,
                wait_for_condition='rsvp_accepted',
                delay_days=0, delay_hours=0, delay_minutes=0,
                delay_anchor=WhatsAppCampaignStep.anchor_for(TemplateType.REGISTRATION_CONFIRMATION),
            )
            WhatsAppCampaignStep.objects.create(
                campaign=campaign, step_order=3, template_type=TemplateType.PRE_EVENT_REMINDER,
                delay_days=1, delay_hours=0, delay_minutes=0,
                delay_anchor=WhatsAppCampaignStep.anchor_for(TemplateType.PRE_EVENT_REMINDER),
            )
            WhatsAppCampaignStep.objects.create(
                campaign=campaign, step_order=4, template_type=TemplateType.POST_EVENT_THANK_YOU,
                delay_days=0, delay_hours=2, delay_minutes=0,
                delay_anchor=WhatsAppCampaignStep.anchor_for(TemplateType.POST_EVENT_THANK_YOU),
            )

    # Backfilling an rsvp_accepted campaign would blast an invitation at everyone
    # already on the event — that campaign type is manual-enrollment only.
    BACKFILLABLE_TRIGGERS = {'form_submitted', 'event_scheduled'}

    def _handle_activation(self, campaign, was_active=False):
        if campaign.status != 'active' or was_active:
            return
        if campaign.trigger_type not in self.BACKFILLABLE_TRIGGERS:
            return
        # Backfill on every activation, no opt-in. It used to be behind a
        # checkbox because the audience was every lead on the event, so
        # activating could blast people who never registered. The audience is
        # now the people who submitted this event's registration form — exactly
        # who the trigger is for — and with the checkbox gone this is the only
        # thing that reaches anyone who registered before you hit Activate.
        logger.info(f"Triggering backfill for activated campaign {campaign.id}")
        enroll_existing_leads_in_campaign.delay(campaign.id)

    def _audience_scope(self, request):
        """`?scope=all` widens an RSVP audience to the whole Contacts list."""
        return request.query_params.get('scope')

    def _audience_summary(self, campaign, scope=None):
        """Counts the Audience tab needs to show the in-audience vs in-campaign
        gap, so 'this person is listed' is never mistaken for 'this person is
        enrolled'."""
        from apps.whatsapp.services.campaign_enrollment import get_campaign_preview_leads

        leads = get_campaign_preview_leads(campaign, scope=scope)
        total = leads.count()
        enrolled = leads.filter(is_enrolled=True).count()
        ready_not_enrolled = leads.filter(
            preview_status='Ready', is_enrolled=False,
        ).count()
        return {
            'total': total,
            'enrolled': enrolled,
            'addable': ready_not_enrolled,
            'skipped': total - enrolled - ready_not_enrolled,
            'campaign_status': campaign.status,
            'trigger_type': campaign.trigger_type,
            # The UI shows a scope switch and a select-to-add table only when the
            # audience is chosen rather than derived, so it has to be told which.
            'audience_is_picked': audience_is_whole_contact_list(campaign),
        }

    @action(detail=True, methods=['get'], url_path='audience-summary')
    def audience_summary(self, request, *args, **kwargs):
        return Response(
            self._audience_summary(
                self.get_object(), scope=self._audience_scope(request),
            )
        )

    @action(detail=True, methods=['get'])
    def enrollments(self, request, *args, **kwargs):
        """Who is actually in the campaign, and where each of them has got to.

        apiClient.getWhatsAppCampaignEnrollments has always called this path;
        it did not exist, so the shared entry panel 404'd for WhatsApp.
        """
        campaign = self.get_object()
        step_names = {s.step_order: s.template_type for s in campaign.steps.all()}

        qs = (
            WhatsAppCampaignEnrollment.objects
            .filter(campaign=campaign)
            .select_related('lead')
            .order_by('-enrolled_at')
        )

        def row(enrollment):
            lead = enrollment.lead
            return {
                'id': str(enrollment.id),
                'lead_id': str(lead.id),
                'first_name': lead.first_name,
                'last_name': lead.last_name,
                'phone': lead.whatsapp_number,
                'email': lead.email,
                'status': enrollment.status,
                'current_step_order': enrollment.current_step_order,
                'current_step_template': step_names.get(enrollment.current_step_order),
                'enrolled_at': enrollment.enrolled_at.isoformat() if enrollment.enrolled_at else None,
                'next_send_at': enrollment.next_send_at.isoformat() if enrollment.next_send_at else None,
                'last_sent_at': enrollment.last_sent_at.isoformat() if enrollment.last_sent_at else None,
            }

        page = self.paginate_queryset(qs)
        if page is not None:
            return self.get_paginated_response([row(e) for e in page])
        return Response([row(e) for e in qs])

    @action(detail=True, methods=['get'], url_path='outcome-audience')
    def outcome_audience(self, request, *args, **kwargs):
        """The people behind one outcome tile.

        A count is something to read; a list is something to act on. "17
        registered" is interesting, "these 17 people" is what somebody picks up
        the phone about — and "these 4 opted out" is what stops them being
        called at all.
        """
        from apps.whatsapp.services.campaign_outcomes import (
            OUTCOME_KEYS,
            enrollments_for_outcome,
        )

        campaign = self.get_object()
        outcome = (request.query_params.get('outcome') or '').strip()
        if outcome not in OUTCOME_KEYS:
            return Response(
                {
                    'error': 'Unknown outcome.',
                    'allowed': list(OUTCOME_KEYS),
                },
                status=400,
            )

        enrollments = WhatsAppCampaignEnrollment.objects.filter(campaign=campaign)
        qs = enrollments_for_outcome(campaign, enrollments, outcome)
        qs = qs.select_related('lead').order_by('-enrolled_at')

        def row(enrollment):
            lead = enrollment.lead
            return {
                'lead_id': str(lead.id),
                'name': (
                    lead.display_name
                    or f'{lead.first_name} {lead.last_name}'.strip()
                    or lead.whatsapp_number
                ),
                # Not masked. Masking is for the log stream, which ships to a
                # third party; this is the workspace reading its own contacts,
                # and a number they cannot see is a number they cannot call.
                'phone': lead.whatsapp_number,
                'email': lead.email or '',
                'company': lead.company or '',
                'enrolled_at': (
                    enrollment.enrolled_at.isoformat()
                    if enrollment.enrolled_at else None
                ),
            }

        page = self.paginate_queryset(qs)
        if page is not None:
            return self.get_paginated_response([row(e) for e in page])
        return Response({'outcome': outcome, 'results': [row(e) for e in qs]})

    @action(detail=True, methods=['post'], url_path='set-opt-out')
    def set_opt_out(self, request, *args, **kwargs):
        """Record that someone does or does not want WhatsApp from this workspace.

        This is a consent flag on the person, not on the campaign — it stops
        every campaign, present and future. It had no API or interface at all,
        so honouring "stop messaging me" meant editing the database by hand.
        """
        from apps.leads.models.lead import Lead

        campaign = self.get_object()
        lead_ids = request.data.get('lead_ids', [])
        opted_out = request.data.get('opted_out')

        if not isinstance(lead_ids, list) or not lead_ids:
            return Response({'error': 'lead_ids must be a non-empty list'}, status=400)
        if not isinstance(opted_out, bool):
            return Response({'error': 'opted_out must be true or false'}, status=400)

        updated = Lead.objects.filter(
            id__in=lead_ids, workspace_id=campaign.workspace_id,
        ).update(whatsapp_opt_out=opted_out)

        # Opting out should also stop anything already queued for them —
        # everywhere in this workspace, since the flag is on the person rather
        # than the campaign.
        #
        # Scoped to the workspace, not just the lead ids. `lead_ids` is raw
        # request input: the Lead update above filters it by workspace, but this
        # one did not, so a request mixing one of the caller's own lead ids with
        # ids belonging to another workspace passed the `updated` check and then
        # unsubscribed that workspace's people from their campaigns.
        if opted_out and updated:
            WhatsAppCampaignEnrollment.objects.filter(
                lead_id__in=lead_ids,
                lead__workspace_id=campaign.workspace_id,
                status__in=['active', 'waiting_for_condition'],
            ).update(status='unsubscribed', next_send_at=None)

        return Response({
            'updated_count': updated,
            # Same scope the caller is looking at, so the counts it gets back
            # match the list on screen.
            'summary': self._audience_summary(
                campaign, scope=self._audience_scope(request),
            ),
        })

    @action(detail=True, methods=['post'], url_path='remove-leads')
    def remove_leads(self, request, *args, **kwargs):
        """Stop messaging people who were added by mistake.

        Marks them removed and clears next_send_at rather than deleting, so the
        send history stays intact and the scheduler skips them.
        """
        campaign = self.get_object()
        lead_ids = request.data.get('lead_ids', [])
        if not isinstance(lead_ids, list) or not lead_ids:
            return Response({'error': 'lead_ids must be a non-empty list'}, status=400)

        removed = WhatsAppCampaignEnrollment.objects.filter(
            campaign=campaign, lead_id__in=lead_ids,
        ).exclude(status='removed').update(status='removed', next_send_at=None)

        return Response({
            'removed_count': removed,
            'summary': self._audience_summary(
                campaign, scope=self._audience_scope(request),
            ),
        })

    @action(detail=True, methods=['post'], url_path='enroll-eligible')
    def enroll_eligible(self, request, *args, **kwargs):
        """Bulk-add everyone currently in the audience who isn't enrolled yet.

        Deliberately scoped to the campaign's own event (the same list the
        Audience tab shows) rather than the workspace-wide audience filter used
        by enroll-audience.
        """
        campaign = self.get_object()
        from apps.whatsapp.services.campaign_enrollment import (
            get_campaign_preview_leads,
            manual_enroll_leads,
        )

        scope = self._audience_scope(request)
        lead_ids = list(
            get_campaign_preview_leads(campaign, scope=scope)
            .filter(preview_status='Ready', is_enrolled=False)
            .values_list('id', flat=True)
        )
        if not lead_ids:
            return Response({
                'enrolled_count': 0, 'skipped_count': 0,
                'summary': self._audience_summary(campaign, scope=scope),
            })

        result = manual_enroll_leads(
            campaign.workspace_id, campaign, lead_ids, user=request.user,
        )
        result['summary'] = self._audience_summary(campaign, scope=scope)
        return Response(result)

    def _serialize_preview_leads(self, campaign, leads):
        """'Enrolled: yes/no' alone never explained why someone got no message.
        Carry each person's position in the sequence and their last send error so
        the Audience tab can show it."""
        from apps.whatsapp.models.message_log import WhatsAppMessageLog
        from apps.whatsapp.utils import format_phone_for_whatsapp

        leads = list(leads)
        enrollments = {
            e.lead_id: e
            for e in WhatsAppCampaignEnrollment.objects.filter(
                campaign=campaign, lead__in=leads,
            )
        }
        step_names = {
            s.step_order: s.template_type
            for s in campaign.steps.all()
        }

        phones = {}
        for lead in leads:
            normalized = format_phone_for_whatsapp(lead.whatsapp_number)
            if normalized:
                phones[normalized] = lead.id
        failures = {}
        if phones:
            for log in WhatsAppMessageLog.objects.filter(
                event_id=campaign.event_id,
                recipient_phone__in=phones.keys(),
                status='failed',
            ).order_by('created_at'):
                failures[phones[log.recipient_phone]] = log.error_message

        data = []
        for lead in leads:
            enrollment = enrollments.get(lead.id)
            data.append({
                'id': str(lead.id),
                'first_name': lead.first_name,
                'last_name': lead.last_name,
                'company_name': lead.company,
                'phone': lead.whatsapp_number,
                'source': lead.source,
                'created_at': lead.created_at.isoformat() if lead.created_at else None,
                'is_enrolled': lead.is_enrolled,
                'preview_status': lead.preview_status,
                'enrollment_status': enrollment.status if enrollment else None,
                'current_step_order': enrollment.current_step_order if enrollment else None,
                'current_step_template': (
                    step_names.get(enrollment.current_step_order) if enrollment else None
                ),
                'next_send_at': (
                    enrollment.next_send_at.isoformat()
                    if enrollment and enrollment.next_send_at else None
                ),
                'last_error': failures.get(lead.id),
            })
        return data

    @action(detail=True, methods=['get'], url_path='export-audience')
    def export_audience(self, request, *args, **kwargs):
        """Everyone in this campaign's audience, as a CSV.

        Built from the same rows the Audience tab renders, so what downloads is
        what was on screen — including the people who are listed but cannot be
        messaged, which is usually the reason someone reaches for the export.
        """
        import csv

        from apps.whatsapp.services.campaign_enrollment import get_campaign_preview_leads

        rows = self._serialize_preview_leads(
            campaign := self.get_object(),
            get_campaign_preview_leads(
                campaign, scope=self._audience_scope(request),
            ).order_by('-created_at'),
        )

        filename = f'{slugify(campaign.name) or "campaign"}-audience.csv'
        response = HttpResponse(content_type='text/csv')
        response['Content-Disposition'] = f'attachment; filename="{filename}"'

        # Wrapped so a value beginning with = + - @ is written as text.
        # Those come from public form submissions and would otherwise run
        # as a formula when somebody opens the file (CSV injection).
        writer = SafeCsvWriter(csv.writer(response))
        writer.writerow([
            'First name', 'Last name', 'Phone', 'Company', 'Source',
            'Registered at', 'In campaign', 'Eligibility', 'Progress',
            'Next send at', 'Last error',
        ])
        for row in rows:
            progress = row['enrollment_status'] or ''
            step = row['current_step_template'] or row['current_step_order']
            if progress and step:
                progress = f'{progress} (step {step})'
            writer.writerow([
                row['first_name'] or '',
                row['last_name'] or '',
                row['phone'] or '',
                row['company_name'] or '',
                row['source'] or '',
                row['created_at'] or '',
                'Yes' if row['is_enrolled'] else 'No',
                row['preview_status'] or '',
                progress,
                row['next_send_at'] or '',
                row['last_error'] or '',
            ])
        return response

    @action(detail=True, methods=['get'], url_path='preview-audience')
    def preview_audience(self, request, *args, **kwargs):
        campaign = self.get_object()
        from apps.whatsapp.services.campaign_enrollment import get_campaign_preview_leads

        leads = get_campaign_preview_leads(
            campaign, scope=self._audience_scope(request),
        ).order_by('-created_at')

        page = self.paginate_queryset(leads)
        if page is not None:
            return self.get_paginated_response(
                self._serialize_preview_leads(campaign, page)
            )
        return Response(self._serialize_preview_leads(campaign, leads))

    @action(detail=True, methods=['get'], url_path='search-leads')
    def search_leads(self, request, *args, **kwargs):
        campaign = self.get_object()
        q = request.query_params.get('q', '').strip()
        from django.db.models import Q
        from apps.leads.models.lead import Lead
        
        if not campaign.event_id:
            return Response([])
            
        leads = Lead.objects.filter(
            event_id=campaign.event_id,
            whatsapp_opt_out=False
        ).filter(Q(phone__gt='') | Q(whatsapp_phone__gt=''))
        
        if q:
            leads = leads.filter(
                Q(first_name__icontains=q) |
                Q(last_name__icontains=q) |
                Q(phone__icontains=q) |
                Q(email__icontains=q)
            )
            
        leads = leads[:20]
        
        data = [{
            'id': str(lead.id),
            'first_name': lead.first_name,
            'last_name': lead.last_name,
            'phone': lead.whatsapp_number,
            'email': lead.email
        } for lead in leads]
        return Response(data)

    @action(detail=True, methods=['post'], url_path='add-numbers')
    def add_numbers(self, request, *args, **kwargs):
        """Invite people who are not contacts yet, by phone number.

        Both audience pickers work off Contacts, so neither could reach someone
        who has never been captured — which is most of an invite list.
        """
        from apps.whatsapp.services.campaign_enrollment import enroll_phone_numbers
        from apps.whatsapp.services.consent import (
            CONSENT_REQUIRED_ERROR,
            consent_confirmed,
            record_bulk_consent,
        )

        campaign = self.get_object()

        # Same reasoning as the CSV import: nobody asked these people, so the
        # uploader's assertion is the only consent there is, and it belongs on
        # the record rather than assumed.
        if not consent_confirmed(request.data):
            return Response(
                {'error': CONSENT_REQUIRED_ERROR, 'code': 'consent_required'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        numbers = request.data.get('numbers')
        if isinstance(numbers, str):
            # Pasted straight out of a spreadsheet or a chat.
            numbers = re.split(r'[\s,;]+', numbers)
        if not isinstance(numbers, list):
            return Response(
                {'error': 'numbers must be a list or a separated string'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        result = enroll_phone_numbers(campaign, numbers, user=request.user)
        record_bulk_consent(
            result.get('enrolled') or [], user=request.user, source='add_numbers',
        )
        result['summary'] = self._audience_summary(
            campaign, scope=self._audience_scope(request),
        )
        return Response(result)


    @action(detail=True, methods=['post'], url_path='csv-preview', parser_classes=[MultiPartParser, FormParser])
    def csv_preview(self, request, *args, **kwargs):
        from apps.leads.services.csv_import import build_preview_payload, parse_csv_upload
        campaign = self.get_object()
        file = request.FILES.get("file")
        if not file:
            return Response({"error": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST)
        if not file.name.lower().endswith(".csv"):
            return Response({"error": "File is not a CSV"}, status=status.HTTP_400_BAD_REQUEST)
            
        try:
            rows, headers = parse_csv_upload(file)
            if not headers:
                return Response({"error": "CSV has no column headers"}, status=status.HTTP_400_BAD_REQUEST)
            payload = build_preview_payload(rows, headers, workspace_id=campaign.workspace_id)
            return Response(payload)
        except Exception as e:
            return Response({"error": f"Failed to process CSV file: {str(e)}"}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='csv-import', parser_classes=[MultiPartParser, FormParser])
    def csv_import(self, request, *args, **kwargs):
        from apps.leads.services.csv_import import run_bulk_lead_import, resolve_mapping, parse_csv_upload
        from apps.whatsapp.services.campaign_enrollment import manual_enroll_leads
        from apps.whatsapp.services.consent import (
            CONSENT_REQUIRED_ERROR,
            consent_confirmed,
            record_bulk_consent,
        )
        campaign = self.get_object()

        # A form asks the person themselves — the "This is my WhatsApp number"
        # tickbox is their own opt-in. An uploaded list asks nobody, so the
        # only consent that can exist is the uploader's assertion that they
        # have it. Requiring it here puts that assertion on the record instead
        # of assuming it, which is the difference between having an answer for
        # a regulator and not.
        if not consent_confirmed(request.data):
            return Response(
                {"error": CONSENT_REQUIRED_ERROR, "code": "consent_required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        file = request.FILES.get("file")
        if not file:
            return Response({"error": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST)
        if not file.name.lower().endswith(".csv"):
            return Response({"error": "File is not a CSV"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            rows, headers = parse_csv_upload(file)
            if not headers:
                return Response({"error": "CSV has no column headers"}, status=status.HTTP_400_BAD_REQUEST)
            
            mapping_param = request.data.get("mapping")
            mapping, used_llm, error_msg = resolve_mapping(
                headers, mapping_param, workspace_id=campaign.workspace_id
            )
            
            if error_msg:
                return Response({"error": error_msg}, status=status.HTTP_400_BAD_REQUEST)
            if "phone" not in mapping.values():
                return Response({"error": "A phone column must be mapped for WhatsApp campaigns"}, status=status.HTTP_400_BAD_REQUEST)
                
            result = run_bulk_lead_import(
                rows,
                mapping,
                event=campaign.event,
                user=request.user,
                workspace_id=campaign.workspace_id
            )
            
            lead_ids = result.get("lead_ids", [])
            record_bulk_consent(lead_ids, user=request.user, source='csv_import')
            enrollment_result = manual_enroll_leads(
                workspace_id=campaign.workspace_id,
                campaign=campaign,
                lead_ids=lead_ids,
                user=request.user
            )

            result["enrollment"] = enrollment_result
            return Response(result)
        except Exception as e:
            return Response({"error": f"Failed to import CSV: {str(e)}"}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['get'])
    def analytics(self, request, *args, **kwargs):
        campaign = self.get_object()
        enrollments = WhatsAppCampaignEnrollment.objects.filter(campaign=campaign)
        
        total = enrollments.count()
        completed = enrollments.filter(status='completed').count()
        # Split out the ones that reached the end without reaching the person.
        # Steps are dispatched and the enrolment advances immediately, so a send
        # that failed afterwards still walked the sequence to 'completed' — the
        # number an organiser reads to decide the campaign worked.
        completed_with_failures = enrollments.filter(
            status='completed', failed_send_count__gt=0,
        ).count()
        completed_clean = completed - completed_with_failures
        active = enrollments.filter(status='active').count()
        failed_enrollments = enrollments.filter(status='failed').count()
        paused = enrollments.filter(status='paused').count()
        waiting = enrollments.filter(status='waiting_for_condition').count()
        expired = enrollments.filter(status='expired').count()
        
        from apps.whatsapp.models.message_log import WhatsAppMessageLog
        
        overall = {
            'sent': 0,
            'delivered': 0,
            'read': 0,
            'failed': 0,
        }
        
        steps_analytics = []
        for step in campaign.steps.all():
            # Scoped to this campaign. Filtering by event meant every campaign on
            # the event reported the same numbers, inflated by any send made
            # outside a campaign entirely.
            logs = WhatsAppMessageLog.objects.filter(
                campaign=campaign,
                template_name=step.template_type,
            )
            
            # "sent" metric conceptually includes ones that progressed to delivered/read
            sent_count = logs.filter(status__in=['sent', 'delivered', 'read']).count()
            delivered_count = logs.filter(status__in=['delivered', 'read']).count()
            read_count = logs.filter(status='read').count()
            failed_count = logs.filter(status='failed').count()

            # Surface why. A bare "failed: 3" sent people digging in the DB —
            # the actual reason (bad media URL, template rejection, rate limit)
            # is the only part that tells them what to fix.
            last_failure = (
                logs.filter(status='failed')
                .exclude(error_message__isnull=True)
                .exclude(error_message='')
                .order_by('-created_at')
                .values_list('error_message', flat=True)
                .first()
            )

            steps_analytics.append({
                'id': step.id,
                'step_order': step.step_order,
                'template_type': step.template_type,
                'last_error': last_failure,
                'metrics': {
                    'sent': sent_count,
                    'delivered': delivered_count,
                    'read': read_count,
                    'failed': failed_count,
                }
            })
            
            overall['sent'] += sent_count
            overall['delivered'] += delivered_count
            overall['read'] += read_count
            overall['failed'] += failed_count
        
        from apps.whatsapp.services.campaign_outcomes import build_campaign_outcomes

        return Response({
            # Everything above this counts what the campaign *did*. This counts
            # what it achieved — the question an organiser is actually asking.
            'outcomes': build_campaign_outcomes(campaign, enrollments),
            'pipeline': {
                'total_enrolled': total,
                'completed': completed,
                # `completed` is kept whole so existing clients do not shift
                # under them; these two split it into what actually happened.
                'completed_delivered': completed_clean,
                'completed_with_failures': completed_with_failures,
                'active': active,
                'failed': failed_enrollments,
                'paused': paused,
                'waiting': waiting,
                'expired': expired,
            },
            'overall_metrics': overall,
            'steps_metrics': steps_analytics,
        })

    @action(detail=True, methods=['post'], url_path='enroll-audience')
    def enroll_audience(self, request, *args, **kwargs):
        campaign = self.get_object()
        audience_filter = request.data.get('audience_filter', {})
        limit = request.data.get('limit')
        if limit is not None:
            try:
                limit = int(limit)
            except ValueError:
                return Response({'error': 'limit must be an integer'}, status=400)
                
        result = enroll_audience_for_campaign(
            campaign,
            audience_filter,
            limit=limit,
            user=request.user
        )
        return Response(result)

    @action(detail=True, methods=['post'], url_path='manual-enroll')
    def manual_enroll(self, request, *args, **kwargs):
        campaign = self.get_object()
        lead_ids = request.data.get('lead_ids', [])
        if not isinstance(lead_ids, list):
            return Response({'error': 'lead_ids must be a list'}, status=400)
            
        result = manual_enroll_leads(
            self.kwargs['workspace_id'],
            campaign,
            lead_ids,
            user=request.user
        )
        return Response(result)

    # Its own path: sharing 'preview-audience' with the GET action above meant
    # the router matched that one first and answered every POST with 405, so the
    # builder's match count sat on "Counting…" forever.
    @action(detail=True, methods=['post'], url_path='preview-filter')
    def preview_audience_action(self, request, *args, **kwargs):
        """Count and sample the people an audience filter would reach."""
        audience_filter = request.data.get('audience_filter', {})

        # The builder lists the matches, not just a count, so it asks for more
        # than the default five — ignoring this capped its table at five rows
        # while the count beside it said something larger.
        try:
            sample_size = int(request.data.get('sample_size') or 5)
        except (TypeError, ValueError):
            sample_size = 5

        from apps.email_campaigns.services.audience import build_audience_queryset
        from apps.whatsapp.services.campaign_enrollment import (
            EXCLUDE_REGISTERED_KEY,
            drop_people_already_registered,
        )

        campaign = self.get_object()
        sample_size = max(1, min(sample_size, 200))

        qs = build_audience_queryset(
            self.kwargs['workspace_id'],
            audience_filter,
            require_consent=False,
            channel='whatsapp',
            user=request.user,
        )

        # This list is who is left to add. Someone already in the campaign is
        # shown by the table below it, and leaving them here put the same person
        # in both — and counted them in an "Add all" that would then skip them.
        # Removed people are not members any more, so they stay candidates.
        live_member_ids = WhatsAppCampaignEnrollment.objects.filter(
            campaign=campaign,
        ).exclude(
            status=EnrollmentStatus.REMOVED,
        ).values_list('lead_id', flat=True)
        qs = qs.exclude(id__in=live_member_ids)

        # The count has to match what enrolment will actually take, or it
        # promises people the enrolment then refuses.
        if (audience_filter or {}).get(EXCLUDE_REGISTERED_KEY):
            qs = drop_people_already_registered(qs, campaign)

        qs = qs.distinct()
        sample = list(
            qs.values(
                'id', 'email', 'display_name', 'company', 'status',
                'phone', 'whatsapp_phone',
            )[:sample_size]
        )

        # Whether this person has already registered for this event, which is
        # the question the list is really being read for: a registrant is
        # already being messaged by the registration campaign, so inviting them
        # asks something they have answered and messages them twice.
        # Lead.source cannot answer it — 'form' only means they arrived through
        # some form, possibly another event's, and someone added by hand who
        # later registered still reads 'manual'.
        from apps.forms.models import FormSubmission

        registered_ids = set()
        if campaign.event_id and sample:
            registered_ids = set(
                FormSubmission.objects.filter(
                    event_id=campaign.event_id,
                    lead_id__in=[row['id'] for row in sample],
                ).values_list('lead_id', flat=True)
            )
        for row in sample:
            row['is_registered'] = row['id'] in registered_ids

        return Response({
            'count': qs.count(),
            'sample': sample,
            'limit': sample_size,
            'offset': 0,
        })

    @action(detail=True, methods=['post'])
    def duplicate(self, request, *args, **kwargs):
        campaign = self.get_object()

        # Create new campaign with "(Copy)" suffix
        new_campaign = WhatsAppCampaign.objects.create(
            workspace=campaign.workspace,
            event=campaign.event,
            name=f"{campaign.name} (Copy)",
            description=campaign.description,
            status='draft',
            trigger_type=campaign.trigger_type,
            trigger_conditions=campaign.trigger_conditions,
            send_window_start=campaign.send_window_start,
            send_window_end=campaign.send_window_end,
            send_weekdays=campaign.send_weekdays,
            timezone=campaign.timezone,
            created_by=request.user,
        )

        # Copy all steps preserving order
        for step in campaign.steps.all().order_by('step_order'):
            WhatsAppCampaignStep.objects.create(
                campaign=new_campaign,
                step_order=step.step_order,
                template_type=step.template_type,
                delay_days=step.delay_days,
                delay_hours=step.delay_hours,
                delay_minutes=step.delay_minutes,
                delay_anchor=step.delay_anchor,
                wait_for_condition=step.wait_for_condition,
                is_enabled=step.is_enabled,
            )

        serializer = WhatsAppCampaignSerializer(new_campaign)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def archive(self, request, *args, **kwargs):
        campaign = self.get_object()

        if campaign.status == 'active':
            return Response(
                {'error': 'Cannot archive an active campaign. Pause it first.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        campaign.status = 'archived'
        campaign.save()

        serializer = WhatsAppCampaignSerializer(campaign)
        return Response(serializer.data)

class WorkspaceWhatsAppCampaignStepViewSet(viewsets.ModelViewSet):
    serializer_class = WhatsAppCampaignStepSerializer
    permission_classes = [permissions.IsAuthenticated, IsWorkspaceMember]

    def get_queryset(self):
        return WhatsAppCampaignStep.objects.filter(
            campaign__workspace_id=self.kwargs['workspace_id'],
            campaign_id=self.kwargs['campaign_pk']
        )

    def _validate_step_rules(self, campaign, current_step_id, new_data):
        from rest_framework.exceptions import ValidationError
        
        # Rule 1: Existing trigger rejection
        # 'form_submitted' campaigns are for people who already registered —
        # there's nothing to invite them to. 'rsvp_accepted' campaigns are the
        # ones meant to send the invitation (their step 1 auto-fills as
        # event_invitation — see _auto_fill_steps), so they're allowed here.
        template_type = new_data.get('template_type')
        if template_type == 'event_invitation' and campaign.trigger_type == 'form_submitted':
            raise ValidationError({'template_type': 'Event Invitation cannot be used with a form submission trigger.'})

        # Build the full sequence for validation
        existing_steps = list(campaign.steps.all())
        if current_step_id:
            existing_steps = [s for s in existing_steps if s.id != current_step_id]

        sequence = [(s.step_order, s.template_type, s.wait_for_condition) for s in existing_steps]
        sequence.append((new_data['step_order'], new_data['template_type'], new_data.get('wait_for_condition')))
        sequence.sort(key=lambda x: x[0])

        # Rule 2 & 3: Gating validation. Only the step immediately after the
        # Event Invitation needs to wait for RSVP acceptance — once that step
        # unlocks and sends, later steps proceed on their own normal delay
        # (matches _auto_fill_steps: only step 2 gets wait_for_condition).
        has_invitation = False
        just_after_invitation = False
        for order, t_type, wait_cond in sequence:
            if t_type == 'event_invitation':
                has_invitation = True
                just_after_invitation = True
                continue
            if wait_cond == 'rsvp_accepted' and not has_invitation:
                raise ValidationError({'wait_for_condition': f'Cannot set wait condition on step {order} because there is no Event Invitation step earlier in the sequence.'})
            if just_after_invitation and not wait_cond:
                raise ValidationError({'wait_for_condition': f'Step {order} must have "Wait for RSVP Accepted" condition because it immediately follows an Event Invitation step.'})
            just_after_invitation = False

    @action(detail=True, methods=['post'])
    def reorder(self, request, *args, **kwargs):
        """Swap a step with its neighbour.

        (campaign, step_order) is unique, so writing the two new orders directly
        collides mid-swap — one of them is parked on a free slot first.
        """
        from django.db import transaction

        step = self.get_object()
        direction = request.data.get('direction')
        if direction not in ('up', 'down'):
            return Response({'error': "direction must be 'up' or 'down'"}, status=400)

        siblings = step.campaign.steps.order_by('step_order')
        neighbour = (
            siblings.filter(step_order__lt=step.step_order).last()
            if direction == 'up'
            else siblings.filter(step_order__gt=step.step_order).first()
        )
        if not neighbour:
            return Response(
                {'error': f'This step is already {"first" if direction == "up" else "last"}.'},
                status=400,
            )

        with transaction.atomic():
            parked = (siblings.last().step_order or 0) + 1
            mine, theirs = step.step_order, neighbour.step_order
            step.step_order = parked
            step.save(update_fields=['step_order'])
            neighbour.step_order = mine
            neighbour.save(update_fields=['step_order'])
            step.step_order = theirs
            step.save(update_fields=['step_order'])

        return Response(self.get_serializer(step).data)

    def perform_create(self, serializer):
        campaign = WhatsAppCampaign.objects.get(
            id=self.kwargs['campaign_pk'],
            workspace_id=self.kwargs['workspace_id']
        )

        with transaction.atomic():
            # An Event Invitation always opens the sequence: everything after it
            # is gated on the RSVP it asks for, so appending it to the end
            # produced a flow that thanked people for attending and then invited
            # them. Insert at 1 and push the rest down rather than relying on the
            # caller to place it correctly.
            if serializer.validated_data.get('template_type') == 'event_invitation':
                shift_steps_down(campaign)
                gate_step_after_invitation(campaign)
                serializer.validated_data['step_order'] = 1

            self._validate_step_rules(campaign, None, serializer.validated_data)
            serializer.save(campaign=campaign)

    def perform_update(self, serializer):
        step = self.get_object()
        campaign = step.campaign

        new_data = {
            'step_order': serializer.validated_data.get('step_order', step.step_order),
            'template_type': serializer.validated_data.get('template_type', step.template_type),
            'wait_for_condition': serializer.validated_data.get('wait_for_condition', step.wait_for_condition),
        }

        self._validate_step_rules(campaign, step.id, new_data)
        # The anchor belongs to the template, not the editor — the builder only
        # offers the delay itself. Setting it here also repairs any step saved
        # while the picker still existed.
        serializer.save(
            delay_anchor=WhatsAppCampaignStep.anchor_for(new_data['template_type']),
        )


class WhatsAppWebhookView(APIView):
    authentication_classes = []
    permission_classes = []
    
    def get(self, request, *args, **kwargs):
        """Handle Meta's webhook verification handshake."""
        hub_mode = request.GET.get('hub.mode')
        hub_verify_token = request.GET.get('hub.verify_token')
        hub_challenge = request.GET.get('hub.challenge')
        
        expected_token = getattr(settings, 'WHATSAPP_VERIFY_TOKEN', '')
        
        if hub_mode == 'subscribe' and hub_verify_token == expected_token:
            logger.info("WhatsApp webhook verified successfully.")
            return HttpResponse(hub_challenge, content_type="text/plain")
        
        return HttpResponse("Verification token mismatch", status=403)
        
    def post(self, request, *args, **kwargs):
        """Handle incoming webhook payloads from Meta."""
        raw_body = request.body
        body_str = raw_body.decode('utf-8')
        signature = request.headers.get('X-Hub-Signature-256', '')
        
        if not verify_signature(raw_body, signature):
            logger.warning("Invalid signature received on WhatsApp webhook.")
            return HttpResponse("Invalid signature", status=403)
            
        try:
            payload = json.loads(body_str)
        except ValueError:
            # Unparseable body will never become parseable — 200 so Meta stops retrying.
            logger.warning("Discarding WhatsApp webhook with non-JSON body")
            return HttpResponse("EVENT_RECEIVED", status=200)

        # Hand off to Celery: Meta times out slow webhooks and redelivers the
        # whole batch, so the request must not wait on DB writes or signals.
        from apps.whatsapp.tasks import process_webhook_payload_task
        try:
            process_webhook_payload_task.delay(payload)
        except Exception:
            logger.exception("Could not queue WhatsApp webhook; processing inline")
            from apps.whatsapp.services.webhook import process_webhook_payload
            try:
                process_webhook_payload(payload)
            except Exception:
                logger.exception("Inline WhatsApp webhook processing failed")
                return HttpResponse("Internal Server Error", status=500)

        return HttpResponse("EVENT_RECEIVED", status=200)

