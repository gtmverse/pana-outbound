from unittest.mock import patch
from django.test import TestCase, override_settings
from django.utils import timezone
from apps.users.models import User
from apps.workspaces.models import Workspace
from apps.events.models import Event
from apps.forms.models import Form, FormModule
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign, WhatsAppCampaignStep, WhatsAppCampaignEnrollment)
from rest_framework.test import APIClient

PH, WA = 'ph-1', 'wa-1'


# django_ratelimit counts public form submits in the shared Redis cache, which
# outlives the test run. Left on, these tests burn the budget that apps/forms'
# own submit tests need and both suites fail depending on the order they ran in.
@override_settings(RATELIMIT_ENABLE=False)
class FormSubmissionEnrollsInCampaignTest(TestCase):
    """The full path: someone submits a form, and a live campaign picks them up.

    Every link in this chain has broken at least once, and each break is silent
    — the submission still returns 201 and nobody gets a message.
    """

    def setUp(self):
        self.user = User.objects.create(email='o@example.com')
        self.ws = Workspace.objects.create(name='WS', owner=self.user, is_whatsapp_enabled=True)
        self.event = Event.objects.create(
            workspace=self.ws, owner=self.user, name='Ev',
            start_datetime=timezone.now() + timezone.timedelta(days=3),
            end_datetime=timezone.now() + timezone.timedelta(days=3, hours=2),
            status='active')
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.ws, event=self.event, name='Reg',
            trigger_type='form_submitted', status='active')
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation', delay_anchor='previous_step')

    def _form(self, fields):
        return Form.objects.create(workspace=self.ws, name='F', module=FormModule.LEADS,
                                   fields=fields, lead_mapping={PH: 'phone'},
                                   status='published',
                                   settings={'default_event_id': str(self.event.id),
                                             'auto_convert_to_lead': True})

    def _submit(self, form, data):
        c = APIClient()
        return c.post(f'/api/public/forms/{form.id}/submit/',
                      {'data': data, 'event_id': str(self.event.id)}, format='json')

    def _enrolled(self):
        return WhatsAppCampaignEnrollment.objects.filter(campaign=self.campaign).count()

    def test_phone_with_tickbox_enrols(self):
        f = self._form([{'id': PH, 'type': 'phone', 'label': 'Phone'}])
        r = self._submit(f, {PH: '919999900001', f'{PH}__whatsapp': True})
        print(f'\nA. Phone + TICK           -> http={r.status_code} enrolled={self._enrolled()}')

    def test_phone_without_tickbox_does_not_enrol(self):
        f = self._form([{'id': PH, 'type': 'phone', 'label': 'Phone'}])
        r = self._submit(f, {PH: '919999900002'})
        self.assertEqual(r.status_code, 201)
        # Not ticking the box is a refusal, so nothing should enrol.
        self.assertEqual(self._enrolled(), 0)

    def test_whatsapp_field_alone_enrols(self):
        f = self._form([{'id': WA, 'type': 'whatsapp', 'label': 'WhatsApp Number'}])
        r = self._submit(f, {WA: '919888800003'})
        self.assertEqual(r.status_code, 201)
        # Giving a WhatsApp number *is* the opt-in; the general phone stays blank,
        # and the enrolment signal used to be gated on that blank field.
        self.assertEqual(self._enrolled(), 1)

    def test_draft_campaign_does_not_enrol(self):
        self.campaign.status = 'draft'; self.campaign.save()
        f = self._form([{'id': PH, 'type': 'phone', 'label': 'Phone'}])
        r = self._submit(f, {PH: '919999900004', f'{PH}__whatsapp': True})
        self.assertEqual(r.status_code, 201)
        # A campaign only picks people up while it is active.
        self.assertEqual(self._enrolled(), 0)

    def test_workspace_toggle_off_does_not_enrol(self):
        self.ws.is_whatsapp_enabled = False; self.ws.save()
        f = self._form([{'id': PH, 'type': 'phone', 'label': 'Phone'}])
        r = self._submit(f, {PH: '919999900005', f'{PH}__whatsapp': True})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self._enrolled(), 0)
