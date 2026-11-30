from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
from rest_framework import status
from django.utils import timezone
from unittest.mock import patch

from apps.workspaces.models.workspace import Workspace
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.events.models.event import Event
from apps.whatsapp.models.campaign import WhatsAppCampaign, WhatsAppCampaignStep

class WhatsAppCampaignAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email='testapi@example.com', password='password')
        self.workspace = Workspace.objects.create(name='API Workspace')
        WorkspaceMembership.objects.create(
            user=self.user,
            workspace=self.workspace,
            role='owner'
        )
        self.client.force_authenticate(user=self.user)
        
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='API Event',
            start_datetime=timezone.now() + timezone.timedelta(days=1),
            end_datetime=timezone.now() + timezone.timedelta(days=1, hours=2),
            status='active'
        )

        self.other_workspace = Workspace.objects.create(name='Other Workspace')

    def test_create_campaign(self):
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/'
        data = {
            'name': 'Test API Campaign',
            'status': 'draft',
            'event': str(self.event.id),
            'trigger_type': 'event_scheduled',
            'trigger_conditions': {'event_id': str(self.event.id)}
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(WhatsAppCampaign.objects.count(), 1)
        campaign = WhatsAppCampaign.objects.first()
        self.assertEqual(campaign.workspace, self.workspace)
        self.assertEqual(campaign.name, 'Test API Campaign')

    def _draft_campaign(self, **overrides):
        defaults = dict(
            workspace=self.workspace,
            event=self.event,
            name='Draft Campaign',
            status='draft',
            trigger_type='event_scheduled',
        )
        defaults.update(overrides)
        return WhatsAppCampaign.objects.create(**defaults)

    @patch('apps.whatsapp.tasks.enroll_existing_leads_in_campaign.delay')
    def test_activate_campaign_triggers_backfill(self, mock_delay):
        campaign = self._draft_campaign()
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/'
        response = self.client.patch(url, {'status': 'active'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        campaign.refresh_from_db()
        self.assertEqual(campaign.status, 'active')
        mock_delay.assert_called_once_with(campaign.id)

    @patch('apps.whatsapp.tasks.enroll_existing_leads_in_campaign.delay')
    def test_activation_backfills_without_being_asked(self, mock_delay):
        # No opt-in flag any more. The audience is the people who submitted this
        # event's registration form, and with the Audience tab offering a
        # registration campaign no Add button, this is the only thing that
        # reaches anyone who registered before Activate was pressed.
        campaign = self._draft_campaign(
            trigger_type='form_submitted', trigger_conditions={},
        )
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/'
        response = self.client.patch(url, {'status': 'active'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_delay.assert_called_once_with(campaign.id)

    @patch('apps.whatsapp.tasks.enroll_existing_leads_in_campaign.delay')
    def test_saving_an_already_active_campaign_does_not_rebackfill(self, mock_delay):
        # Renaming a live campaign used to re-dispatch the whole bulk enrollment.
        campaign = self._draft_campaign(status='active')
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/'
        response = self.client.patch(url, {'name': 'Renamed'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(mock_delay.called)

    @patch('apps.whatsapp.tasks.enroll_existing_leads_in_campaign.delay')
    def test_rsvp_accepted_campaign_never_backfills(self, mock_delay):
        # Its first step *sends* an invitation — backfilling would invite the
        # whole event. Manual enrollment only.
        campaign = self._draft_campaign(trigger_type='rsvp_accepted')
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/'
        response = self.client.patch(url, {'status': 'active'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(mock_delay.called)

    def _audience_campaign(self):
        campaign = self._draft_campaign(status='active', trigger_type='form_submitted')
        WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=1,
            template_type='registration_confirmation', delay_minutes=0,
        )
        from apps.forms.models import Form, FormModule, FormSubmission
        from apps.leads.models.lead import Lead
        from apps.leads.models import Person

        reg_form = Form.objects.create(
            workspace=self.workspace, name='Reg', module=FormModule.LEADS,
        )

        def lead(phone, **kw):
            row = Lead.objects.create(
                workspace=self.workspace, event=self.event, phone=phone,
                whatsapp_phone=phone,
                first_name='Aud', status='new', source='form',
                person=Person.objects.create(full_name='Aud', primary_phone=phone or None),
                **kw
            )
            # The audience is built from submissions against the event, so a
            # lead that stands in for a registration needs one.
            FormSubmission.objects.create(
                form=reg_form, event=self.event, lead=row,
                converted_to_lead=True, data={},
            )
            return row

        lead('919000000001')
        lead('919000000002')
        lead('919000000003', whatsapp_opt_out=True)   # skipped
        lead('')                                      # skipped, no phone
        return campaign

    def test_audience_summary_separates_enrolled_from_listed(self):
        campaign = self._audience_campaign()
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/audience-summary/'
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['total'], 4)
        self.assertEqual(resp.data['enrolled'], 0)
        self.assertEqual(resp.data['addable'], 2)
        self.assertEqual(resp.data['skipped'], 2)

    def test_enroll_eligible_adds_everyone_addable_and_is_idempotent(self):
        campaign = self._audience_campaign()
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/enroll-eligible/'

        resp = self.client.post(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['enrolled_count'], 2)
        self.assertEqual(resp.data['summary']['enrolled'], 2)
        self.assertEqual(resp.data['summary']['addable'], 0)

        # Clicking again must not double-enroll or error.
        again = self.client.post(url)
        self.assertEqual(again.status_code, status.HTTP_200_OK)
        self.assertEqual(again.data['enrolled_count'], 0)

    def test_new_campaign_inherits_the_events_timezone(self):
        self.event.timezone = 'Asia/Kolkata'
        self.event.save(update_fields=['timezone'])

        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/',
            {'name': 'TZ Campaign', 'event': str(self.event.id),
             'trigger_type': 'form_submitted'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        campaign = WhatsAppCampaign.objects.get(id=resp.data['id'])
        self.assertEqual(campaign.timezone, 'Asia/Kolkata')

    def test_an_explicit_timezone_is_not_overwritten(self):
        self.event.timezone = 'Asia/Kolkata'
        self.event.save(update_fields=['timezone'])

        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/',
            {'name': 'TZ Campaign', 'event': str(self.event.id),
             'trigger_type': 'form_submitted', 'timezone': 'Europe/London'},
            format='json',
        )
        campaign = WhatsAppCampaign.objects.get(id=resp.data['id'])
        self.assertEqual(campaign.timezone, 'Europe/London')

    def test_opting_someone_out_cancels_what_is_already_queued(self):
        from apps.leads.models.lead import Lead
        from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment

        campaign = self._audience_campaign()
        base = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}'
        self.client.post(base + '/enroll-eligible/')
        enrollment = WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).first()

        resp = self.client.post(
            base + '/set-opt-out/',
            {'lead_ids': [str(enrollment.lead_id)], 'opted_out': True},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['updated_count'], 1)

        self.assertTrue(Lead.objects.get(id=enrollment.lead_id).whatsapp_opt_out)
        enrollment.refresh_from_db()
        # Consent has to stop what is already scheduled, not just future joins.
        self.assertEqual(enrollment.status, 'unsubscribed')
        self.assertIsNone(enrollment.next_send_at)

    def test_opting_someone_back_in_leaves_enrollments_alone(self):
        from apps.leads.models.lead import Lead

        campaign = self._audience_campaign()
        lead = Lead.objects.filter(event=self.event, whatsapp_opt_out=True).first()
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/set-opt-out/',
            {'lead_ids': [str(lead.id)], 'opted_out': False},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        lead.refresh_from_db()
        self.assertFalse(lead.whatsapp_opt_out)
        # They become addable again rather than being auto-enrolled.
        self.assertEqual(resp.data['summary']['addable'], 3)

    def test_set_opt_out_requires_an_explicit_boolean(self):
        campaign = self._audience_campaign()
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/set-opt-out/',
            {'lead_ids': ['00000000-0000-0000-0000-000000000000']},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_removing_a_lead_stops_sending_without_losing_history(self):
        from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment

        campaign = self._audience_campaign()
        base = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}'
        self.client.post(base + '/enroll-eligible/')
        enrollment = WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).first()

        resp = self.client.post(
            base + '/remove-leads/',
            {'lead_ids': [str(enrollment.lead_id)]},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['removed_count'], 1)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'removed')
        self.assertIsNone(enrollment.next_send_at)
        # The row survives, so send history and analytics stay intact.
        self.assertTrue(
            WhatsAppCampaignEnrollment.objects.filter(id=enrollment.id).exists()
        )
        # And they read as addable again rather than still "in campaign".
        self.assertEqual(resp.data['summary']['enrolled'], 1)
        self.assertEqual(resp.data['summary']['addable'], 1)

    def test_a_removed_lead_can_be_added_back(self):
        from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment

        campaign = self._audience_campaign()
        base = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}'
        self.client.post(base + '/enroll-eligible/')
        enrollment = WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).first()
        lead_id = str(enrollment.lead_id)
        self.client.post(base + '/remove-leads/', {'lead_ids': [lead_id]}, format='json')

        resp = self.client.post(
            base + '/manual-enroll/', {'lead_ids': [lead_id]}, format='json')
        self.assertEqual(resp.data['enrolled_count'], 1)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'active')
        # (campaign, lead) is unique — the old row must be revived, not duplicated.
        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.filter(
                campaign=campaign, lead_id=lead_id).count(),
            1,
        )

    def test_remove_leads_rejects_an_empty_list(self):
        campaign = self._audience_campaign()
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/remove-leads/',
            {'lead_ids': []},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def _three_step_campaign(self):
        campaign = self._draft_campaign(trigger_type='form_submitted')
        for order, template in enumerate(
            ['registration_confirmation', 'pre_event_reminder', 'post_event_thank_you'],
            start=1,
        ):
            WhatsAppCampaignStep.objects.create(
                campaign=campaign, step_order=order, template_type=template)
        return campaign

    def _step_order(self, campaign):
        return [
            (s.step_order, s.template_type)
            for s in campaign.steps.order_by('step_order')
        ]

    def test_moving_a_step_up_swaps_it_with_its_neighbour(self):
        campaign = self._three_step_campaign()
        last = campaign.steps.order_by('step_order').last()
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}'
            f'/steps/{last.id}/reorder/',
            {'direction': 'up'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(
            self._step_order(campaign),
            [(1, 'registration_confirmation'),
             (2, 'post_event_thank_you'),
             (3, 'pre_event_reminder')],
        )

    def test_moving_a_step_down_swaps_it_with_its_neighbour(self):
        campaign = self._three_step_campaign()
        first = campaign.steps.order_by('step_order').first()
        self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}'
            f'/steps/{first.id}/reorder/',
            {'direction': 'down'},
            format='json',
        )
        self.assertEqual(
            self._step_order(campaign),
            [(1, 'pre_event_reminder'),
             (2, 'registration_confirmation'),
             (3, 'post_event_thank_you')],
        )

    def test_a_step_at_the_edge_cannot_move_further(self):
        campaign = self._three_step_campaign()
        first = campaign.steps.order_by('step_order').first()
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}'
            f'/steps/{first.id}/reorder/',
            {'direction': 'up'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('already first', resp.data['error'])
        self.assertEqual(len(self._step_order(campaign)), 3)

    def test_reorder_rejects_an_unknown_direction(self):
        campaign = self._three_step_campaign()
        step = campaign.steps.first()
        resp = self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}'
            f'/steps/{step.id}/reorder/',
            {'direction': 'sideways'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_rsvp_accepted_campaign_can_be_activated(self):
        # The rsvp_event_invitation template is approved; activation used to be
        # rejected outright, which made the RSVP flow unusable.
        campaign = self._draft_campaign(trigger_type='rsvp_accepted')
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/'
        response = self.client.patch(url, {'status': 'active'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        campaign.refresh_from_db()
        self.assertEqual(campaign.status, 'active')

    def test_workspace_isolation(self):
        # Create campaign in first workspace
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Draft Campaign',
            status='draft',
            trigger_type='event_scheduled',
        )
        # Try to access it from another workspace where user is not a member
        url = f'/api/v1/{self.other_workspace.id}/whatsapp-campaigns/'
        response = self.client.get(url)
        
        # Must explicitly deny access with 403
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_create_campaign_step(self):
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Draft Campaign',
            status='draft',
            trigger_type='event_scheduled',
        )
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/steps/'
        data = {
            'step_order': 1,
            'template_type': 'pre_event_reminder',
            'delay_minutes': 60
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(WhatsAppCampaignStep.objects.count(), 1)

    def test_rsvp_accepted_campaign_can_add_event_invitation_step(self):
        # 'rsvp_accepted' campaigns are the ones meant to send the invite
        # (their step 1 auto-fills as event_invitation) — this must be
        # addable through the same API, not just at auto-fill time.
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='RSVP Campaign',
            status='draft',
            trigger_type='rsvp_accepted',
        )
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/steps/'
        response = self.client.post(url, {
            'step_order': 1,
            'template_type': 'event_invitation',
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_form_submitted_campaign_rejects_event_invitation_step(self):
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Form Campaign',
            status='draft',
            trigger_type='form_submitted',
        )
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/steps/'
        response = self.client.post(url, {
            'step_order': 1,
            'template_type': 'event_invitation',
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_rsvp_accepted_default_steps_can_be_edited(self):
        # Regression test: re-saving ANY step of the standard auto-filled
        # rsvp_accepted structure (event_invitation -> registration_confirmation
        # [wait_for_condition] -> pre_event_reminder -> post_event_thank_you)
        # used to fail validation for every step, because the old rule required
        # wait_for_condition on *every* step after the invitation, not just the
        # one immediately following it.
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='RSVP Campaign',
            status='draft',
            trigger_type='rsvp_accepted',
        )
        steps_url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/steps/'
        step1 = WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=1, template_type='event_invitation',
        )
        step2 = WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=2, template_type='registration_confirmation',
            wait_for_condition='rsvp_accepted',
        )
        step3 = WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=3, template_type='pre_event_reminder',
            delay_days=1,
        )
        step4 = WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=4, template_type='post_event_thank_you',
            delay_hours=2,
        )

        for step in (step1, step2, step3, step4):
            response = self.client.patch(
                f'{steps_url}{step.id}/', {'delay_minutes': 5}, format='json'
            )
            self.assertEqual(
                response.status_code, status.HTTP_200_OK,
                f'step {step.step_order} ({step.template_type}) failed: {response.data}',
            )

    def test_analytics_endpoint(self):
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Draft Campaign',
            status='draft',
            trigger_type='event_scheduled',
        )
        url = f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{campaign.id}/analytics/'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('pipeline', response.data)
        self.assertEqual(response.data['pipeline']['total_enrolled'], 0)

