"""A sequence that never reached anybody must stop calling itself completed.

Steps are dispatched with .delay() and the enrolment advances in the same tick,
before the send has been attempted. Nothing downstream then knew a send had
failed: the sequence walked to the end and reported 'completed' — for a person
who received nothing at all. That is the number an organiser reads to decide the
campaign worked.

Counted, not halted. One failed reminder should not cancel a thank-you that
would still have reached them; the invitation stays the exception, because there
the person is left waiting on an RSVP to a message that never arrived.
"""

from datetime import timedelta
from unittest.mock import patch

import requests
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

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
from apps.whatsapp.services.campaign_enrollment import (
    record_failed_send_on_enrollment,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '919000000301'


class FailedSendAccountingTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='acct@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Acct WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Acct Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='A', primary_phone=PHONE),
            first_name='A', phone=PHONE, source='form',
        )
        self.enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead, status='active',
        )

    def _log(self, template='pre_event_reminder', phone=PHONE, campaign=True):
        return WhatsAppMessageLog.objects.create(
            event=self.event,
            campaign=self.campaign if campaign else None,
            recipient_phone=phone, template_name=template, status='failed',
        )

    def test_a_failed_send_is_counted(self):
        self.assertTrue(record_failed_send_on_enrollment(self._log()))

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.failed_send_count, 1)

    def test_each_failure_counts_separately(self):
        record_failed_send_on_enrollment(self._log('pre_event_reminder'))
        record_failed_send_on_enrollment(self._log('post_event_thank_you'))

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.failed_send_count, 2)

    def test_counting_does_not_halt_the_sequence(self):
        # The deliberate choice: a failed reminder must not cancel a thank-you
        # that would still reach them.
        record_failed_send_on_enrollment(self._log())

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, 'active')

    def test_a_number_stored_with_a_plus_still_matches(self):
        self.lead.phone = f'+{PHONE}'
        self.lead.save(update_fields=['phone'])

        self.assertTrue(record_failed_send_on_enrollment(self._log()))

    def test_a_whatsapp_only_number_still_matches(self):
        self.lead.phone = ''
        self.lead.whatsapp_phone = PHONE
        self.lead.save(update_fields=['phone', 'whatsapp_phone'])

        self.assertTrue(record_failed_send_on_enrollment(self._log()))

    def test_a_send_outside_any_campaign_counts_nothing(self):
        # The event-level sweeps have no enrolment to charge it to.
        self.assertFalse(record_failed_send_on_enrollment(self._log(campaign=False)))

    def test_an_unknown_number_counts_nothing(self):
        self.assertFalse(
            record_failed_send_on_enrollment(self._log(phone='919000009999'))
        )


class CompletedHonestyTest(TestCase):
    """The analytics split — what an organiser actually reads."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='honest@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Honest WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Honest Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation',
        )

    def _completed(self, tag, failures):
        phone = f'91900000{tag:04d}'
        lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name=str(tag), primary_phone=phone),
            first_name=str(tag), phone=phone, source='form',
        )
        return WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead,
            status='completed', failed_send_count=failures,
        )

    def _pipeline(self):
        resp = self.client.get(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/'
            f'{self.campaign.id}/analytics/'
        )
        self.assertEqual(resp.status_code, 200)
        return resp.data['pipeline']

    def test_the_split_separates_reached_from_not_reached(self):
        for i in range(7):
            self._completed(i, failures=0)
        for i in range(7, 10):
            self._completed(i, failures=1)

        pipeline = self._pipeline()
        self.assertEqual(pipeline['completed'], 10)
        self.assertEqual(pipeline['completed_delivered'], 7)
        self.assertEqual(pipeline['completed_with_failures'], 3)

    def test_a_clean_campaign_reports_no_failures(self):
        for i in range(4):
            self._completed(i, failures=0)

        pipeline = self._pipeline()
        self.assertEqual(pipeline['completed_delivered'], 4)
        self.assertEqual(pipeline['completed_with_failures'], 0)

    def test_completed_is_still_reported_whole(self):
        # Existing clients read `completed`; it must not shift under them.
        self._completed(1, failures=0)
        self._completed(2, failures=2)

        self.assertEqual(self._pipeline()['completed'], 2)


class SendPathAccountingTest(TestCase):
    """Meta rejecting a send outright never reaches the status webhook."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='sendacct@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='SendAcct WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='SA Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='form_submitted', status='active',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='S', primary_phone=PHONE),
            first_name='S', phone=PHONE, source='form',
        )
        self.enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead, status='active',
        )

    def test_a_rejected_send_is_counted_against_the_enrollment(self):
        from apps.whatsapp.services.meta_api import send_whatsapp_message

        log = WhatsAppMessageLog.objects.create(
            event=self.event, campaign=self.campaign, recipient_phone=PHONE,
            template_name='pre_event_reminder', status='queued',
        )
        response = requests.Response()
        response.status_code = 400
        response._content = b'{"error": {"code": 131008, "message": "Required parameter missing"}}'
        error = requests.exceptions.HTTPError(response=response)

        with patch('apps.whatsapp.services.meta_api.requests.post') as post:
            post.return_value.raise_for_status.side_effect = error
            with self.assertRaises(requests.exceptions.RequestException):
                send_whatsapp_message(
                    template_name='pre_event_reminder',
                    recipient_phone=PHONE,
                    event_id=self.event.id,
                    log_entry=log,
                )

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.failed_send_count, 1)

    def test_a_successful_send_counts_nothing(self):
        from apps.whatsapp.services.meta_api import send_whatsapp_message

        log = WhatsAppMessageLog.objects.create(
            event=self.event, campaign=self.campaign, recipient_phone=PHONE,
            template_name='pre_event_reminder', status='queued',
        )
        with patch('apps.whatsapp.services.meta_api.requests.post') as post:
            post.return_value.json.return_value = {'messages': [{'id': 'wamid.OK'}]}
            post.return_value.raise_for_status.return_value = None
            send_whatsapp_message(
                template_name='pre_event_reminder',
                recipient_phone=PHONE,
                event_id=self.event.id,
                log_entry=log,
            )

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.failed_send_count, 0)


class WebhookAccountingTest(TestCase):
    """A failure Meta reports asynchronously counts the same way."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='whacct@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='WhAcct WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='WA Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='form_submitted', status='active',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='W', primary_phone=PHONE),
            first_name='W', phone=PHONE, source='form',
        )
        self.enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.lead, status='active',
        )
        WhatsAppMessageLog.objects.create(
            event=self.event, campaign=self.campaign, recipient_phone=PHONE,
            template_name='pre_event_reminder',
            message_id='wamid.ACCT', status='sent',
        )

    def test_a_failed_status_callback_is_counted(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        process_webhook_payload({
            'entry': [{'changes': [{'value': {'statuses': [{
                'id': 'wamid.ACCT', 'status': 'failed',
                'errors': [{'code': 131008, 'message': 'Bad parameter'}],
            }]}}]}],
        })

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.failed_send_count, 1)

    def test_a_delivered_callback_counts_nothing(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        process_webhook_payload({
            'entry': [{'changes': [{'value': {'statuses': [{
                'id': 'wamid.ACCT', 'status': 'delivered',
            }]}}]}],
        })

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.failed_send_count, 0)
