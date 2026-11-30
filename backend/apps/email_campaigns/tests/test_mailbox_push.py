"""Tests for Gmail/Outlook mailbox push helpers."""

from __future__ import annotations

import base64
import json
from datetime import date, timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.email_campaigns.models import (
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
from apps.email_campaigns.services.mailbox_push import (
    handle_gmail_pubsub_push,
    handle_outlook_notifications,
    start_gmail_watch,
    sync_mailbox_for_replies,
    verify_webhook_token,
    webhook_url_for,
)
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(
    API_BASE_URL='https://api.example.com',
    MAILBOX_WEBHOOK_SECRET='secret',
    GMAIL_PUBSUB_TOPIC='projects/demo/topics/gmail-push',
    OUTLOOK_WEBHOOK_CLIENT_STATE='client-state',
)
class MailboxPushHelpersTests(TestCase):
    def test_webhook_url_includes_token(self):
        url = webhook_url_for('gmail')
        self.assertTrue(
            url.startswith('https://api.example.com/api/v1/webhooks/mailbox/gmail/')
        )
        self.assertIn('token=secret', url)

    def test_verify_webhook_token(self):
        self.assertTrue(verify_webhook_token('secret'))
        self.assertFalse(verify_webhook_token('wrong'))


@override_settings(
    API_BASE_URL='https://api.example.com',
    GMAIL_PUBSUB_TOPIC='projects/demo/topics/gmail-push',
    MAILBOX_WEBHOOK_SECRET='',
    OUTLOOK_WEBHOOK_CLIENT_STATE='client-state',
)
class MailboxPushFlowTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='mailbox-push@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Push WS', slug='push-ws')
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
            email_address='sender@pana.space',
            status=MailboxConnectionStatus.CONNECTED,
            credentials={'access_token': 'tok', 'refresh_token': 'ref'},
            daily_send_reset_at=date.today(),
            config={},
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Push Seq',
            status=SequenceStatus.ACTIVE,
            sender_connection=self.mailbox,
        )
        SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            subject='Hello',
            body_html='<p>Hi</p>',
            delay_days=0,
            delay_hours=0,
        )
        person = Person.objects.create(
            primary_email='lead-push@example.com',
            full_name='Lead Push',
        )
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email='lead-push@example.com',
            first_name='Lead',
            last_name='Push',
            source='manual',
        )
        self.enrollment = SequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=lead,
            status=EnrollmentStatus.ACTIVE,
            sender_connection=self.mailbox,
            last_sent_at=timezone.now(),
        )
        EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=lead,
            recipient_email=lead.email,
            sequence_enrollment=self.enrollment,
            mailbox_connection=self.mailbox,
            status=SendLogStatus.SENT,
            provider_message_id='gmail-out',
            provider_thread_id='thread-1',
            mime_message_id='<out@pana.space>',
            sent_at=timezone.now(),
        )

    @patch('apps.email_campaigns.services.mailbox_push.ensure_valid_access_token')
    @patch('apps.email_campaigns.services.mailbox_push.requests.post')
    def test_start_gmail_watch_stores_config(self, mock_post, mock_token):
        mock_token.return_value = 'access'
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.ok = True
        mock_resp.json.return_value = {
            'historyId': '999',
            'expiration': str(
                int((timezone.now() + timedelta(days=6)).timestamp() * 1000)
            ),
        }
        mock_post.return_value = mock_resp

        result = start_gmail_watch(self.mailbox)
        self.assertEqual(result['status'], 'ok')
        self.mailbox.refresh_from_db()
        push = self.mailbox.config['mailbox_push']
        self.assertEqual(push['history_id'], '999')
        self.assertEqual(push['topic'], 'projects/demo/topics/gmail-push')

    @patch('apps.email_campaigns.services.mailbox_push.check_enrollment_for_reply')
    def test_gmail_pubsub_triggers_sync(self, mock_check):
        mock_check.return_value = True
        payload = {
            'emailAddress': 'sender@pana.space',
            'historyId': '12345',
        }
        body = {
            'message': {
                'data': base64.b64encode(json.dumps(payload).encode('utf-8')).decode(
                    'ascii'
                ),
            }
        }
        result = handle_gmail_pubsub_push(body)
        self.assertEqual(result['status'], 'processed')
        self.assertGreaterEqual(result['checked'], 1)
        self.assertEqual(result['found'], 1)
        mock_check.assert_called()

    @patch('apps.email_campaigns.services.mailbox_push.check_enrollment_for_reply')
    def test_outlook_notification_triggers_sync(self, mock_check):
        mock_check.return_value = False
        self.mailbox.provider = MailboxProvider.OUTLOOK
        self.mailbox.email_address = 'outlook@pana.space'
        self.mailbox.config = {
            'mailbox_push': {'subscription_id': 'sub-1', 'provider': 'outlook'}
        }
        self.mailbox.save(update_fields=['provider', 'email_address', 'config'])

        body = {
            'value': [
                {
                    'subscriptionId': 'sub-1',
                    'clientState': 'client-state',
                    'changeType': 'created',
                }
            ]
        }
        result = handle_outlook_notifications(body)
        self.assertEqual(result['status'], 'processed')
        self.assertEqual(result['mailboxes'], 1)
        mock_check.assert_called()

    @patch('apps.email_campaigns.services.mailbox_push.check_enrollment_for_reply')
    def test_sync_mailbox_for_replies_checks_enrollment(self, mock_check):
        mock_check.return_value = False
        result = sync_mailbox_for_replies(self.mailbox)
        self.assertEqual(result['checked'], 1)
        mock_check.assert_called_once()
