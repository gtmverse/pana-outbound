"""Sequence history panel: per-sequence message scoping and manual direct messages."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInMessageDirection,
    LinkedInMessageHistory,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSequenceTriggerType,
)
from apps.workspaces.models import Workspace, WorkspaceMembership


class LinkedInSequenceHistoryPanelTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = get_user_model().objects.create_user(
            email='history-panel@test.com',
            password='secretpassword123',
        )
        self.workspace = Workspace.objects.create(name='History Panel WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client.force_authenticate(user=self.user)

        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_hist_1',
            linkedin_username='sender_user',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )

        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Sequence A',
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
            sender_connection=self.connection,
        )
        self.other_sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Sequence B',
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
            sender_connection=self.connection,
        )
        LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type='message',
            message_text='Hello',
        )

        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='lead@test.com', full_name='Lead One'),
            email='lead@test.com',
            first_name='Lead',
            last_name='One',
            linkedin_url='https://www.linkedin.com/in/lead-one',
            consent_given=True,
        )

        self.enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=self.lead,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.ACTIVE,
        )

    def _make_message(self, sequence, text, chat_id='', direction=LinkedInMessageDirection.OUTBOUND):
        return LinkedInMessageHistory.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            sequence=sequence,
            sender_connection=self.connection,
            direction=direction,
            action_type='direct_message',
            message_text=text,
            unipile_chat_id=chat_id,
            timestamp=timezone.now(),
        )

    def test_history_returns_only_this_sequences_messages(self):
        self._make_message(self.sequence, 'From sequence A', chat_id='chat_a')
        self._make_message(self.other_sequence, 'From sequence B', chat_id='chat_b')
        # A message with no sequence attribution (e.g. a broadcast reply) also
        # belongs to another thread and must stay out of this panel.
        self._make_message(None, 'From a broadcast', chat_id='chat_c')

        url = f'/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/history/'
        response = self.client.get(url)

        self.assertEqual(response.status_code, 200)
        items = response.data['history']
        self.assertEqual(len(items), 1)
        texts = [m['message_text'] for m in items[0]['messages']]
        self.assertEqual(texts, ['From sequence A'])

    @patch('apps.linkedin_campaigns.services.unipile_client.Unipile')
    def test_manual_send_reuses_existing_chat(self, mock_unipile_cls):
        self._make_message(self.sequence, 'Step 1 message', chat_id='chat_existing')

        client = MagicMock()
        client.send_message.return_value = {'message_id': 'msg_2'}
        mock_unipile_cls.return_value = client

        url = f'/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/send-message/'
        response = self.client.post(
            url,
            {'lead_id': str(self.lead.id), 'message_text': 'Following up'},
            format='json',
        )

        self.assertEqual(response.status_code, 200, response.data)
        client.send_message.assert_called_once_with('chat_existing', 'Following up')
        client.start_chat.assert_not_called()

        hist = LinkedInMessageHistory.objects.get(message_text='Following up')
        self.assertEqual(hist.sequence_id, self.sequence.id)
        self.assertEqual(hist.enrollment_id, self.enrollment.id)
        self.assertEqual(hist.unipile_chat_id, 'chat_existing')
        self.assertEqual(hist.unipile_message_id, 'msg_2')

    @patch('apps.linkedin_campaigns.services.unipile_client.Unipile')
    def test_manual_send_opens_chat_for_connected_lead_without_thread(self, mock_unipile_cls):
        client = MagicMock()
        client.get_profile.return_value = {'provider_id': 'prov_1', 'is_connected': True}
        client.start_chat.return_value = {'chat_id': 'chat_new', 'message_id': 'msg_1'}
        mock_unipile_cls.return_value = client

        url = f'/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/send-message/'
        response = self.client.post(
            url,
            {'lead_id': str(self.lead.id), 'message_text': 'Hi there'},
            format='json',
        )

        self.assertEqual(response.status_code, 200, response.data)
        client.start_chat.assert_called_once_with('acc_hist_1', ['prov_1'], 'Hi there')
        self.assertEqual(
            LinkedInMessageHistory.objects.get(message_text='Hi there').unipile_chat_id,
            'chat_new',
        )

    @patch('apps.linkedin_campaigns.services.unipile_client.Unipile')
    def test_manual_send_rejects_lead_who_is_not_a_connection(self, mock_unipile_cls):
        client = MagicMock()
        client.get_profile.return_value = {'provider_id': 'prov_1', 'is_connected': False}
        mock_unipile_cls.return_value = client

        url = f'/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/send-message/'
        response = self.client.post(
            url,
            {'lead_id': str(self.lead.id), 'message_text': 'Hi there'},
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('1st-degree connection', response.data['error'])
        client.start_chat.assert_not_called()
        self.assertFalse(LinkedInMessageHistory.objects.filter(message_text='Hi there').exists())
