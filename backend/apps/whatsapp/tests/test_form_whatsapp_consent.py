"""
A WhatsApp consent checkbox on a form has to reach Lead.whatsapp_opt_out.

Stored inverted: a ticked box means "yes, message me", which is
whatsapp_opt_out=False. The dangerous direction is a box that was never
ticked — the renderer omits an untouched checkbox from the payload entirely,
so absence has to read as "do not message", not as consent.

Lives in apps/whatsapp because `apps/forms/tests/` is shadowed by
`apps/forms/tests.py` and is never collected.
"""

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase

from apps.forms.models import Form, FormModule, FormSubmission
from apps.forms.services.submission_to_lead import (
    ALLOWED_LEAD_FIELDS,
    build_mapped_fields,
)
from apps.workspaces.models import Workspace

User = get_user_model()

CONSENT_ID = 'f_consent'
PHONE_ID = 'f_phone'

FIELDS = [
    {'id': PHONE_ID, 'type': 'phone', 'label': 'Phone Number'},
    {'id': CONSENT_ID, 'type': 'checkbox', 'label': 'Send me WhatsApp updates'},
]
MAPPING = {PHONE_ID: 'phone', CONSENT_ID: 'whatsapp_opt_out'}


class ConsentMappingTargetTest(SimpleTestCase):
    def test_whatsapp_opt_out_is_an_allowed_target(self):
        self.assertIn('whatsapp_opt_out', ALLOWED_LEAD_FIELDS)


class ConsentSubmissionTest(TestCase):
    def setUp(self):
        self.user = User.objects.create(email='consent@example.com')
        self.workspace = Workspace.objects.create(name='Consent WS', owner=self.user)
        self.form = Form.objects.create(
            workspace=self.workspace,
            name='Registration',
            module=FormModule.LEADS,
            fields=FIELDS,
            lead_mapping=MAPPING,
        )

    def _mapped(self, data):
        submission = FormSubmission.objects.create(form=self.form, data=data)
        return build_mapped_fields(self.form, submission)

    def test_ticked_box_means_we_may_message(self):
        mapped = self._mapped({PHONE_ID: '919876543210', CONSENT_ID: True})
        self.assertIs(mapped['whatsapp_opt_out'], False)
        self.assertEqual(mapped['phone'], '919876543210')

    def test_unticked_box_means_do_not_message(self):
        mapped = self._mapped({PHONE_ID: '919876543210', CONSENT_ID: False})
        self.assertIs(mapped['whatsapp_opt_out'], True)

    def test_absent_box_means_do_not_message(self):
        # The renderer never sends an untouched checkbox. Treating the missing
        # key as consent would message people who never agreed.
        mapped = self._mapped({PHONE_ID: '919876543210'})
        self.assertIs(mapped['whatsapp_opt_out'], True)

    def test_consent_is_a_real_boolean_not_a_yes_no_string(self):
        # whatsapp_opt_out is a BooleanField; the generic mapper would have
        # written the string 'Yes'.
        mapped = self._mapped({CONSENT_ID: True})
        self.assertIsInstance(mapped['whatsapp_opt_out'], bool)

    def test_string_truthy_values_are_accepted(self):
        for raw in (True, 'true', 'Yes', 'on', '1'):
            mapped = self._mapped({CONSENT_ID: raw})
            self.assertIs(mapped['whatsapp_opt_out'], False, f'{raw!r} should be consent')

    def test_consent_does_not_leak_into_notes(self):
        mapped = self._mapped({PHONE_ID: '919876543210', CONSENT_ID: True})
        self.assertNotIn('WhatsApp', mapped.get('notes', '') or '')


class FormWithoutConsentBoxTest(TestCase):
    """A phone field that was left un-ticked is a refusal, not a blank."""

    def setUp(self):
        self.user = User.objects.create(email='legacy@example.com')
        self.workspace = Workspace.objects.create(name='Legacy WS', owner=self.user)
        self.form = Form.objects.create(
            workspace=self.workspace,
            name='Old form',
            module=FormModule.LEADS,
            fields=[{'id': PHONE_ID, 'type': 'phone', 'label': 'Phone Number'}],
            lead_mapping={PHONE_ID: 'phone'},
        )

    def test_unticked_phone_opts_the_lead_out(self):
        submission = FormSubmission.objects.create(
            form=self.form, data={PHONE_ID: '919876543210'},
        )
        mapped = build_mapped_fields(self.form, submission)
        # The renderer shows the "This is my WhatsApp number" tickbox under every
        # phone field regardless of when the form was built, so submitting
        # without it is a declined opt-in. Leaving the flag unset let the model
        # default (False) through and the lead was messaged anyway.
        self.assertTrue(mapped['whatsapp_opt_out'])

    def test_form_that_never_asks_leaves_opt_out_untouched(self):
        form = Form.objects.create(
            workspace=self.workspace,
            name='Email only',
            module=FormModule.LEADS,
            fields=[{'id': 'email-1', 'type': 'email', 'label': 'Email'}],
            lead_mapping={'email-1': 'email'},
        )
        submission = FormSubmission.objects.create(
            form=form, data={'email-1': 'someone@example.com'},
        )
        mapped = build_mapped_fields(form, submission)
        # No phone and no whatsapp field means the person was never offered the
        # choice — inferring a refusal from a question that was never asked
        # would opt out leads whose number arrives later by another route.
        self.assertNotIn('whatsapp_opt_out', mapped)
