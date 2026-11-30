"""
How a WhatsApp number gets captured: the dedicated WhatsApp Number field type,
which maps itself with no configuration from the form creator.

There used to be a second route — a "this is my WhatsApp number" tickbox under
every phone field — and ticking it promoted that phone number to the WhatsApp
one. It is gone. A desk line is not a WhatsApp account, and a number given for
a phone call is not consent to be messaged, so giving a WhatsApp number is now
the only way to be reachable on one.

Lives in apps/whatsapp because `apps/forms/tests/` is shadowed by
`apps/forms/tests.py` and is never collected.
"""

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase

from apps.forms.models import Form, FormModule, FormSubmission
from apps.forms.services.form_generator import (
    ALLOWED_FIELD_TYPES,
    infer_lead_mapping,
)
from apps.forms.services.submission_to_lead import build_mapped_fields
from apps.workspaces.models import Workspace

User = get_user_model()

PHONE_ID, WA_ID = 'f_phone', 'f_wa'


class WhatsAppFieldTypeTest(SimpleTestCase):
    def test_the_field_type_is_accepted(self):
        self.assertIn('whatsapp', ALLOWED_FIELD_TYPES)

    def test_it_maps_itself_with_no_configuration(self):
        mapping = infer_lead_mapping(
            [
                {'id': PHONE_ID, 'type': 'phone', 'label': 'Phone Number'},
                {'id': WA_ID, 'type': 'whatsapp', 'label': 'WhatsApp Number'},
            ],
            FormModule.LEADS,
        )
        self.assertEqual(mapping[PHONE_ID], 'phone')
        self.assertEqual(mapping[WA_ID], 'whatsapp_phone')


class TickboxIsGoneTest(TestCase):
    """A plain phone field yields a phone number and nothing else.

    These used to assert the opposite. Keeping them pointed the other way is
    what stops the fallback creeping back: the failure mode it caused was
    silent, because nothing anywhere said "this person never agreed to be
    messaged on WhatsApp" — they simply started receiving messages.
    """

    def setUp(self):
        self.user = User.objects.create(email='tick@example.com')
        self.workspace = Workspace.objects.create(name='Tick WS', owner=self.user)
        self.form = Form.objects.create(
            workspace=self.workspace, name='Reg', module=FormModule.LEADS,
            fields=[{'id': PHONE_ID, 'type': 'phone', 'label': 'Phone Number'}],
            lead_mapping={},          # deliberately nothing configured
        )

    def _mapped(self, data):
        return build_mapped_fields(
            self.form, FormSubmission.objects.create(form=self.form, data=data),
        )

    def test_an_old_ticked_submission_no_longer_supplies_a_number(self):
        # Submissions saved while the tickbox existed still carry this key. It
        # is read and discarded, not honoured — the phone number in them was
        # never given as a WhatsApp number.
        mapped = self._mapped({PHONE_ID: '+919876543210', f'{PHONE_ID}__whatsapp': True})
        self.assertEqual(mapped['phone'], '+919876543210')
        self.assertNotIn('whatsapp_phone', mapped)

    def test_unticked_captures_the_phone_but_no_whatsapp_number(self):
        mapped = self._mapped({PHONE_ID: '+919876543210', f'{PHONE_ID}__whatsapp': False})
        self.assertEqual(mapped['phone'], '+919876543210')
        self.assertNotIn('whatsapp_phone', mapped)

    def test_absent_tickbox_is_not_consent(self):
        # An untouched checkbox is never sent by the renderer.
        mapped = self._mapped({PHONE_ID: '+919876543210'})
        self.assertNotIn('whatsapp_phone', mapped)

    def test_the_companion_key_never_leaks_into_notes(self):
        mapped = self._mapped({PHONE_ID: '+919876543210', f'{PHONE_ID}__whatsapp': True})
        self.assertNotIn('__whatsapp', mapped.get('notes', '') or '')


class DedicatedFieldTest(TestCase):
    """The standalone WhatsApp Number field, again with no mapping configured."""

    def setUp(self):
        self.user = User.objects.create(email='ded@example.com')
        self.workspace = Workspace.objects.create(name='Ded WS', owner=self.user)
        self.form = Form.objects.create(
            workspace=self.workspace, name='Reg', module=FormModule.LEADS,
            fields=[
                {'id': PHONE_ID, 'type': 'phone', 'label': 'Phone Number'},
                {'id': WA_ID, 'type': 'whatsapp', 'label': 'WhatsApp Number'},
            ],
            lead_mapping={},
        )

    def test_each_number_lands_in_its_own_column(self):
        mapped = build_mapped_fields(
            self.form,
            FormSubmission.objects.create(
                form=self.form,
                data={PHONE_ID: '+919876543210', WA_ID: '+917708272266'},
            ),
        )
        self.assertEqual(mapped['phone'], '+919876543210')
        self.assertEqual(mapped['whatsapp_phone'], '+917708272266')
