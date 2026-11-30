"""
The full "option C" shape: a separate WhatsApp Number field AND a consent
checkbox, both captured on the form.

Two traps this locks down:
  * A WhatsApp *number* is a phone-type field, so a mapper that resolves by
    type before label would let it claim `phone` and push the real phone
    number out into notes.
  * An unticked consent box is not sent by the renderer at all, so a missing
    value has to read as "do not message" rather than defaulting to consent.

Lives in apps/whatsapp because `apps/forms/tests/` is shadowed by
`apps/forms/tests.py` and is never collected.
"""

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase

from apps.events.models import Event
from apps.forms.models import Form, FormModule, FormSubmission
from apps.forms.services.submission_to_lead import (
    ALLOWED_LEAD_FIELDS,
    build_mapped_fields,
)
from apps.leads.models import Lead, Person
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
    TemplateType,
)
from apps.whatsapp.services.campaign_enrollment import (
    enroll_lead_in_campaigns,
    get_campaign_preview_leads,
    manual_enroll_leads,
)
from apps.workspaces.models import Workspace

User = get_user_model()

PHONE_ID, WA_ID, CONSENT_ID = 'f_phone', 'f_wa', 'f_consent'

FIELDS = [
    {'id': PHONE_ID, 'type': 'phone', 'label': 'Phone Number'},
    {'id': WA_ID, 'type': 'phone', 'label': 'WhatsApp Number'},
    {'id': CONSENT_ID, 'type': 'checkbox', 'label': 'Send me WhatsApp updates'},
]


def make_lead(workspace, **kwargs):
    phone = kwargs.get('phone') or kwargs.get('whatsapp_phone') or ''
    person = Person.objects.create(full_name='Test Person', primary_phone=phone)
    lead = Lead.objects.create(workspace=workspace, person=person, **kwargs)
    # A campaign's audience is built from submissions against its event, not
    # from lead.source, so a lead standing in for a form registration needs the
    # submission that would have created it.
    if lead.event_id and kwargs.get('source') == 'form':
        form = Form.objects.create(
            workspace=workspace, name='Reg', module=FormModule.LEADS,
        )
        FormSubmission.objects.create(
            form=form,
            event_id=lead.event_id,
            lead=lead,
            converted_to_lead=True,
            data={},
        )
    return lead


class MappingTargetsTest(SimpleTestCase):
    def test_both_targets_are_allowed(self):
        self.assertIn('whatsapp_phone', ALLOWED_LEAD_FIELDS)
        self.assertIn('whatsapp_opt_out', ALLOWED_LEAD_FIELDS)



class SubmissionTest(TestCase):
    def setUp(self):
        self.user = User.objects.create(email='c@example.com')
        self.workspace = Workspace.objects.create(name='C WS', owner=self.user)
        self.form = Form.objects.create(
            workspace=self.workspace, name='Reg', module=FormModule.LEADS,
            fields=FIELDS,
            lead_mapping={
                PHONE_ID: 'phone',
                WA_ID: 'whatsapp_phone',
                CONSENT_ID: 'whatsapp_opt_out',
            },
        )

    def _mapped(self, data):
        return build_mapped_fields(
            self.form, FormSubmission.objects.create(form=self.form, data=data),
        )

    def test_both_numbers_land_in_their_own_columns(self):
        mapped = self._mapped({
            PHONE_ID: '+919876543210',
            WA_ID: '+917708272266',
            CONSENT_ID: True,
        })
        self.assertEqual(mapped['phone'], '+919876543210')
        self.assertEqual(mapped['whatsapp_phone'], '+917708272266')
        self.assertIs(mapped['whatsapp_opt_out'], False)

    def test_unticked_consent_blocks_messaging(self):
        mapped = self._mapped({PHONE_ID: '+919876543210', WA_ID: '+917708272266'})
        self.assertIs(mapped['whatsapp_opt_out'], True)
        # The number is still captured — they just may not be messaged yet.
        self.assertEqual(mapped['whatsapp_phone'], '+917708272266')

    def test_whatsapp_field_does_not_steal_the_phone_column(self):
        mapped = self._mapped({PHONE_ID: '+919876543210', WA_ID: '+917708272266'})
        self.assertNotEqual(mapped['phone'], mapped['whatsapp_phone'])

    def test_auto_map_by_label_when_nothing_is_mapped(self):
        # Same fields, no lead_mapping at all — the label/type fallback has to
        # reach the same result.
        self.form.lead_mapping = {}
        self.form.save(update_fields=['lead_mapping'])
        mapped = self._mapped({
            PHONE_ID: '+919876543210', WA_ID: '+917708272266', CONSENT_ID: True,
        })
        self.assertEqual(mapped['phone'], '+919876543210')
        self.assertEqual(mapped['whatsapp_phone'], '+917708272266')
        self.assertIs(mapped['whatsapp_opt_out'], False)


class SendTargetTest(TestCase):
    def setUp(self):
        self.user = User.objects.create(email='s@example.com')
        self.workspace = Workspace.objects.create(
            name='S WS', owner=self.user, is_whatsapp_enabled=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='E',
            start_datetime='2025-01-01T10:00:00Z',
            end_datetime='2025-01-01T11:00:00Z',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='C',
            status='active', trigger_type='form_submitted',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type=TemplateType.REGISTRATION_CONFIRMATION,
        )

    def test_whatsapp_number_wins_over_phone(self):
        lead = make_lead(
            self.workspace, phone='919876543210', whatsapp_phone='917708272266',
            event=self.event, source='form',
        )
        self.assertEqual(lead.whatsapp_number, '917708272266')

    def test_does_not_fall_back_to_the_phone_number(self):
        # It used to. That made everybody who ever left a phone number reachable
        # on WhatsApp whether they had offered that or not — a desk line is not
        # a WhatsApp account, and a number given for a phone call is not consent
        # to be messaged. Asking for a WhatsApp number is what makes somebody
        # reachable now.
        lead = make_lead(self.workspace, phone='919876543210', event=self.event, source='form')
        self.assertEqual(lead.whatsapp_number, '')

    def test_lead_with_only_a_whatsapp_number_still_enrolls(self):
        lead = make_lead(
            self.workspace, whatsapp_phone='917708272266', event=self.event, source='form',
        )
        self.assertEqual(
            enroll_lead_in_campaigns(lead, self.workspace, self.event, 'form_submitted'), 1,
        )

    def test_opted_out_lead_is_not_enrolled(self):
        lead = make_lead(
            self.workspace, whatsapp_phone='917708272266', whatsapp_opt_out=True,
            event=self.event, source='form',
        )
        self.assertEqual(
            enroll_lead_in_campaigns(lead, self.workspace, self.event, 'form_submitted'), 0,
        )
        self.assertFalse(WhatsAppCampaignEnrollment.objects.exists())

    def test_lead_with_neither_number_is_skipped(self):
        lead = make_lead(self.workspace, event=self.event, source='form')
        self.assertEqual(
            enroll_lead_in_campaigns(lead, self.workspace, self.event, 'form_submitted'), 0,
        )

    def test_manual_add_accepts_a_whatsapp_only_lead(self):
        lead = make_lead(
            self.workspace, whatsapp_phone='917708272266', event=self.event, source='form',
        )
        result = manual_enroll_leads(self.workspace.id, self.campaign, [str(lead.id)])
        self.assertEqual(result['enrolled_count'], 1)

    def test_preview_marks_a_whatsapp_only_lead_ready(self):
        lead = make_lead(
            self.workspace, whatsapp_phone='917708272266', event=self.event, source='form',
        )
        row = get_campaign_preview_leads(self.campaign).get(id=lead.id)
        self.assertEqual(row.preview_status, 'Ready')

    def test_preview_flags_a_lead_with_neither_number(self):
        lead = make_lead(self.workspace, event=self.event, source='form')
        row = get_campaign_preview_leads(self.campaign).get(id=lead.id)
        self.assertEqual(row.preview_status, 'Skipped - no WhatsApp number')

    def test_preview_flags_a_lead_who_gave_only_a_phone_number(self):
        # The one the screen used to get wrong. Lead.whatsapp_number reads
        # `whatsapp_phone` alone, so this person is refused by
        # enroll_lead_in_campaigns — but the preview showed a green "Ready" and
        # counted them in the "Add all" button, which then added nobody.
        lead = make_lead(
            self.workspace, phone='917708272266', event=self.event, source='form',
        )
        row = get_campaign_preview_leads(self.campaign).get(id=lead.id)
        self.assertEqual(row.preview_status, 'Skipped - no WhatsApp number')

    def test_invitation_uses_the_whatsapp_number(self):
        from apps.events.models.invitation import EventInvitation
        from apps.whatsapp.services.campaign_enrollment import (
            ensure_event_invitation_for_lead,
        )

        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=2,
            template_type=TemplateType.EVENT_INVITATION,
        )
        lead = make_lead(
            self.workspace, phone='919876543210', whatsapp_phone='917708272266',
            event=self.event, source='form',
        )
        ensure_event_invitation_for_lead(self.campaign, lead)
        self.assertEqual(
            EventInvitation.objects.get(event=self.event).phone, '917708272266',
        )
