"""Tests for sequence reply detection + EmailReply storage."""

from datetime import date
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from apps.email_campaigns.models import (
    EmailReply,
    EmailSendLog,
    EmailSequence,
    EnrollmentStatus,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
    SendLogStatus,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
)
from apps.email_campaigns.services.gmail_adapter import find_gmail_reply
from apps.email_campaigns.services.reply_detection import (
    check_enrollment_for_reply,
    store_detected_reply,
)
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class GmailReplyMatchTests(SimpleTestCase):
    @patch('apps.email_campaigns.services.gmail_adapter.requests.get')
    def test_matches_mime_in_reply_to_not_provider_id(self, mock_get):
        """In-Reply-To uses MIME Message-ID; provider id alone must not be required."""
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.ok = True
        mock_resp.json.return_value = {
            'messages': [
                {
                    'id': 'gmail-outbound-id',
                    'snippet': 'our send',
                    'payload': {
                        'headers': [
                            {'name': 'From', 'value': 'Sales <sales@pana.space>'},
                            {'name': 'Message-ID', 'value': '<out@pana.space>'},
                        ],
                        'mimeType': 'text/plain',
                        'body': {'data': ''},
                    },
                },
                {
                    'id': 'gmail-reply-id',
                    'snippet': 'Thanks, interested!',
                    'payload': {
                        'headers': [
                            {
                                'name': 'From',
                                'value': 'Lead Person <lead@example.com>',
                            },
                            {'name': 'Message-ID', 'value': '<reply@example.com>'},
                            {'name': 'In-Reply-To', 'value': '<out@pana.space>'},
                            {'name': 'Subject', 'value': 'Re: Hello'},
                        ],
                        'mimeType': 'text/plain',
                        'body': {
                            'data': 'VGhhbmtzLCBpbnRlcmVzdGVkIQ==',  # Thanks, interested!
                        },
                    },
                },
            ]
        }
        mock_get.return_value = mock_resp

        found = find_gmail_reply(
            'token',
            thread_id='thread-1',
            our_provider_message_id='gmail-outbound-id',
            our_mime_message_id='<out@pana.space>',
            lead_email='lead@example.com',
        )
        self.assertIsNotNone(found)
        self.assertEqual(found['provider_message_id'], 'gmail-reply-id')
        self.assertIn('interested', found['body_text'].lower())

    @patch('apps.email_campaigns.services.gmail_adapter.requests.get')
    def test_from_lead_without_threading_is_not_a_reply(self, mock_get):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.ok = True
        mock_resp.json.return_value = {
            'messages': [
                {
                    'id': 'out',
                    'snippet': '',
                    'payload': {
                        'headers': [
                            {'name': 'From', 'value': 'us@pana.space'},
                            {'name': 'Message-ID', 'value': '<out@pana.space>'},
                        ],
                    },
                },
                {
                    'id': 'not-a-reply',
                    'snippet': 'Unrelated',
                    'payload': {
                        'headers': [
                            {
                                'name': 'From',
                                'value': 'Lead Person <lead@example.com>',
                            },
                            {'name': 'Subject', 'value': 'Hello'},
                        ],
                    },
                },
            ]
        }
        mock_get.return_value = mock_resp
        found = find_gmail_reply(
            'token',
            thread_id='t',
            our_provider_message_id='out',
            our_mime_message_id='<out@pana.space>',
            lead_email='lead@example.com',
        )
        self.assertIsNone(found)

    @patch('apps.email_campaigns.services.gmail_adapter.requests.get')
    def test_matches_threaded_reply_from_lead(self, mock_get):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.ok = True
        mock_resp.json.return_value = {
            'messages': [
                {
                    'id': 'out',
                    'snippet': '',
                    'payload': {
                        'headers': [
                            {'name': 'From', 'value': 'us@pana.space'},
                            {'name': 'Message-ID', 'value': '<out@pana.space>'},
                        ],
                    },
                },
                {
                    'id': 'reply',
                    'snippet': 'Yes please',
                    'payload': {
                        'headers': [
                            {
                                'name': 'From',
                                'value': 'Lead Person <lead@example.com>',
                            },
                            {'name': 'In-Reply-To', 'value': '<out@pana.space>'},
                            {'name': 'Subject', 'value': 'Re: Hello'},
                        ],
                    },
                },
            ]
        }
        mock_get.return_value = mock_resp
        found = find_gmail_reply(
            'token',
            thread_id='t',
            our_provider_message_id='out',
            our_mime_message_id='<out@pana.space>',
            lead_email='lead@example.com',
        )
        self.assertIsNotNone(found)
        self.assertEqual(found['from_email'], 'lead@example.com')


class ReplyStorageTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='reply-store@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Reply WS', slug='reply-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.mailbox = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='sales@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_reset_at=date.today(),
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Reply Seq',
            status=SequenceStatus.ACTIVE,
            sender_connection=self.mailbox,
            sender_pool=[{'mailbox_id': str(self.mailbox.id), 'weight': 1}],
        )
        self.step = SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            subject='Hello',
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
        )
        self.enrollment = SequenceEnrollment.objects.get(
            sequence=self.sequence,
            lead=self.lead,
        )
        self.enrollment.sender_connection = self.mailbox
        self.enrollment.current_step_order = 1
        self.enrollment.status = EnrollmentStatus.ACTIVE
        self.enrollment.last_sent_at = timezone.now()
        self.enrollment.save(
            update_fields=[
                'sender_connection',
                'current_step_order',
                'status',
                'last_sent_at',
            ]
        )
        self.log = EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            recipient_email='lead@example.com',
            sequence_enrollment=self.enrollment,
            sequence_step=self.step,
            mailbox_connection=self.mailbox,
            status=SendLogStatus.SENT,
            provider_message_id='gmail-out',
            provider_thread_id='thread-1',
            mime_message_id='<out@pana.space>',
            sent_at=timezone.now(),
        )

    def test_store_detected_reply_persists_body_and_stops_enrollment(self):
        reply = store_detected_reply(
            self.enrollment,
            self.log,
            {
                'provider_message_id': 'gmail-reply',
                'mime_message_id': '<reply@example.com>',
                'from_email': 'lead@example.com',
                'from_name': 'Lead',
                'subject': 'Re: Hello',
                'snippet': 'Sounds good',
                'body_text': "Sounds good, let's talk.",
                'body_html': "<p>Sounds good, let's talk.</p>",
            },
        )
        self.assertEqual(EmailReply.objects.count(), 1)
        self.assertEqual(reply.body_text, "Sounds good, let's talk.")
        self.log.refresh_from_db()
        self.enrollment.refresh_from_db()
        self.assertIsNotNone(self.log.replied_at)
        self.assertEqual(self.enrollment.status, EnrollmentStatus.REPLIED)
        self.assertIsNone(self.enrollment.next_send_at)

    @patch('apps.email_campaigns.services.reply_detection.find_gmail_reply')
    @patch('apps.email_campaigns.services.reply_detection.ensure_valid_access_token')
    def test_check_enrollment_uses_mime_and_stores_reply(self, mock_token, mock_find):
        mock_token.return_value = 'tok'
        mock_find.return_value = {
            'provider_message_id': 'gmail-reply',
            'mime_message_id': '<r@x.com>',
            'from_email': 'lead@example.com',
            'from_name': 'Lead',
            'subject': 'Re: Hello',
            'snippet': 'Yes',
            'body_text': 'Yes',
            'body_html': '',
        }
        self.assertTrue(check_enrollment_for_reply(self.enrollment))
        mock_find.assert_called_once()
        kwargs = mock_find.call_args.kwargs
        self.assertEqual(kwargs['our_mime_message_id'], '<out@pana.space>')
        self.assertEqual(EmailReply.objects.count(), 1)
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.REPLIED)

    def test_store_detected_reply_moves_completed_to_replied(self):
        self.enrollment.status = EnrollmentStatus.COMPLETED
        self.enrollment.next_send_at = None
        self.enrollment.save(update_fields=['status', 'next_send_at'])

        store_detected_reply(
            self.enrollment,
            self.log,
            {
                'provider_message_id': 'gmail-reply-completed',
                'mime_message_id': '<reply2@example.com>',
                'from_email': 'lead@example.com',
                'from_name': 'Lead',
                'subject': 'Re: Hello',
                'snippet': 'Interested',
                'body_text': 'Interested',
                'body_html': '',
            },
        )
        self.enrollment.refresh_from_db()
        self.log.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.REPLIED)
        self.assertIsNotNone(self.log.replied_at)

    @patch('apps.email_campaigns.services.reply_detection.find_gmail_reply')
    @patch('apps.email_campaigns.services.reply_detection.ensure_valid_access_token')
    def test_check_enrollment_detects_reply_after_sequence_completed(
        self, mock_token, mock_find
    ):
        """One-step sequences complete immediately; replies must still be tracked."""
        self.enrollment.status = EnrollmentStatus.COMPLETED
        self.enrollment.next_send_at = None
        self.enrollment.last_sent_at = timezone.now()
        self.enrollment.save(
            update_fields=['status', 'next_send_at', 'last_sent_at']
        )
        mock_token.return_value = 'tok'
        mock_find.return_value = {
            'provider_message_id': 'gmail-reply',
            'mime_message_id': '<r@x.com>',
            'from_email': 'lead@example.com',
            'from_name': 'Lead',
            'subject': 'Re: Hello',
            'snippet': 'Yes',
            'body_text': 'Yes',
            'body_html': '',
        }
        self.assertTrue(check_enrollment_for_reply(self.enrollment))
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.REPLIED)

    def test_check_enrollment_skips_stale_completed(self):
        self.enrollment.status = EnrollmentStatus.COMPLETED
        self.enrollment.last_sent_at = timezone.now() - timezone.timedelta(days=30)
        self.enrollment.save(update_fields=['status', 'last_sent_at'])
        self.assertFalse(check_enrollment_for_reply(self.enrollment))

    @patch('apps.email_campaigns.services.reply_detection.find_gmail_reply')
    @patch('apps.email_campaigns.services.reply_detection.ensure_valid_access_token')
    def test_check_enrollment_detects_follow_up_reply_after_replied(
        self, mock_token, mock_find
    ):
        """First reply marks REPLIED; later replies in the same thread must still save."""
        store_detected_reply(
            self.enrollment,
            self.log,
            {
                'provider_message_id': 'gmail-reply-1',
                'mime_message_id': '<r1@example.com>',
                'from_email': 'lead@example.com',
                'from_name': 'Lead',
                'subject': 'Re: Hello',
                'snippet': 'First',
                'body_text': 'First reply',
                'body_html': '',
            },
        )
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.REPLIED)
        self.assertEqual(EmailReply.objects.count(), 1)

        mock_token.return_value = 'tok'
        mock_find.return_value = {
            'provider_message_id': 'gmail-reply-2',
            'mime_message_id': '<r2@example.com>',
            'from_email': 'lead@example.com',
            'from_name': 'Lead',
            'subject': 'Re: Hello',
            'snippet': 'Second',
            'body_text': 'Second reply',
            'body_html': '',
        }
        self.assertTrue(check_enrollment_for_reply(self.enrollment))
        self.assertEqual(EmailReply.objects.count(), 2)
        kwargs = mock_find.call_args.kwargs
        self.assertIn('gmail-reply-1', kwargs['exclude_provider_message_ids'])
        self.assertIn('<r1@example.com>', kwargs['related_mime_message_ids'])
        self.assertIn('<out@pana.space>', kwargs['related_mime_message_ids'])
