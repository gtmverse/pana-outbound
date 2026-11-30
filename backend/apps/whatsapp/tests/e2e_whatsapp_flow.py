"""One continuous journey through the WhatsApp system, end to end.

Every other test file isolates one defect. This one walks a single attendee the
whole way — public form submit, enrolment, scheduling, send, delivery receipts,
a postponed event, and finally STOP — through the real code path, so the parts
are checked against each other rather than only against their own tests.

The only thing mocked is `requests.post` inside meta_api: the single point where
the process would otherwise talk to Meta. Everything upstream and downstream of
that line is the production path, including Celery, which runs inline here
because local settings put it in eager mode.

Named e2e_ rather than test_ so it does not run in the normal suite. Run it with:

    pytest apps/whatsapp/tests/e2e_whatsapp_flow.py \
        --override-ini "python_files=e2e_*.py"
"""

import logging
from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.forms.models import Form, FormModule
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.services.opt_out import is_suppressed
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE_FIELD = 'f_phone'
ATTENDEE = '919876500123'


def meta_ok(message_id):
    """The shape meta_api reads out of a successful Meta response."""
    response = MagicMock()
    response.json.return_value = {'messages': [{'id': message_id}]}
    response.raise_for_status.return_value = None
    return response


@override_settings(RATELIMIT_ENABLE=False)
class WhatsAppEndToEndTest(TestCase):

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='e2e@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='E2E WS', owner=self.user, is_whatsapp_enabled=True,
        )
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner', is_active=True,
        )

        self.starts_at = timezone.now() + timedelta(days=30)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='E2E Conference',
            start_date=self.starts_at.date(), start_time=self.starts_at.time(),
            end_date=self.starts_at.date(),
            end_time=(self.starts_at + timedelta(hours=3)).time(),
            timezone='UTC', status='active',
        )

        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='E2E Journey',
            trigger_type='form_submitted', status='active',
        )
        # Confirmation right away, reminder anchored to the event, thank-you after it.
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation',
            delay_anchor='previous_step', delay_minutes=0,
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=2,
            template_type='pre_event_reminder',
            delay_anchor='before_event_start', delay_hours=2,
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=3,
            template_type='post_event_thank_you',
            delay_anchor='after_event_end', delay_hours=2,
        )

        self.form = Form.objects.create(
            workspace=self.workspace, name='Register', module=FormModule.LEADS,
            fields=[{'id': PHONE_FIELD, 'type': 'phone', 'label': 'Phone'}],
            lead_mapping={PHONE_FIELD: 'phone'}, status='published',
            settings={
                'default_event_id': str(self.event.id),
                'auto_convert_to_lead': True,
            },
        )

    # ── helpers ───────────────────────────────────────────────────────────

    def _submit_form(self, ticked=True):
        data = {PHONE_FIELD: ATTENDEE}
        if ticked:
            data[f'{PHONE_FIELD}__whatsapp'] = True
        return self.client.post(
            f'/api/public/forms/{self.form.id}/submit/',
            {'data': data, 'event_id': str(self.event.id)}, format='json',
        )

    def _enrollment(self):
        return WhatsAppCampaignEnrollment.objects.filter(
            campaign=self.campaign,
        ).first()

    def _tick(self, message_id='wamid.E2E1'):
        """One scheduler pass, with Meta mocked at the HTTP boundary."""
        from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

        with patch(
            'apps.whatsapp.services.meta_api.requests.post',
            return_value=meta_ok(message_id),
        ) as post:
            process_whatsapp_campaign_enrollments()
        return post

    def _status_payload(self, message_id, status):
        return {'entry': [{'changes': [{'value': {
            'statuses': [{'id': message_id, 'status': status}],
        }}]}]}

    def _text_payload(self, body, sender=ATTENDEE):
        return {'entry': [{'changes': [{'value': {
            'messages': [{
                'from': sender, 'type': 'text', 'text': {'body': body},
            }],
        }}]}]}

    # ── the journey ───────────────────────────────────────────────────────

    def test_the_whole_journey(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        # ── 1. the event knows when it is ──────────────────────────────
        self.event.refresh_from_db()
        self.assertIsNotNone(
            self.event.start_datetime,
            'start_datetime was never derived — the sweeps would match nothing',
        )
        self.assertIsNotNone(self.event.end_datetime)

        # ── 2. a public submission creates a lead and enrols them ──────
        response = self._submit_form(ticked=True)
        self.assertEqual(response.status_code, 201, response.data)

        lead = Lead.objects.filter(workspace=self.workspace).first()
        self.assertIsNotNone(lead, 'the submission did not become a lead')
        self.assertEqual(lead.whatsapp_phone, ATTENDEE, 'tick did not capture the number')
        self.assertFalse(lead.whatsapp_opt_out, 'ticking the box is consent')

        enrollment = self._enrollment()
        self.assertIsNotNone(enrollment, 'nobody was enrolled in the live campaign')
        self.assertEqual(enrollment.status, 'active')
        self.assertEqual(enrollment.current_step_order, 1)
        self.assertIsNotNone(enrollment.next_send_at, 'nothing was scheduled')

        # ── 3. the scheduler actually sends, and masks the number ──────
        with self.assertLogs('apps.whatsapp.services.meta_api', level=logging.INFO) as logs:
            post = self._tick('wamid.CONFIRM')
        self.assertTrue(post.called, 'the confirmation never reached Meta')

        logged = '\n'.join(logs.output)
        self.assertNotIn(ATTENDEE, logged, 'the full phone number was written to the log')

        log_row = WhatsAppMessageLog.objects.get(message_id='wamid.CONFIRM')
        self.assertEqual(log_row.status, 'sent')
        self.assertEqual(log_row.recipient_phone, ATTENDEE, 'the log keeps the real number')

        # ── 4. the next step is timed off the event, not off the message ─
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_order, 2, 'the sequence did not advance')
        expected = self.event.start_datetime - timedelta(hours=2)
        self.assertLess(
            abs((enrollment.next_send_at - expected).total_seconds()), 60,
            'the reminder was timed from the last message instead of the event',
        )

        # ── 5. delivery receipts move the status forward ───────────────
        process_webhook_payload(self._status_payload('wamid.CONFIRM', 'delivered'))
        log_row.refresh_from_db()
        self.assertEqual(log_row.status, 'delivered')

        process_webhook_payload(self._status_payload('wamid.CONFIRM', 'read'))
        log_row.refresh_from_db()
        self.assertEqual(log_row.status, 'read')

        # ── 6. a late 'sent' must not undo a 'read' ────────────────────
        process_webhook_payload(self._status_payload('wamid.CONFIRM', 'sent'))
        log_row.refresh_from_db()
        self.assertEqual(
            log_row.status, 'read',
            'an out-of-order receipt walked the status backwards',
        )

        # ── 7. a redelivered batch is recognised, not reprocessed ──────
        from apps.whatsapp.models import WhatsAppWebhookEvent

        repeat = self._status_payload('wamid.CONFIRM', 'delivered')
        process_webhook_payload(repeat)
        seen = WhatsAppWebhookEvent.objects.count()
        process_webhook_payload(repeat)
        self.assertEqual(
            WhatsAppWebhookEvent.objects.count(), seen,
            'the same payload was recorded twice',
        )

        # ── 8. postponing the event moves the scheduled reminder ───────
        before = enrollment.next_send_at
        moved_to = self.starts_at + timedelta(days=7)
        self.event.start_date = moved_to.date()
        self.event.start_time = moved_to.time()
        self.event.end_date = moved_to.date()
        self.event.end_time = (moved_to + timedelta(hours=3)).time()
        self.event.save()
        self.event.refresh_from_db()

        enrollment.refresh_from_db()
        self.assertNotEqual(
            enrollment.next_send_at, before,
            'the reminder stayed on the old date after the event moved',
        )
        expected = self.event.start_datetime - timedelta(hours=2)
        self.assertLess(
            abs((enrollment.next_send_at - expected).total_seconds()), 60,
            'the reminder did not land two hours before the new start',
        )

        # ── 9. STOP is honoured, and honoured globally ─────────────────
        process_webhook_payload(self._text_payload('STOP'))

        lead.refresh_from_db()
        self.assertTrue(lead.whatsapp_opt_out, 'STOP did not opt the lead out')
        self.assertTrue(is_suppressed(ATTENDEE), 'the number was not suppressed platform-wide')

        enrollment.refresh_from_db()
        self.assertEqual(
            enrollment.status, 'unsubscribed',
            'the enrolment carried on after they said stop',
        )

        # ── 10. and nothing is sent to them afterwards ─────────────────
        WhatsAppCampaignEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - timedelta(minutes=1),
        )
        post = self._tick('wamid.SHOULD_NOT_SEND')
        self.assertFalse(
            post.called,
            'a message was sent to somebody who had already replied STOP',
        )

        # ── 11. the organiser's Results view reflects it ───────────────
        from apps.whatsapp.services.campaign_outcomes import build_campaign_outcomes

        outcomes = build_campaign_outcomes(
            self.campaign,
            WhatsAppCampaignEnrollment.objects.filter(campaign=self.campaign),
        )
        self.assertEqual(
            outcomes['opted_out'], 1,
            f'the opt-out did not show up in the Results view: {outcomes}',
        )

    # ── the path the hollow test never checked ────────────────────────────

    def test_an_unticked_box_enrols_nobody(self):
        response = self._submit_form(ticked=False)
        self.assertEqual(response.status_code, 201)
        self.assertIsNone(
            self._enrollment(),
            'somebody who did not tick the box was enrolled anyway',
        )
