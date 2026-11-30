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
from apps.events.models.event import Event
from apps.forms.models import Form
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
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Summit',
            owner=self.user,
            start_date='2026-09-10',
            end_date='2026-09-11',
            external_lead_email_enabled=True,
            internal_lead_email_enabled=False,
        )
        self.form = Form.objects.create(
            workspace=self.workspace,
            name='Register',
            created_by=self.user,
            email_settings={'send_auto_reply': True, 'reply_to_field_id': 'f_email'},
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

    def test_list_includes_event_form_and_template(self):
        items = list_outreach_automations(self.workspace.id)
        kinds = {i['kind'] for i in items}
        self.assertIn('event_lead_external', kinds)
        self.assertIn('event_lead_internal', kinds)
        self.assertIn('form_auto_reply', kinds)
        self.assertIn('template_trigger', kinds)
        external = next(i for i in items if i['kind'] == 'event_lead_external')
        self.assertEqual(external['status'], 'active')
        internal = next(i for i in items if i['kind'] == 'event_lead_internal')
        self.assertEqual(internal['status'], 'paused')

    def test_pause_form_auto_reply(self):
        auto_id = f'form-auto-reply:{self.form.id}'
        updated = set_automation_paused(self.workspace.id, auto_id, paused=True)
        self.assertEqual(updated['status'], 'paused')
        self.form.refresh_from_db()
        self.assertFalse(self.form.email_settings.get('send_auto_reply'))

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
            scope_type='event',
            scope_id=str(self.event.id),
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
        Event.objects.create(
            workspace=self.workspace,
            name='Expo',
            owner=self.user,
            start_date='2026-10-01',
            end_date='2026-10-02',
        )

    def test_list_endpoint(self):
        url = f'/api/v1/{self.workspace.id}/outreach-automations/'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('results', response.data)
        self.assertGreaterEqual(response.data['count'], 2)
