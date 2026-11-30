"""WhatsApp waits for the registration to be real.

Two of the shipped registration modes do not confirm anybody at submit time: an
approval-required RSVP waits for the organiser, and a paid registration waits for
the money. The page says so, the attendee pass waits, and the confirmation email
waits — WhatsApp did not. Somebody who had just read "the organizer will review
your request" got a message headed "Registration Confirmed" moments later, and
would have turned up at a door where their name was not on the list.

Enrolment moves to the moment the registration is actually confirmed, which for
an open form is still the submission itself.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.forms.models import FormSubmission
from apps.forms.services.event_registration import (
    confirm_and_finalize_event_registration,
)
from apps.forms.services.form_templates import create_form_from_template
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


@override_settings(RATELIMIT_ENABLE=False)
class ApprovalRequiredRegistrationTest(TestCase):

    def setUp(self):
        self.user = User.objects.create_user(
            email='approval@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='Approval WS', owner=self.user, is_whatsapp_enabled=True,
        )
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace,
            role='owner', is_active=True,
        )
        starts_at = timezone.now() + timedelta(days=7)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Approval Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=starts_at.date(), end_time=starts_at.time(),
            timezone='UTC', status='active',
            custom_fields_data={'event_participation': 'owned'},
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Reg',
            trigger_type='form_submitted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='registration_confirmation',
            delay_anchor='previous_step', delay_minutes=0,
        )

    def _submit(self, template_key, phone):
        form = create_form_from_template(
            self.workspace, template_key,
            event=self.event, created_by=self.user, publish=True,
        )
        resp = APIClient().post(
            f'/api/public/forms/{form.id}/submit/',
            {'data': {
                'f_first_name': 'Asha',
                'f_email': f'{phone}@example.com',
                'f_phone': phone,
                # Giving a WhatsApp number is the opt-in; the tickbox is gone.
                'f_whatsapp': phone,
            }, 'event_id': str(self.event.id)},
            format='json',
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        return form, resp

    def _enrolled(self):
        return WhatsAppCampaignEnrollment.objects.filter(
            campaign=self.campaign,
        ).count()

    def _tick(self):
        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            send.return_value = {'messages': [{'id': 'wamid.X'}]}
            process_whatsapp_campaign_enrollments()
        return send

    # ── the defect ────────────────────────────────────────────────────────

    def test_an_approval_rsvp_is_not_messaged_on_submit(self):
        self._submit('meetup_rsvp_approval', '919000099001')

        self.assertEqual(
            self._enrolled(), 0,
            'somebody still waiting on the organiser was enrolled anyway',
        )

    def test_nothing_is_sent_while_it_waits(self):
        self._submit('meetup_rsvp_approval', '919000099002')

        send = self._tick()

        self.assertFalse(
            send.called,
            'they were told "Registration Confirmed" before anyone confirmed it',
        )

    def test_the_page_and_whatsapp_now_say_the_same_thing(self):
        _, resp = self._submit('meetup_rsvp_approval', '919000099003')

        # The page promises a review and withholds the pass.
        self.assertFalse(resp.data.get('attendee_pass'))
        # WhatsApp keeps that promise.
        self.assertEqual(self._enrolled(), 0)

    # ── and once the organiser approves ───────────────────────────────────

    def test_approving_enrols_them(self):
        form, _ = self._submit('meetup_rsvp_approval', '919000099004')
        submission = FormSubmission.objects.filter(form=form).first()

        confirm_and_finalize_event_registration(
            form, submission,
            workspace=self.workspace, captured_by=self.user, send_email=False,
        )

        self.assertEqual(
            self._enrolled(), 1,
            'approving the request never started their messages',
        )

    def test_approving_then_ticking_sends_the_confirmation(self):
        form, _ = self._submit('meetup_rsvp_approval', '919000099005')
        submission = FormSubmission.objects.filter(form=form).first()
        confirm_and_finalize_event_registration(
            form, submission,
            workspace=self.workspace, captured_by=self.user, send_email=False,
        )

        send = self._tick()

        self.assertTrue(send.called)

    def test_approving_twice_does_not_enrol_twice(self):
        form, _ = self._submit('meetup_rsvp_approval', '919000099006')
        submission = FormSubmission.objects.filter(form=form).first()

        for _ in range(2):
            confirm_and_finalize_event_registration(
                form, submission,
                workspace=self.workspace, captured_by=self.user,
                send_email=False,
            )

        self.assertEqual(self._enrolled(), 1)

    # ── an open form must be untouched by any of this ──────────────────────

    def test_an_open_rsvp_is_still_enrolled_at_submit(self):
        self._submit('meetup_rsvp', '919000099010')

        self.assertEqual(
            self._enrolled(), 1,
            'gating on confirmation broke the ordinary open form',
        )

    def test_a_registration_form_is_still_enrolled_at_submit(self):
        self._submit('event_registration_full', '919000099011')

        self.assertEqual(self._enrolled(), 1)

    def test_an_open_form_still_sends(self):
        self._submit('meetup_rsvp', '919000099012')

        send = self._tick()

        self.assertTrue(send.called)
