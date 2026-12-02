"""Workspace-level WhatsApp campaigns: generic template steps and the scheduler."""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.utils import resolve_template_variables
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '919000077001'


class ResolveTemplateVariablesTest(TestCase):
    def test_lead_fields_and_literals(self):
        lead = Lead(first_name='Asha', company='Acme')
        self.assertEqual(
            resolve_template_variables(['first_name', 'company', 'text:Hi'], lead),
            ['Asha', 'Acme', 'Hi'],
        )

    def test_blank_values_never_reach_meta_empty(self):
        lead = Lead(first_name='', company='')
        self.assertEqual(
            resolve_template_variables(['first_name', 'company'], lead),
            ['there', '-'],
        )


class _CampaignFixture(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='steps@example.com', password='p')
        self.workspace = Workspace.objects.create(
            name='Steps WS', owner=self.user, is_whatsapp_enabled=True,
        )
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, name='Intro', status='active',
        )
        self.step1 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1, template_name='intro',
            body_variables=['first_name', 'company'],
        )
        self.step2 = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=2, template_name='follow_up',
            delay_days=2,
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name='Asha', primary_phone=PHONE),
            first_name='Asha', company='Acme', phone=PHONE, whatsapp_phone=PHONE,
            source='manual',
        )


class SchedulerTest(_CampaignFixture):
    def test_a_due_step_is_dispatched_and_the_next_one_scheduled(self):
        from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead, status='active',
            current_step_order=1, next_send_at=timezone.now() - timedelta(minutes=1),
        )
        with patch('apps.whatsapp.tasks.send_campaign_step_task.delay') as send:
            process_whatsapp_campaign_enrollments()

        send.assert_called_once_with(str(enrollment.id), str(self.step1.id))
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_order, 2)
        self.assertGreater(enrollment.next_send_at, timezone.now() + timedelta(days=1))

    def test_the_last_step_completes_the_enrollment(self):
        from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead, status='active',
            current_step_order=2, next_send_at=timezone.now() - timedelta(minutes=1),
        )
        with patch('apps.whatsapp.tasks.send_campaign_step_task.delay'):
            process_whatsapp_campaign_enrollments()

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'completed')


class SendStepTest(_CampaignFixture):
    def test_the_template_is_sent_with_lead_variables(self):
        from apps.whatsapp.tasks import send_campaign_step_task

        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead, status='active',
        )
        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            send.return_value = {'messages': [{'id': 'wamid.1'}]}
            send_campaign_step_task(enrollment.id, self.step1.id)

        kwargs = send.call_args.kwargs
        self.assertEqual(kwargs['template_name'], 'intro')
        self.assertEqual(kwargs['variables'], ['Asha', 'Acme'])
        self.assertEqual(kwargs['workspace_id'], self.workspace.id)


class StepApiTest(_CampaignFixture):
    def test_a_new_step_without_an_order_goes_last(self):
        client = APIClient()
        client.force_authenticate(self.user)
        url = (
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/'
            f'{self.campaign.id}/steps/'
        )
        response = client.post(
            url, {'template_name': 'last_one', 'body_variables': ['first_name']},
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['step_order'], 3)

    def test_campaign_create_needs_no_event(self):
        client = APIClient()
        client.force_authenticate(self.user)
        response = client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/',
            {'name': 'New', 'trigger_type': 'audience'},
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertNotIn('event', response.data)
