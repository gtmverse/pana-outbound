"""Tests for hard-bounce classification and enrollment stop."""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.email_campaigns.models import (
    EmailSendLog,
    EmailSequence,
    EmailUnsubscribe,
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
    UnsubscribeSource,
)
from apps.email_campaigns.services.bounce_classify import classify_bounce_headers
from apps.email_campaigns.services.bounce_detection import (
    check_enrollment_for_bounce,
    mark_enrollment_bounced,
)
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class BounceClassifyTests(TestCase):
    def test_hard_bounce_from_mailer_daemon(self):
        kind = classify_bounce_headers(
            from_header='MAILER-DAEMON@example.com',
            subject='Undelivered Mail Returned to Sender',
            body_snippet='550 5.1.1 User unknown',
        )
        self.assertEqual(kind, 'hard')

    def test_soft_bounce_mailbox_full(self):
        kind = classify_bounce_headers(
            from_header='Mail Delivery System <mailer-daemon@example.com>',
            subject='Delivery Status Notification (Delay)',
            body_snippet='Mailbox full — try again later. 4.2.2',
        )
        self.assertEqual(kind, 'soft')

    def test_normal_reply_not_bounce(self):
        kind = classify_bounce_headers(
            from_header='lead@example.com',
            subject='Re: Quick question',
            body_snippet='Thanks for reaching out',
        )
        self.assertIsNone(kind)


class BounceEnrollmentTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='bounce@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Bounce WS', slug='bounce-ws')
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
            auth_type=MailboxAuthType.OAUTH2,
            email_address='sales@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            is_default=True,
            credentials={'access_token': 't', 'refresh_token': 'r'},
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

    def test_hard_bounce_stops_enrollment_and_suppresses(self):
        log = EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            sequence_enrollment=self.enrollment,
            status=SendLogStatus.SENT,
            source=SendLogSource.SEQUENCE,
            recipient_email='lead@example.com',
            mime_message_id='<out-1@pana.space>',
            provider_thread_id='thread-1',
            sent_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        mark_enrollment_bounced(self.enrollment, log, bounce_type='hard')
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.BOUNCED)
        self.assertIsNone(self.enrollment.next_send_at)
        log.refresh_from_db()
        self.assertIsNotNone(log.bounced_at)
        self.assertEqual(log.bounce_type, 'hard')
        self.assertTrue(
            EmailUnsubscribe.objects.filter(
                workspace=self.workspace,
                email='lead@example.com',
                source=UnsubscribeSource.BOUNCE,
            ).exists()
        )

    def test_soft_bounce_does_not_stop(self):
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
        mark_enrollment_bounced(self.enrollment, log, bounce_type='soft')
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.ACTIVE)
        log.refresh_from_db()
        self.assertEqual(log.bounce_type, 'soft')
        self.assertFalse(
            EmailUnsubscribe.objects.filter(
                workspace=self.workspace,
                email='lead@example.com',
            ).exists()
        )

    def test_gmail_bounce_check_stops(self):
        EmailSendLog.objects.create(
            workspace=self.workspace,
            lead=self.lead,
            sequence_enrollment=self.enrollment,
            status=SendLogStatus.SENT,
            source=SendLogSource.SEQUENCE,
            recipient_email='lead@example.com',
            mime_message_id='<out-1@pana.space>',
            provider_message_id='msg-1',
            provider_thread_id='thread-1',
            sent_at=datetime.now(timezone.utc) - timedelta(hours=1),
        )
        with (
            patch(
                'apps.email_campaigns.services.bounce_detection.ensure_valid_access_token',
                return_value='token',
            ),
            patch(
                'apps.email_campaigns.services.bounce_detection.gmail_thread_has_bounce',
                return_value='hard',
            ),
        ):
            stopped = check_enrollment_for_bounce(self.enrollment)
        self.assertTrue(stopped)
        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, EnrollmentStatus.BOUNCED)
