"""Phone numbers must not be written to the log stream in full.

Every send logged the recipient's number verbatim, and three "computed
variables" lines dumped the attendee's name, the venue and the date alongside
it. Those logs ship to Axiom — a third party — which turned the log stream into
a searchable directory of the attendees of every event on the platform. Under
GDPR and India's DPDP a phone number is personal data wherever it is written,
not only in the database.

The full number stays in WhatsAppMessageLog, where access is controlled.
"""

from unittest.mock import patch

from django.test import TestCase, override_settings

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


@override_settings(META_WHATSAPP_ACCESS_TOKEN='test-token', META_WHATSAPP_PHONE_NUMBER_ID='test-phone')
class SendLogMaskingTest(TestCase):
    """The real send path must not log the number it is sending to."""

    def setUp(self):
        user = User.objects.create_user(email='pii@example.com', password='p')
        workspace = Workspace.objects.create(name='PII WS')
        self.log = WhatsAppMessageLog.objects.create(
            recipient_phone=PHONE,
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

