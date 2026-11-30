"""Tests for unified Campaign Replies inbox (email + LinkedIn)."""

from datetime import date
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.email_campaigns.models import (
    EmailReply,
    EmailSendLog,
    EmailSequence,
    EnrollmentStatus,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
    SendLogSource,
    SendLogStatus,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
)
from apps.email_campaigns.services.campaign_replies import (
    get_campaign_reply_thread,
    list_campaign_reply_threads,
    make_thread_id,
    mark_campaign_reply_handled,
    reply_to_campaign_thread,
)
from apps.email_campaigns.services.mailbox_send import SendResult
from apps.email_campaigns.services.reply_detection import store_detected_reply
from apps.leads.models import Lead, Person
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInMessageDirection,
    LinkedInMessageHistory,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceTriggerType,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CampaignRepliesInboxTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='replies-inbox@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Replies WS', slug='replies-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client.force_authenticate(user=self.user)

        self.mailbox = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='sales@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_reset_at=date.today(),
        )
        self.email_sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Email Seq',
            status=SequenceStatus.ACTIVE,
            sender_connection=self.mailbox,
            sender_pool=[{'mailbox_id': str(self.mailbox.id), 'weight': 1}],
        )
        self.email_step = SequenceStep.objects.create(
            sequence=self.email_sequence,
            step_order=1,
            subject="Let's connect",
            body_html='<p>Hi</p>',
            delay_days=0,
            delay_hours=0,
        )
        person = Person.objects.create(
            primary_email='lead@example.com',
            full_name='Lead Person',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email='lead@example.com',
            first_name='Lead',
            last_name='Person',
            source='manual',
            captured_by=self.user,
            consent_given=True,
            linkedin_url='https://www.linkedin.com/in/lead-person',
        )
        self.email_enrollment = SequenceEnrollment.objects.get(
            sequence=self.email_sequence,
            lead=self.lead,
        )
        self.email_enrollment.sender_connection = self.mailbox
        self.email_enrollment.status = EnrollmentStatus.REPLIED
        self.email_enrollment.save(update_fields=['sender_connection', 'status'])
        self.email_log = EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            recipient_email='lead@example.com',
            sequence_enrollment=self.email_enrollment,
            sequence_step=self.email_step,
            mailbox_connection=self.mailbox,
            status=SendLogStatus.SENT,
            source=SendLogSource.SEQUENCE,
            provider_message_id='gmail-out',
            provider_thread_id='thread-1',
            mime_message_id='<out@pana.space>',
            sent_at=timezone.now(),
        )
        self.email_reply = EmailReply.objects.create(
            workspace=self.workspace,
            send_log=self.email_log,
            sequence_enrollment=self.email_enrollment,
            mailbox_connection=self.mailbox,
            provider_message_id='gmail-reply',
            mime_message_id='<reply@example.com>',
            from_email='lead@example.com',
            from_name='Lead',
            subject="Re: Let's connect",
            snippet='Interested, thanks',
            body_text='Interested, thanks',
            received_at=timezone.now(),
        )

        self.li_connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_replies_1',
            linkedin_username='sender_user',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.li_sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='LI Seq',
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
            sender_connection=self.li_connection,
        )
        self.li_enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.li_sequence,
            lead=self.lead,
            sender_connection=self.li_connection,
            status=LinkedInEnrollmentStatus.REPLIED,
        )
        LinkedInMessageHistory.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            sequence=self.li_sequence,
            enrollment=self.li_enrollment,
            sender_connection=self.li_connection,
            direction=LinkedInMessageDirection.OUTBOUND,
            action_type='direct_message',
            message_text='Hello from LinkedIn',
            unipile_chat_id='chat_1',
            timestamp=timezone.now() - timezone.timedelta(hours=1),
        )
        LinkedInMessageHistory.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            sequence=self.li_sequence,
            enrollment=self.li_enrollment,
            sender_connection=self.li_connection,
            direction=LinkedInMessageDirection.INBOUND,
            action_type='inbound_reply',
            message_text='Yes from LinkedIn',
            unipile_chat_id='chat_1',
            timestamp=timezone.now(),
        )

    def test_list_merges_email_and_linkedin(self):
        data = list_campaign_reply_threads(self.workspace.id, channel='all')
        self.assertEqual(data['count'], 2)
        channels = {r['channel'] for r in data['results']}
        self.assertEqual(channels, {'email', 'linkedin'})
        for row in data['results']:
            self.assertTrue(row['needs_attention'])

    def test_list_preview_uses_subject_and_body_when_snippet_blank(self):
        self.email_reply.snippet = ''
        self.email_reply.subject = 'Re: Your registration is confirmed'
        self.email_reply.body_text = (
            'Hi Thillai, Thanks for the update! Looking forward to it.'
        )
        self.email_reply.save(update_fields=['snippet', 'subject', 'body_text'])

        data = list_campaign_reply_threads(self.workspace.id, channel='email')
        row = data['results'][0]
        self.assertEqual(row['subject'], 'Re: Your registration is confirmed')
        self.assertIn('Hi Thillai', row['snippet'])

    def test_list_channel_filter(self):
        data = list_campaign_reply_threads(self.workspace.id, channel='email')
        self.assertEqual(data['count'], 1)
        self.assertEqual(data['results'][0]['channel'], 'email')

    def test_needs_attention_filter_and_mark_handled(self):
        tid = make_thread_id('email', self.email_enrollment.id)
        mark_campaign_reply_handled(self.workspace.id, tid)
        open_only = list_campaign_reply_threads(
            self.workspace.id, channel='email', needs_attention=True
        )
        self.assertEqual(open_only['count'], 0)
        handled = list_campaign_reply_threads(
            self.workspace.id, channel='email', needs_attention=False
        )
        self.assertEqual(handled['count'], 1)
        self.assertFalse(handled['results'][0]['needs_attention'])

    def test_new_inbound_clears_handled(self):
        self.email_enrollment.inbox_handled_at = timezone.now()
        self.email_enrollment.status = EnrollmentStatus.COMPLETED
        self.email_enrollment.save(update_fields=['inbox_handled_at', 'status'])
        store_detected_reply(
            self.email_enrollment,
            self.email_log,
            {
                'provider_message_id': 'gmail-reply-2',
                'mime_message_id': '<reply2@example.com>',
                'from_email': 'lead@example.com',
                'from_name': 'Lead',
                'subject': 'Re: again',
                'snippet': 'Another note',
                'body_text': 'Another note',
            },
        )
        self.email_enrollment.refresh_from_db()
        self.assertIsNone(self.email_enrollment.inbox_handled_at)
        self.assertEqual(self.email_enrollment.status, EnrollmentStatus.REPLIED)

    @patch('apps.email_campaigns.services.campaign_replies.send_via_mailbox')
    def test_email_reply_sets_in_reply_to(self, mock_send):
        mock_send.return_value = SendResult(
            success=True,
            provider_message_id='manual-1',
            provider_thread_id='thread-1',
            mime_message_id='<manual@pana.space>',
        )
        tid = make_thread_id('email', self.email_enrollment.id)
        reply_to_campaign_thread(self.workspace.id, tid, 'Sounds great')
        mock_send.assert_called_once()
        kwargs = mock_send.call_args.kwargs
        self.assertEqual(kwargs['to'], 'lead@example.com')
        self.assertIn('In-Reply-To', kwargs['extra_headers'])
        self.assertEqual(kwargs['extra_headers']['In-Reply-To'], '<reply@example.com>')
        self.assertTrue(
            EmailSendLog.objects.filter(
                sequence_enrollment=self.email_enrollment,
                source=SendLogSource.MANUAL_REPLY,
                status=SendLogStatus.SENT,
            ).exists()
        )
        self.email_enrollment.refresh_from_db()
        # Replying must not auto-clear needs-attention / hide the thread.
        self.assertIsNone(self.email_enrollment.inbox_handled_at)

    @patch('apps.linkedin_campaigns.services.unipile_client.Unipile')
    def test_linkedin_reply_uses_existing_chat(self, mock_unipile_cls):
        client = MagicMock()
        mock_unipile_cls.return_value = client
        client.send_message.return_value = {'message_id': 'msg_out_1'}

        tid = make_thread_id('linkedin', self.li_enrollment.id)
        thread = reply_to_campaign_thread(self.workspace.id, tid, 'Thanks for replying')
        client.send_message.assert_called_once_with('chat_1', 'Thanks for replying')
        self.assertEqual(thread['channel'], 'linkedin')
        outbound = [
            m for m in thread['messages'] if m['direction'] == 'outbound'
        ]
        self.assertTrue(any('Thanks for replying' in (m.get('body_text') or '') for m in outbound))
        self.li_enrollment.refresh_from_db()
        self.assertIsNone(self.li_enrollment.inbox_handled_at)
        self.assertTrue(thread['needs_attention'])

    def test_api_list_and_retrieve(self):
        url = f'/api/v1/{self.workspace.id}/campaign-replies/'
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['count'], 2)

        tid = make_thread_id('email', self.email_enrollment.id)
        detail = self.client.get(f'{url}{tid}/')
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data['channel'], 'email')
        self.assertTrue(any(m['direction'] == 'inbound' for m in detail.data['messages']))

    @patch('apps.email_campaigns.services.campaign_replies.send_via_mailbox')
    def test_api_reply_and_mark_handled(self, mock_send):
        mock_send.return_value = SendResult(
            success=True,
            provider_message_id='m2',
            mime_message_id='<m2@pana.space>',
        )
        tid = make_thread_id('email', self.email_enrollment.id)
        base = f'/api/v1/{self.workspace.id}/campaign-replies/{tid}/'
        handled = self.client.post(f'{base}mark-handled/')
        self.assertEqual(handled.status_code, 200)
        self.assertFalse(handled.data['needs_attention'])

        # Reply alone does not mark handled — thread stays needs-attention.
        self.email_enrollment.inbox_handled_at = None
        self.email_enrollment.save(update_fields=['inbox_handled_at'])
        replied = self.client.post(f'{base}reply/', {'body': 'On it'}, format='json')
        self.assertEqual(replied.status_code, 200)
        self.assertTrue(replied.data['needs_attention'])

    def test_get_thread_detail_service(self):
        tid = make_thread_id('linkedin', self.li_enrollment.id)
        thread = get_campaign_reply_thread(self.workspace.id, tid)
        self.assertEqual(len(thread['messages']), 2)
        self.assertEqual(thread['messages'][0]['direction'], 'outbound')
        self.assertEqual(thread['messages'][1]['direction'], 'inbound')
