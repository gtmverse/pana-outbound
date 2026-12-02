"""Tests for outreach automations catalog."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.email_campaigns.models import (
    EmailSequence,
    SequenceStatus,
    SequenceTriggerType,
)
from apps.email_campaigns.services.outreach_automations import (
    find_outreach_overlaps,
    list_outreach_automations,
    set_automation_paused,
)
from apps.emails.models import EmailTemplate, EmailTrigger
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class OutreachAutomationsServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='outreach@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Outreach WS', slug='outreach-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name='Lead hello',
            category='lead',
            subject='Hi',
            body_html='<p>Hi</p>',
            is_active=True,
        )
        self.trigger = EmailTrigger.objects.create(
            template=self.template,
            trigger_type='lead_created',
            is_enabled=True,
        )

    def test_list_includes_template_trigger(self):
        items = list_outreach_automations(self.workspace.id)
        kinds = {i['kind'] for i in items}
        self.assertEqual(kinds, {'template_trigger'})
        self.assertEqual(items[0]['status'], 'active')

    def test_pause_template_trigger(self):
        auto_id = f'template-trigger:{self.trigger.id}'
        updated = set_automation_paused(self.workspace.id, auto_id, paused=True)
        self.assertEqual(updated['status'], 'paused')
        self.trigger.refresh_from_db()
        self.assertFalse(self.trigger.is_enabled)

    def test_overlaps_with_active_sequence(self):
        EmailSequence.objects.create(
            workspace=self.workspace,
            name='Nurture',
            status=SequenceStatus.ACTIVE,
            trigger_type=SequenceTriggerType.LEAD_CREATED,
            created_by=self.user,
        )
        overlaps = find_outreach_overlaps(
            self.workspace.id,
            trigger='lead_created',
        )
        types = {o['type'] for o in overlaps}
        self.assertIn('sequence', types)
        self.assertIn('automation', types)


class OutreachAutomationsApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='outreach-api@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Outreach API', slug='outreach-api')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name='Hello',
            category='lead',
            subject='Hi',
            body_html='<p>Hi</p>',
            is_active=True,
        )
        for trigger_type in ('lead_created', 'lead_assigned'):
            EmailTrigger.objects.create(
                template=template, trigger_type=trigger_type, is_enabled=True,
            )

    def test_list_endpoint(self):
        url = f'/api/v1/{self.workspace.id}/outreach-automations/'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('results', response.data)
        self.assertGreaterEqual(response.data['count'], 2)
