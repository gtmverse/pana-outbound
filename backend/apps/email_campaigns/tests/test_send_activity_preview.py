"""Send-activity rows carry the email body as this lead received it."""

from __future__ import annotations

from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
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
from apps.email_campaigns.services.analytics import (
    list_sequence_recently_sent,
    list_sequence_upcoming_sends,
)
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace

User = get_user_model()

BODY = '<p>Hello {lead_name}, thanks for your interest in {company_name} via {lead_source}. {sender_name}</p>'


class SendActivityPreviewTests(TestCase):
    def setUp(self):
        user = User.objects.create_user(email='preview@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Pana', slug='pana-preview')
        mailbox = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=user,
            provider=MailboxProvider.GMAIL,
            email_address='sender@pana.space',
            display_name='Yash Jadhav',
            status=MailboxConnectionStatus.CONNECTED,
            credentials={},
            daily_send_reset_at=date.today(),
            config={},
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Outreach',
            status=SequenceStatus.ACTIVE,
            sender_connection=mailbox,
        )
        step1 = SequenceStep.objects.create(
            sequence=self.sequence, step_order=1, subject='Hi {lead_name}', body_html=BODY,
            delay_days=0, delay_hours=0,
        )
        SequenceStep.objects.create(
            sequence=self.sequence, step_order=2, subject='Follow up', body_html=BODY,
            delay_days=1, delay_hours=0,
        )
        person = Person.objects.create(primary_email='mathi@example.com', full_name='Mathi Ganesh')
        lead = Lead.objects.create(
            workspace=self.workspace, person=person, email='mathi@example.com',
            first_name='Mathi', last_name='Ganesh', source='manual',
        )
        enrollment = SequenceEnrollment.objects.create(
            sequence=self.sequence, lead=lead, status=EnrollmentStatus.ACTIVE,
            sender_connection=mailbox, current_step_order=2,
            next_send_at=timezone.now() + timedelta(days=1),
        )
        EmailSendLog.objects.create(
            workspace=self.workspace, lead=lead, recipient_email=lead.email,
            sequence_enrollment=enrollment, sequence_step=step1, mailbox_connection=mailbox,
            status=SendLogStatus.SENT, sent_at=timezone.now(),
        )

    def assert_rendered(self, body):
        self.assertIn('Hello Mathi Ganesh', body)
        self.assertIn('interest in Pana', body)
        self.assertIn('Yash Jadhav', body)
        self.assertNotIn('{', body)

    def test_recent_send_has_rendered_body(self):
        row = list_sequence_recently_sent(self.sequence)['results'][0]
        self.assert_rendered(row['body_html'])

    def test_upcoming_send_has_rendered_body(self):
        row = list_sequence_upcoming_sends(self.sequence)['results'][0]
        self.assertEqual(row['step_order'], 2)
        self.assert_rendered(row['body_html'])
