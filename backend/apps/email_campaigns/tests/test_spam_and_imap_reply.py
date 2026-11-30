"""Tests for sequence spam scoring and IMAP reply matching."""

from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.email_campaigns.models import (
    EmailReply,
    EmailSendLog,
    EmailSequence,
    EnrollmentStatus,
    MailboxAuthType,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
    SendLogSource,
    SendLogStatus,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
)
from apps.email_campaigns.services.imap_adapter import (
    _message_matches_reply,
    normalize_message_id,
)
from apps.email_campaigns.services.reply_detection import (
    check_enrollment_for_reply,
    mark_enrollment_replied,
)
from apps.email_campaigns.services.spam_check import score_email_spam_risk
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SpamCheckTests(TestCase):
    def test_clean_copy_is_low_risk(self):
        result = score_email_spam_risk(
            subject='Quick note about your event booth',
            body_html='<p>Hi {first_name}, thanks for stopping by our booth.</p>',
        )
        self.assertEqual(result['level'], 'low')
        self.assertLess(result['score'], 30)

    def test_spammy_copy_is_high_risk(self):
        result = score_email_spam_risk(
            subject='FREE MONEY!!! BUY NOW',
            body_html=(
                '<p>CLICK HERE to double your income $$$. '
                "This isn't a scam. Limited time!!! "
                '<a href="https://bit.ly/abc">link</a></p>'
            ),
        )
        self.assertEqual(result['level'], 'high')
        self.assertGreaterEqual(result['score'], 60)
        codes = {i['code'] for i in result['issues']}
        self.assertTrue(
            {'subject_all_caps', 'url_shortener', 'trigger_phrase'} & codes
        )


class ImapMatchTests(TestCase):
    def test_normalize_message_id(self):
        self.assertEqual(normalize_message_id('abc@pana.space'), '<abc@pana.space>')
        self.assertEqual(normalize_message_id('<abc@pana.space>'), '<abc@pana.space>')

    def test_threaded_reply_from_lead_matches(self):
        msg = EmailMessage()
        msg['From'] = 'Lead Person <lead@example.com>'
        msg['In-Reply-To'] = '<out-1@pana.space>'
        msg['Subject'] = 'Re: Hello'
        self.assertTrue(
            _message_matches_reply(
                msg,
                our_message_id='out-1@pana.space',
                lead_email='lead@example.com',
            )
        )

    def test_ooo_does_not_match(self):
        msg = EmailMessage()
        msg['From'] = 'lead@example.com'
        msg['In-Reply-To'] = '<out-1@pana.space>'
        msg['Auto-Submitted'] = 'auto-replied'
        msg['Subject'] = 'Out of Office'
        self.assertFalse(
            _message_matches_reply(
                msg,
                our_message_id='<out-1@pana.space>',
                lead_email='lead@example.com',
            )
        )

    def test_unrelated_from_does_not_match(self):
        msg = EmailMessage()
        msg['From'] = 'other@example.com'
        msg['In-Reply-To'] = '<out-1@pana.space>'
        self.assertFalse(
            _message_matches_reply(
                msg,
                our_message_id='<out-1@pana.space>',
                lead_email='lead@example.com',
            )
        )


class SmtpReplyDetectionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='smtp-reply@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='SMTP Reply', slug='smtp-reply')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.mailbox = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.SMTP,
            auth_type=MailboxAuthType.SMTP,
            email_address='sales@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=True,
            config={
                'preset': 'custom',
                'host': 'smtp.example.com',
                'port': 587,
                'encryption': 'starttls',
                'username': 'sales@example.com',
                'from_email': 'sales@example.com',
                'imap_enabled': True,
                'imap_host': 'imap.example.com',
                'imap_port': 993,
                'imap_encryption': 'ssl',
                'imap_username': 'sales@example.com',
            },
            credentials={'password': 'secret'},
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Nurture',
            status=SequenceStatus.ACTIVE,
            created_by=self.user,
        )
        SequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            subject='Hi',
            body_html='<p>Hello</p>',
            delay_days=0,
        )
        person = Person.objects.create(
            primary_email='lead@example.com',
            full_name='Lead',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email='lead@example.com',
            first_name='Lead',
            source='manual',
            captured_by=self.user,
            consent_given=True,
        )
        self.enrollment = SequenceEnrollment.objects.get(
            sequence=self.sequence,
            lead=self.lead,
        )
        self.enrollment.status = EnrollmentStatus.ACTIVE
        self.enrollment.sender_connection = self.mailbox
        self.enrollment.current_step_order = 1
        self.enrollment.save(
            update_fields=['status', 'sender_connection', 'current_step_order']
        )

    def test_mark_enrollment_replied_stops_sequence(self):
        log = EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            sequence_enrollment=self.enrollment,
            status=SendLogStatus.SENT,
            source=SendLogSource.SEQUENCE,
            recipient_email='lead@example.com',
            mime_message_id='<out-1@pana.space>',
            sent_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        mark_enrollment_replied(self.enrollment, log)
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.REPLIED)
        self.assertIsNone(self.enrollment.next_send_at)
        log.refresh_from_db()
        self.assertIsNotNone(log.replied_at)

    def test_smtp_reply_check_uses_imap(self):
        log = EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            sequence_enrollment=self.enrollment,
            status=SendLogStatus.SENT,
            source=SendLogSource.SEQUENCE,
            recipient_email='lead@example.com',
            mime_message_id='<out-1@pana.space>',
            sent_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        with patch(
            'apps.email_campaigns.services.imap_adapter.imap_find_reply',
            return_value={
                'provider_message_id': 'imap-1',
                'mime_message_id': '<reply@example.com>',
                'from_email': 'lead@example.com',
                'from_name': 'Lead',
                'subject': 'Re: Hi',
                'snippet': 'Yes',
                'body_text': 'Yes',
                'body_html': '',
            },
        ) as mock_imap:
            stopped = check_enrollment_for_reply(self.enrollment)
        self.assertTrue(stopped)
        mock_imap.assert_called_once()
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.REPLIED)
        log.refresh_from_db()
        self.assertIsNotNone(log.replied_at)
        self.assertEqual(EmailReply.objects.filter(send_log=log).count(), 1)

    def test_smtp_without_imap_skips(self):
        self.mailbox.config = {
            **self.mailbox.config,
            'imap_enabled': False,
            'imap_host': '',
        }
        self.mailbox.save(update_fields=['config'])
        EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            sequence_enrollment=self.enrollment,
            status=SendLogStatus.SENT,
            source=SendLogSource.SEQUENCE,
            recipient_email='lead@example.com',
            mime_message_id='<out-1@pana.space>',
            sent_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        self.assertFalse(check_enrollment_for_reply(self.enrollment))
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.ACTIVE)


class SpamCheckApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='spam-api@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Spam API', slug='spam-api')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Seq',
            status=SequenceStatus.DRAFT,
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_preview_spam_check(self):
        url = (
            f'/api/v1/{self.workspace.id}/email-sequences/'
            f'{self.sequence.id}/preview-spam-check/'
        )
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            resp = self.client.post(
                url,
                {
                    'subject': 'FREE MONEY!!!',
                    'body_html': '<p>Buy now click here $$$</p>',
                },
                format='json',
            )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn('score', resp.data)
        self.assertIn('level', resp.data)
        self.assertGreaterEqual(resp.data['score'], 30)
