"""The lead.created Slack/Teams card includes "Captured by".

The renderers iterate a fixed key list, so a key added to the payload alone is
silently dropped — these cover the payload and the rendered output together.
"""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.leads.models import Lead, Person
from apps.notifications.handlers.lead import handle_lead_created
from apps.notifications.models import NotificationEvent
from apps.notifications.tasks import (
    _build_notification_blocks,
    _build_teams_adaptive_card,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadCreatedCardTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Pana Outbound')
        self.admin = User.objects.create_user(
            email='admin@test.com', password='x', name='Workspace Admin'
        )
        self.rep = User.objects.create_user(
            email='rep@test.com', password='x', name='Yash Jadhav'
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.admin, role='admin', is_active=True
        )

    def _fire(self, captured_by, person_name='Prospect', **lead_fields):
        person = Person.objects.create(full_name=person_name, current_company='Acme')
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email='prospect@acme.com',
            company='Acme',
            source='qr_scan',
            captured_by=captured_by,
            **lead_fields,
        )
        event = NotificationEvent.objects.create(
            workspace=self.workspace,
            event_type='lead.created',
            payload={'lead_id': str(lead.id), 'display_name': 'Prospect'},
            status='pending',
        )
        with patch('apps.notifications.services._trigger_slack') as slack, patch(
            'apps.notifications.services._trigger_teams'
        ):
            handle_lead_created(event)
        return slack.call_args.kwargs['slack_blocks_data']

    def test_card_data_carries_the_capturing_user(self):
        card = self._fire(self.rep)
        self.assertEqual(card['Captured by'], 'Yash Jadhav')

    def test_it_falls_back_to_email_when_the_user_has_no_name(self):
        nameless = User.objects.create_user(email='nameless@test.com', password='x')
        card = self._fire(nameless)
        self.assertEqual(card['Captured by'], 'nameless@test.com')

    def test_an_unattributed_lead_leaves_it_blank(self):
        card = self._fire(None)
        self.assertEqual(card['Captured by'], '')

    def test_name_uses_the_lead_name_over_a_placeholder_person_name(self):
        card = self._fire(
            self.rep, person_name='Unknown', display_name='Arunpravin Selvaraj',
        )
        self.assertEqual(card['Name'], 'Arunpravin Selvaraj')

    def test_name_falls_back_to_the_person_name(self):
        card = self._fire(self.rep, person_name='Prospect')
        self.assertEqual(card['Name'], 'Prospect')

    def test_slack_blocks_render_the_row(self):
        card = self._fire(self.rep)
        blocks = _build_notification_blocks(
            title='New lead captured: Prospect',
            description='',
            category='lead',
            workspace_name=self.workspace.name,
            slack_blocks_data=card,
        )
        text = '\n'.join(
            b.get('text', {}).get('text', '') for b in blocks if b.get('type') == 'section'
        )
        self.assertIn('*Captured by:* Yash Jadhav', text)

    def test_teams_card_renders_the_fact(self):
        card = self._fire(self.rep)
        teams_card = _build_teams_adaptive_card(
            title='New lead captured: Prospect',
            description='',
            category='lead',
            workspace_name=self.workspace.name,
            teams_card_data=card,
        )
        facts = [
            fact
            for block in teams_card['body']
            if block.get('type') == 'FactSet'
            for fact in block['facts']
        ]
        self.assertIn(
            {'title': 'Captured by:', 'value': 'Yash Jadhav'}, facts
        )

    def test_a_blank_value_is_omitted_rather_than_shown_empty(self):
        card = self._fire(None)
        blocks = _build_notification_blocks(
            title='New lead captured: Prospect',
            description='',
            category='lead',
            workspace_name=self.workspace.name,
            slack_blocks_data=card,
        )
        text = '\n'.join(
            b.get('text', {}).get('text', '') for b in blocks if b.get('type') == 'section'
        )
        self.assertNotIn('Captured by', text)
