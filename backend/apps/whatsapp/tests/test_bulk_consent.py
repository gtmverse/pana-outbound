"""Consent for people who were added rather than asked.

A form asks the person themselves — the "This is my WhatsApp number" tickbox is
their opt-in, and leaving it unticked marks the lead opted out. A CSV upload or
a pasted list asks nobody, so the only consent that can exist is the uploader's
assertion that they already have it.

The platform cannot verify that. It can require it to be stated and write it
down, which is the difference between having an answer for a regulator and not.
"""

import io
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import WhatsAppCampaign, WhatsAppCampaignStep
from apps.whatsapp.services.consent import consent_confirmed, record_bulk_consent
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class ConsentFlagParsingTest(TestCase):
    """Multipart sends booleans as strings; "false" must not read as consent."""

    def test_real_booleans(self):
        self.assertTrue(consent_confirmed({'consent_confirmed': True}))
        self.assertFalse(consent_confirmed({'consent_confirmed': False}))

    def test_the_strings_a_form_post_actually_sends(self):
        for value in ('true', 'True', 'TRUE', '1', 'yes', 'on'):
            self.assertTrue(consent_confirmed({'consent_confirmed': value}), value)

    def test_the_strings_that_must_not_count(self):
        for value in ('false', 'False', '0', 'no', 'off', '', None, 'maybe'):
            self.assertFalse(consent_confirmed({'consent_confirmed': value}), value)

    def test_a_missing_flag_is_not_consent(self):
        self.assertFalse(consent_confirmed({}))
        self.assertFalse(consent_confirmed(None))


class RecordBulkConsentTest(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Consent WS')

    def _lead(self, tag, *, consent=False):
        phone = f'9190002{tag:04d}'
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(full_name=str(tag), primary_phone=phone),
            first_name=str(tag), phone=phone, source='csv',
            consent_given=consent,
        )

    def test_consent_is_written_with_a_timestamp(self):
        lead = self._lead(1)

        record_bulk_consent([lead.id])

        lead.refresh_from_db()
        self.assertTrue(lead.consent_given)
        self.assertIsNotNone(lead.consent_at)

    def test_an_earlier_consent_is_not_overwritten(self):
        """A form opt-in is a stronger record than an uploader's assertion.

        Re-importing somebody who gave consent themselves must not restamp it
        with today's date and quietly lose when they actually agreed.
        """
        lead = self._lead(1, consent=True)
        original = timezone.now() - timedelta(days=30)
        Lead.objects.filter(pk=lead.pk).update(consent_at=original)

        record_bulk_consent([lead.id])

        lead.refresh_from_db()
        self.assertEqual(
            lead.consent_at.replace(microsecond=0),
            original.replace(microsecond=0),
        )

    def test_an_empty_list_is_a_no_op(self):
        self.assertEqual(record_bulk_consent([]), 0)
        self.assertEqual(record_bulk_consent(None), 0)


class BulkImportConsentApiTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='bulkconsent@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Bulk WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='admin', is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        starts_at = timezone.now() + timedelta(days=7)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Bulk Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            trigger_type='rsvp_accepted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation',
        )
        self.base = (
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{self.campaign.id}'
        )

    def _csv(self):
        return io.BytesIO(b'Name,Phone\nAsha,919000031111\n')

    # ── CSV import ────────────────────────────────────────────────────────

    def test_csv_import_without_consent_is_refused(self):
        f = self._csv()
        f.name = 'contacts.csv'

        resp = self.client.post(
            f'{self.base}/csv-import/',
            {'file': f, 'mapping': '{"Phone": "phone", "Name": "first_name"}'},
            format='multipart',
        )

        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data['code'], 'consent_required')
        # And nothing was imported.
        self.assertFalse(Lead.objects.filter(phone__contains='31111').exists())

    def test_csv_import_refuses_an_explicit_false(self):
        f = self._csv()
        f.name = 'contacts.csv'

        resp = self.client.post(
            f'{self.base}/csv-import/',
            {
                'file': f,
                'mapping': '{"Phone": "phone", "Name": "first_name"}',
                'consent_confirmed': 'false',
            },
            format='multipart',
        )

        self.assertEqual(resp.status_code, 400)

    def test_csv_import_with_consent_records_it_on_the_leads(self):
        f = self._csv()
        f.name = 'contacts.csv'

        resp = self.client.post(
            f'{self.base}/csv-import/',
            {
                'file': f,
                'mapping': '{"Phone": "phone", "Name": "first_name"}',
                'consent_confirmed': 'true',
            },
            format='multipart',
        )

        self.assertEqual(resp.status_code, 200)
        lead = Lead.objects.filter(phone__contains='31111').first()
        self.assertIsNotNone(lead)
        self.assertTrue(lead.consent_given)
        self.assertIsNotNone(lead.consent_at)

    # ── pasted numbers ────────────────────────────────────────────────────

    def test_add_numbers_without_consent_is_refused(self):
        resp = self.client.post(
            f'{self.base}/add-numbers/',
            {'numbers': '919000032222'},
            format='json',
        )

        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data['code'], 'consent_required')
        self.assertFalse(Lead.objects.filter(phone__contains='32222').exists())

    def test_add_numbers_with_consent_records_it(self):
        resp = self.client.post(
            f'{self.base}/add-numbers/',
            {'numbers': '919000032222', 'consent_confirmed': True},
            format='json',
        )

        self.assertEqual(resp.status_code, 200)
        lead = Lead.objects.filter(phone__contains='32222').first()
        self.assertIsNotNone(lead)
        self.assertTrue(lead.consent_given)

    # ── the path that asks the person themselves ──────────────────────────

    def test_the_form_path_is_untouched(self):
        """A form does not need this — it asks the person directly.

        The "This is my WhatsApp number" tickbox is their own opt-in, and
        leaving it unticked already marks the lead opted out.
        """
        from apps.forms.models import Form, FormSubmission
        from apps.forms.services.submission_to_lead import build_mapped_fields

        form = Form.objects.create(
            workspace=self.workspace, name='F', status='published',
            fields=[{'id': 'p1', 'type': 'phone', 'label': 'Phone'}],
            lead_mapping={'p1': 'phone'},
        )
        submission = FormSubmission.objects.create(
            form=form, data={'p1': '919000033333'},
        )

        mapped = build_mapped_fields(form, submission)

        # Unticked is still a refusal — no consent_confirmed flag involved.
        self.assertTrue(mapped['whatsapp_opt_out'])
