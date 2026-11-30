"""Honouring "stop messaging me", and honouring it everywhere.

The webhook only handled button presses, so a text reply — which is what STOP is
— was discarded and the campaigns carried on. And `whatsapp_opt_out` lives on the
Lead, which is per workspace, while every workspace sends from one shared number:
somebody who stopped workspace A still heard from workspace B, from the number
they had just told to stop.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models import WhatsAppMessageLog, WhatsAppSuppression
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.services.opt_out import (
    is_start_keyword,
    is_stop_keyword,
    is_suppressed,
    release_number,
    suppress_number,
    suppressed_numbers,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '919000000041'


class StopKeywordTest(TestCase):
    """What counts as "stop", and what must not."""

    def test_plain_keywords(self):
        for text in ('STOP', 'stop', 'Unsubscribe', 'QUIT', 'cancel', 'opt out'):
            self.assertTrue(is_stop_keyword(text), text)

    def test_punctuation_and_spacing_do_not_matter(self):
        for text in ('STOP.', '  stop  ', 'stop!!', 'Stop,'):
            self.assertTrue(is_stop_keyword(text), text)

    def test_tamil_and_hindi(self):
        for text in ('வேண்டாம்', 'நிறுத்து', 'vendaam', 'band karo', 'रोको'):
            self.assertTrue(is_stop_keyword(text), text)

    def test_a_sentence_containing_stop_is_not_an_opt_out(self):
        # Substring matching would unsubscribe people who never asked.
        for text in (
            'I could not stop laughing',
            'when does the bus stop running',
            'please do not stop the music, it was great',
        ):
            self.assertFalse(is_stop_keyword(text), text)

    def test_ordinary_replies_are_not_opt_outs(self):
        for text in ('yes', 'thanks!', 'see you there', 'what time?', ''):
            self.assertFalse(is_stop_keyword(text), text)

    def test_start_keywords(self):
        self.assertTrue(is_start_keyword('START'))
        self.assertTrue(is_start_keyword('resume'))
        self.assertFalse(is_start_keyword('stop'))


class SuppressionTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='supp@example.com', password='password',
        )
        self.workspace_a = Workspace.objects.create(name='WS A')
        self.workspace_b = Workspace.objects.create(name='WS B')

    def _lead(self, workspace, phone=PHONE, whatsapp_phone=''):
        return Lead.objects.create(
            workspace=workspace,
            person=Person.objects.create(full_name='Ramesh', primary_phone=phone),
            first_name='Ramesh', phone=phone, whatsapp_phone=whatsapp_phone,
            source='manual',
        )

    def test_suppressing_flags_every_lead_holding_that_number(self):
        # The whole point: one handset, many lead rows, one answer.
        a = self._lead(self.workspace_a)
        b = self._lead(self.workspace_b)

        self.assertTrue(suppress_number(PHONE, original_text='STOP'))

        a.refresh_from_db()
        b.refresh_from_db()
        self.assertTrue(a.whatsapp_opt_out)
        self.assertTrue(b.whatsapp_opt_out)

    def test_a_plus_prefixed_number_still_matches(self):
        lead = self._lead(self.workspace_a, phone=f'+{PHONE}')

        suppress_number(PHONE)

        lead.refresh_from_db()
        self.assertTrue(lead.whatsapp_opt_out)

    def test_a_spaced_number_is_still_never_messaged(self):
        """The known gap, pinned to what actually protects the recipient.

        phone_match_variants only builds digit forms, so a row stored as
        '+91 90000 00041' is not found and its per-lead flag stays clear — the
        helper's docstring claims otherwise, but it does not. That is
        pre-existing and shared with several other call sites.

        What matters is that it costs nobody a missed opt-out: the send-time
        check normalises the outgoing number, so this person is still never
        messaged. This test exists so that if the matching is ever widened, the
        second assertion keeps holding rather than the gap quietly reopening.
        """
        lead = self._lead(self.workspace_a, phone='+91 90000 00041')

        suppress_number(PHONE)

        lead.refresh_from_db()
        self.assertFalse(lead.whatsapp_opt_out)  # the gap
        self.assertTrue(is_suppressed(lead.phone))  # the guarantee

    def test_a_whatsapp_only_number_is_matched_too(self):
        lead = self._lead(self.workspace_a, phone='', whatsapp_phone=PHONE)

        suppress_number(PHONE)

        lead.refresh_from_db()
        self.assertTrue(lead.whatsapp_opt_out)

    def test_queued_sends_are_cancelled_not_just_future_ones(self):
        lead = self._lead(self.workspace_a)
        starts_at = timezone.now() + timedelta(days=1)
        event = Event.objects.create(
            workspace=self.workspace_a, owner=self.user, name='E',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace_a, event=event, name='C',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=1,
            template_type='registration_confirmation',
        )
        enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=campaign, lead=lead, status='active',
            next_send_at=timezone.now(),
        )

        suppress_number(PHONE)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'unsubscribed')
        self.assertIsNone(enrollment.next_send_at)

    def test_is_suppressed_reads_back(self):
        self.assertFalse(is_suppressed(PHONE))
        suppress_number(PHONE)
        self.assertTrue(is_suppressed(PHONE))

    def test_suppression_survives_a_lead_created_afterwards(self):
        # A later CSV import into another workspace makes a fresh lead row with
        # the flag clear. The number-keyed list is what still knows.
        suppress_number(PHONE)
        late = self._lead(self.workspace_b)

        self.assertFalse(late.whatsapp_opt_out)
        self.assertTrue(is_suppressed(late.phone))

    def test_releasing_lets_them_be_messaged_again(self):
        lead = self._lead(self.workspace_a)
        suppress_number(PHONE)

        self.assertTrue(release_number(PHONE))

        lead.refresh_from_db()
        self.assertFalse(lead.whatsapp_opt_out)
        self.assertFalse(is_suppressed(PHONE))

    def test_the_record_of_having_stopped_survives_a_release(self):
        suppress_number(PHONE, original_text='STOP')
        release_number(PHONE)

        row = WhatsAppSuppression.objects.get(phone=PHONE)
        self.assertIsNotNone(row.released_at)
        self.assertEqual(row.original_text, 'STOP')

    def test_stopping_again_after_a_release_re_suppresses(self):
        suppress_number(PHONE)
        release_number(PHONE)

        self.assertTrue(suppress_number(PHONE))
        self.assertTrue(is_suppressed(PHONE))
        self.assertEqual(WhatsAppSuppression.objects.filter(phone=PHONE).count(), 1)

    def test_suppressed_numbers_answers_in_bulk(self):
        suppress_number(PHONE)
        result = suppressed_numbers([PHONE, '919000000042', None, ''])
        self.assertEqual(result, {PHONE})

    def test_an_unusable_number_is_refused_not_stored(self):
        self.assertFalse(suppress_number('abc'))
        self.assertFalse(suppress_number(None))
        self.assertEqual(WhatsAppSuppression.objects.count(), 0)


class WebhookStopReplyTest(TestCase):
    """The webhook path: a text reply saying STOP."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name='Webhook Stop WS')
        self.user = User.objects.create_user(
            email='wh-stop@example.com', password='password',
        )
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name='R', primary_phone=PHONE),
            first_name='R', phone=PHONE, source='manual',
        )

    def _text_payload(self, body, sender=PHONE):
        return {
            'entry': [{
                'changes': [{
                    'value': {
                        'messages': [{
                            'from': sender,
                            'type': 'text',
                            'text': {'body': body},
                        }],
                    },
                }],
            }],
        }

    def test_a_stop_reply_opts_them_out(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        process_webhook_payload(self._text_payload('STOP'))

        self.lead.refresh_from_db()
        self.assertTrue(self.lead.whatsapp_opt_out)
        self.assertTrue(is_suppressed(PHONE))

    def test_a_start_reply_opts_them_back_in(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        suppress_number(PHONE)
        process_webhook_payload(self._text_payload('START'))

        self.lead.refresh_from_db()
        self.assertFalse(self.lead.whatsapp_opt_out)
        self.assertFalse(is_suppressed(PHONE))

    def test_an_ordinary_reply_changes_nothing(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        process_webhook_payload(self._text_payload('See you there!'))

        self.lead.refresh_from_db()
        self.assertFalse(self.lead.whatsapp_opt_out)
        self.assertFalse(is_suppressed(PHONE))

    def test_a_text_reply_does_not_break_the_button_path(self):
        # Both branches share the loop; adding one must not shadow the other.
        from apps.whatsapp.services.webhook import process_webhook_payload

        payload = self._text_payload('STOP')
        payload['entry'][0]['changes'][0]['value']['messages'].append({
            'from': PHONE,
            'type': 'button',
            'button': {'payload': 'accept'},
            'context': {'id': 'wamid.NOTHING'},
        })

        process_webhook_payload(payload)

        self.assertTrue(is_suppressed(PHONE))


class BlockedRecipientTest(TestCase):
    """Meta reporting a block is an opt-out the person expressed by blocking."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='blocked@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Blocked WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='E',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )

    def _failure_payload(self, message_id, code):
        return {
            'entry': [{
                'changes': [{
                    'value': {
                        'statuses': [{
                            'id': message_id,
                            'status': 'failed',
                            'errors': [{'code': code, 'message': 'Blocked'}],
                        }],
                    },
                }],
            }],
        }

    def _log(self, message_id):
        return WhatsAppMessageLog.objects.create(
            event=self.event, recipient_phone=PHONE,
            template_name='pre_event_reminder',
            message_id=message_id, status='sent',
        )

    def test_a_block_error_suppresses_the_number(self):
        from apps.whatsapp.services.webhook import process_webhook_payload

        self._log('wamid.BLOCKED')
        process_webhook_payload(self._failure_payload('wamid.BLOCKED', 131050))

        self.assertTrue(is_suppressed(PHONE))

    def test_an_ordinary_failure_does_not_suppress(self):
        # A transient failure is not consent withdrawn.
        from apps.whatsapp.services.webhook import process_webhook_payload

        self._log('wamid.TRANSIENT')
        process_webhook_payload(self._failure_payload('wamid.TRANSIENT', 131047))

        self.assertFalse(is_suppressed(PHONE))


class EnrollmentSuppressionTest(TestCase):
    """A suppressed number should not join a campaign in the first place.

    The send would be blocked anyway, but enrolling them fills the campaign
    analytics with failures that read as a delivery problem rather than as
    people who asked not to be messaged.
    """

    def setUp(self):
        self.user = User.objects.create_user(
            email='enroll-supp@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Enroll Supp WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='E',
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

    def _lead(self, phone):
        return Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='P', primary_phone=phone),
            first_name='P', phone=phone, whatsapp_phone=phone, source='manual',
        )

    def test_a_suppressed_lead_is_not_enrolled_by_a_trigger(self):
        from apps.whatsapp.services.campaign_enrollment import enroll_lead_in_campaigns

        lead = self._lead(PHONE)
        # Suppressed, but the flag is clear — the state a lead imported after
        # somebody replied STOP would be in.
        suppress_number(PHONE)
        Lead.objects.filter(pk=lead.pk).update(whatsapp_opt_out=False)
        lead.refresh_from_db()

        enrolled = enroll_lead_in_campaigns(
            lead, self.workspace, self.event, 'form_submitted',
        )

        self.assertEqual(enrolled, 0)
        self.assertFalse(
            WhatsAppCampaignEnrollment.objects.filter(lead=lead).exists()
        )

    def test_an_unsuppressed_lead_still_enrolls(self):
        from apps.whatsapp.services.campaign_enrollment import enroll_lead_in_campaigns

        lead = self._lead('919000000051')

        enrolled = enroll_lead_in_campaigns(
            lead, self.workspace, self.event, 'form_submitted',
        )

        self.assertEqual(enrolled, 1)

    def test_bulk_enrolment_skips_suppressed_numbers(self):
        from apps.whatsapp.services.campaign_enrollment import (
            enroll_audience_for_campaign,
        )

        blocked = self._lead(PHONE)
        allowed = self._lead('919000000052')
        suppress_number(PHONE)
        Lead.objects.filter(pk=blocked.pk).update(whatsapp_opt_out=False)

        result = enroll_audience_for_campaign(self.campaign, {})

        self.assertIn(str(allowed.id), result['enrolled'])
        self.assertNotIn(str(blocked.id), result['enrolled'])
        self.assertIn(str(blocked.id), result['skipped'])


class SendTimeSuppressionTest(TestCase):
    """Nothing reaches Meta for a suppressed number, whatever asked for it."""

    def test_send_is_skipped_for_a_suppressed_number(self):
        from apps.whatsapp.services.meta_api import send_whatsapp_message

        suppress_number(PHONE)

        with patch('apps.whatsapp.services.meta_api.requests.post') as post:
            result = send_whatsapp_message(
                template_name='pre_event_reminder',
                recipient_phone=PHONE,
                variables=['x'],
            )

        post.assert_not_called()
        self.assertTrue(result.get('skipped'))
        self.assertEqual(result.get('reason'), 'recipient_suppressed')

    def test_the_log_records_why_it_was_skipped(self):
        from apps.whatsapp.services.meta_api import send_whatsapp_message

        user = User.objects.create_user(email='st@example.com', password='p')
        workspace = Workspace.objects.create(name='ST WS')
        starts_at = timezone.now() + timedelta(days=1)
        event = Event.objects.create(
            workspace=workspace, owner=user, name='E',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        log = WhatsAppMessageLog.objects.create(
            event=event, recipient_phone=PHONE,
            template_name='pre_event_reminder', status='queued',
        )
        suppress_number(PHONE)

        with patch('apps.whatsapp.services.meta_api.requests.post') as post:
            send_whatsapp_message(
                template_name='pre_event_reminder',
                recipient_phone=PHONE,
                log_entry=log,
            )

        post.assert_not_called()
        log.refresh_from_db()
        self.assertEqual(log.status, 'failed')
        self.assertIn('opted out', log.error_message)
