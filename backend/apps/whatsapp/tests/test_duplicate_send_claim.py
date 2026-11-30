"""One message per log row, even when two senders arrive together.

Found live: a reminder reached the recipient twice while the log recorded a
single send. Two runners both read the row at QUEUED — the status the row sits
at for the whole of the Meta call — and both went ahead. The log is one row
under a unique constraint, so the second send overwrote the first's message id
and every dashboard reported one message.

The status check is a read; claiming is the decision.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.tasks import claim_for_send, send_pre_event_reminder_task
from apps.workspaces.models.workspace import Workspace

PHONE = '919000012345'


class ClaimForSendTest(TestCase):
    """The claim itself: exactly one caller can win."""

    def setUp(self):
        self.log = WhatsAppMessageLog.objects.create(
            recipient_phone=PHONE, template_name='pre_event_reminder',
            status=WhatsAppMessageLog.MessageStatus.QUEUED,
        )

    def test_the_first_caller_wins(self):
        self.assertTrue(claim_for_send(self.log))

    def test_the_second_caller_is_turned_away(self):
        first = WhatsAppMessageLog.objects.get(pk=self.log.pk)
        second = WhatsAppMessageLog.objects.get(pk=self.log.pk)

        self.assertTrue(claim_for_send(first))
        # `second` still holds the row as it looked before the claim — which is
        # exactly the situation the duplicate came from.
        self.assertFalse(claim_for_send(second))

    def test_claiming_marks_the_row_so_others_can_see_it(self):
        claim_for_send(self.log)
        self.log.refresh_from_db()
        self.assertEqual(
            self.log.status, WhatsAppMessageLog.MessageStatus.SENDING,
        )

    def test_a_row_already_sent_cannot_be_claimed(self):
        self.log.status = WhatsAppMessageLog.MessageStatus.SENT
        self.log.save(update_fields=['status'])
        self.assertFalse(claim_for_send(self.log))

    def test_a_delivered_row_cannot_be_claimed(self):
        self.log.status = WhatsAppMessageLog.MessageStatus.DELIVERED
        self.log.save(update_fields=['status'])
        self.assertFalse(claim_for_send(self.log))


class DuplicateReminderTest(TestCase):
    """The whole task, run twice, must reach Meta once."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='dupe@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='Dupe WS', owner=self.user, is_whatsapp_enabled=True,
        )
        starts_at = timezone.now() + timedelta(days=2)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Dupe Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=starts_at.date(), end_time=starts_at.time(),
            timezone='UTC', status='active',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='D', primary_phone=PHONE),
            first_name='D', phone=PHONE, whatsapp_phone=PHONE, source='manual',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Dupe C',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='pre_event_reminder',
            delay_anchor='before_event_start', delay_hours=2,
        )

    def test_running_the_task_twice_sends_one_message(self):
        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            send.return_value = {'messages': [{'id': 'wamid.ONCE'}]}
            send_pre_event_reminder_task(self.lead.id, self.campaign.id)
            send_pre_event_reminder_task(self.lead.id, self.campaign.id)

        self.assertEqual(
            send.call_count, 1,
            'the reminder went to Meta twice — the recipient gets it twice '
            'while the log records one send',
        )

    def test_the_second_run_says_why_it_stopped(self):
        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            send.return_value = {'messages': [{'id': 'wamid.ONCE'}]}
            send_pre_event_reminder_task(self.lead.id, self.campaign.id)
            result = send_pre_event_reminder_task(self.lead.id, self.campaign.id)

        self.assertIn('lready', str(result))

    def test_only_one_log_row_exists(self):
        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            send.return_value = {'messages': [{'id': 'wamid.ONCE'}]}
            send_pre_event_reminder_task(self.lead.id, self.campaign.id)
            send_pre_event_reminder_task(self.lead.id, self.campaign.id)

        self.assertEqual(
            WhatsAppMessageLog.objects.filter(
                recipient_phone__contains='9000012345',
                template_name='pre_event_reminder',
            ).count(),
            1,
        )

    def test_a_failed_send_can_still_be_retried(self):
        """Claiming must not strand a message that genuinely failed."""
        log = WhatsAppMessageLog.objects.create(
            event=self.event, campaign=self.campaign,
            recipient_phone=PHONE, template_name='pre_event_reminder',
            status=WhatsAppMessageLog.MessageStatus.FAILED,
            error_message='Meta was down',
        )

        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            send.return_value = {'messages': [{'id': 'wamid.RETRY'}]}
            send_pre_event_reminder_task(self.lead.id, self.campaign.id)

        self.assertEqual(send.call_count, 1)
        log.refresh_from_db()
        self.assertIsNone(log.error_message)
