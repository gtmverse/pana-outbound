"""Phone numbers must not be written to the log stream in full.

Every send logged the recipient's number verbatim, and three "computed
variables" lines dumped the attendee's name, the venue and the date alongside
it. Those logs ship to Axiom — a third party — which turned the log stream into
a searchable directory of the attendees of every event on the platform. Under
GDPR and India's DPDP a phone number is personal data wherever it is written,
not only in the database.

The full number stays in WhatsAppMessageLog, where access is controlled.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.users.models.user import User
from apps.whatsapp.models import WhatsAppMessageLog
from apps.whatsapp.utils import mask_phone
from apps.workspaces.models.workspace import Workspace

PHONE = '919876543210'


class MaskPhoneTest(TestCase):
    def test_the_full_number_never_appears(self):
        masked = mask_phone(PHONE)
        self.assertNotIn(PHONE, masked)
        self.assertNotEqual(masked, PHONE)

    def test_the_country_code_and_last_two_survive(self):
        # Enough to answer "did anything go out to this number?" by searching,
        # without the log identifying anybody on its own.
        masked = mask_phone(PHONE)
        self.assertTrue(masked.startswith('9198'))
        self.assertTrue(masked.endswith('10'))

    def test_the_middle_is_hidden(self):
        masked = mask_phone(PHONE)
        self.assertIn('*', masked)
        # '765432' is the identifying middle.
        self.assertNotIn('765432', masked)

    def test_formatting_does_not_change_the_result(self):
        self.assertEqual(mask_phone('+91 98765 43210'), mask_phone(PHONE))
        self.assertEqual(mask_phone('+919876543210'), mask_phone(PHONE))

    def test_empty_input_is_labelled_not_blank(self):
        # A blank in a log line reads as a bug; '<none>' reads as "no number".
        self.assertEqual(mask_phone(None), '<none>')
        self.assertEqual(mask_phone(''), '<none>')
        self.assertEqual(mask_phone('abc'), '<none>')

    def test_a_short_number_is_fully_masked(self):
        # Too short to mask partially without giving most of it away.
        self.assertEqual(mask_phone('123'), '***')


class SendLogMaskingTest(TestCase):
    """The real send path must not log the number it is sending to."""

    def setUp(self):
        user = User.objects.create_user(email='pii@example.com', password='p')
        workspace = Workspace.objects.create(name='PII WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=workspace, owner=user, name='PII Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.log = WhatsAppMessageLog.objects.create(
            event=self.event, recipient_phone=PHONE,
            template_name='pre_event_reminder', status='queued',
        )

    def test_sending_does_not_log_the_full_number(self):
        from apps.whatsapp.services.meta_api import send_whatsapp_message

        with self.assertLogs('apps.whatsapp.services.meta_api', level='INFO') as logs:
            with patch(
                'apps.whatsapp.services.meta_api.requests.post'
            ) as post:
                post.return_value.json.return_value = {
                    'messages': [{'id': 'wamid.X'}]
                }
                post.return_value.raise_for_status.return_value = None
                send_whatsapp_message(
                    template_name='pre_event_reminder',
                    recipient_phone=PHONE,
                    event_id=self.event.id,
                    log_entry=self.log,
                )

        joined = '\n'.join(logs.output)
        self.assertNotIn(PHONE, joined)
        self.assertIn('9198', joined)

    def test_the_full_number_is_still_stored_in_the_message_log(self):
        # Masking is about the log stream, not about losing the record.
        self.log.refresh_from_db()
        self.assertEqual(self.log.recipient_phone, PHONE)


class SuppressionLogMaskingTest(TestCase):
    def test_suppressing_does_not_log_the_full_number(self):
        from apps.whatsapp.services.opt_out import suppress_number

        with self.assertLogs('apps.whatsapp.services.opt_out', level='INFO') as logs:
            suppress_number(PHONE, original_text='STOP')

        joined = '\n'.join(logs.output)
        self.assertNotIn(PHONE, joined)

    def test_releasing_does_not_log_the_full_number(self):
        from apps.whatsapp.services.opt_out import release_number, suppress_number

        suppress_number(PHONE)
        with self.assertLogs('apps.whatsapp.services.opt_out', level='INFO') as logs:
            release_number(PHONE)

        self.assertNotIn(PHONE, '\n'.join(logs.output))


class VariableLogMaskingTest(TestCase):
    """The 'computed variables' lines carried names, venues and dates."""

    def setUp(self):
        self.user = User.objects.create_user(email='vars@example.com', password='p')
        self.workspace = Workspace.objects.create(name='Vars WS')
        starts_at = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Vars Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            venue_name='Secret Venue', timezone='Asia/Kolkata',
        )

    def test_registration_confirmation_does_not_log_the_attendee(self):
        from apps.whatsapp.tasks import send_registration_confirmation_task

        with self.assertLogs('apps.whatsapp.tasks', level='INFO') as logs:
            with patch(
                'apps.whatsapp.tasks.call_with_retry', return_value={'ok': True},
            ):
                send_registration_confirmation_task(
                    self.event.id, PHONE,
                    {'first_name': 'Priya', 'event_name': 'Vars Event'},
                )

        joined = '\n'.join(logs.output)
        self.assertNotIn('Priya', joined)
        self.assertNotIn('Secret Venue', joined)
        self.assertNotIn(PHONE, joined)

    def test_the_variable_count_is_still_logged(self):
        # The count is what helps debug a template parameter mismatch, which is
        # what those lines were actually for.
        from apps.whatsapp.tasks import send_registration_confirmation_task

        with self.assertLogs('apps.whatsapp.tasks', level='INFO') as logs:
            with patch(
                'apps.whatsapp.tasks.call_with_retry', return_value={'ok': True},
            ):
                send_registration_confirmation_task(
                    self.event.id, PHONE,
                    {'first_name': 'Priya', 'event_name': 'Vars Event'},
                )

        self.assertIn('4 body variables', '\n'.join(logs.output))
