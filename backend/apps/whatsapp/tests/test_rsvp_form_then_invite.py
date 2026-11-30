"""Somebody who filled the RSVP form in can then be invited by hand.

The flow an organiser describes: put an RSVP form on the landing page, let people
fill it in, then build an RSVP campaign, pick those people out of the audience
list, and send them the invitation. Accepting opens the rest of the sequence;
declining closes it.

Worth pinning down because the two halves are joined only by the lead: the form
creates one against the event, and the RSVP campaign's audience is read off the
event. Nothing else connects them, so either half moving would break the flow
silently.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.models.invitation import EventInvitation
from apps.forms.services.form_templates import create_form_from_template
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
)
from apps.whatsapp.services.campaign_enrollment import (
    get_campaign_preview_leads,
    manual_enroll_leads,
)
from apps.whatsapp.signals import rsvp_accepted, rsvp_declined
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '919000111001'


@override_settings(RATELIMIT_ENABLE=False)
class RsvpFormThenInviteTest(TestCase):

    def setUp(self):
        self.user = User.objects.create_user(
            email='formthen@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='Form Then WS', owner=self.user, is_whatsapp_enabled=True,
        )
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace,
            role='owner', is_active=True,
        )
        starts_at = timezone.now() + timedelta(days=10)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Invite Later Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
            end_date=starts_at.date(),
            end_time=(starts_at + timedelta(hours=2)).time(),
            timezone='UTC', status='active',
            custom_fields_data={'event_participation': 'owned'},
        )
        self.staff = APIClient()
        self.staff.force_authenticate(user=self.user)

    # ── the pieces ────────────────────────────────────────────────────────

    def _fills_the_rsvp_form(self, phone=PHONE):
        """The landing page half: a plain RSVP form, no approval step."""
        form = create_form_from_template(
            self.workspace, 'meetup_rsvp',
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
        return Lead.objects.get(phone__contains=phone[2:])

    def _rsvp_campaign(self):
        self.staff.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/',
            {
                'name': 'Invitations',
                'event': str(self.event.id),
                'trigger_type': 'rsvp_accepted',
                'status': 'active',
            },
            format='json',
        )
        return WhatsAppCampaign.objects.get(name='Invitations')

    def _answer(self, status):
        invite = EventInvitation.objects.filter(event=self.event).first()
        self.assertIsNotNone(invite, 'no invitation was created to answer')
        invite.status = status
        invite.save(update_fields=['status'])
        signal = rsvp_accepted if status == 'accepted' else rsvp_declined
        signal.send(sender=EventInvitation, invite=invite)
        return invite

    def _enrollment(self, campaign):
        return WhatsAppCampaignEnrollment.objects.filter(campaign=campaign).first()

    # ── the flow, step by step ────────────────────────────────────────────

    def test_the_form_filler_shows_up_in_the_campaign_audience(self):
        lead = self._fills_the_rsvp_form()
        campaign = self._rsvp_campaign()

        audience = get_campaign_preview_leads(campaign)

        self.assertIn(
            lead.id, [row.id for row in audience],
            'somebody who RSVPd on the landing page is not offered to invite',
        )

    def test_creating_the_campaign_invites_nobody_on_its_own(self):
        self._fills_the_rsvp_form()
        campaign = self._rsvp_campaign()

        self.assertIsNone(
            self._enrollment(campaign),
            'an RSVP campaign is manual-enrolment only',
        )

    def test_the_organiser_picks_them_and_an_invitation_is_prepared(self):
        lead = self._fills_the_rsvp_form()
        campaign = self._rsvp_campaign()

        result = manual_enroll_leads(
            str(self.workspace.id), campaign, [str(lead.id)], user=self.user,
        )

        self.assertEqual(result['enrolled_count'], 1)
        self.assertTrue(
            EventInvitation.objects.filter(event=self.event).exists(),
            'nothing was created for the invitation step to send',
        )

    def _up_to_the_invitation(self):
        lead = self._fills_the_rsvp_form()
        campaign = self._rsvp_campaign()
        manual_enroll_leads(
            str(self.workspace.id), campaign, [str(lead.id)], user=self.user,
        )
        # Send the invitation and land on the step that waits for the answer.
        with patch('apps.whatsapp.tasks.send_event_invitation_task.delay'):
            from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

            process_whatsapp_campaign_enrollments()
        return campaign

    def test_the_sequence_waits_for_the_answer(self):
        campaign = self._up_to_the_invitation()

        enrollment = self._enrollment(campaign)
        self.assertEqual(
            enrollment.status, 'waiting_for_condition',
            'the rest of the sequence went out before they answered',
        )

    def test_saying_yes_opens_the_rest(self):
        campaign = self._up_to_the_invitation()

        self._answer('accepted')

        enrollment = self._enrollment(campaign)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'active')
        self.assertIsNotNone(enrollment.next_send_at)

    def test_saying_yes_sends_the_confirmation(self):
        campaign = self._up_to_the_invitation()
        self._answer('accepted')

        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            send.return_value = {'messages': [{'id': 'wamid.Y'}]}
            from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

            process_whatsapp_campaign_enrollments()

        self.assertTrue(send.called)

    def test_saying_no_closes_it(self):
        campaign = self._up_to_the_invitation()

        self._answer('declined')

        enrollment = self._enrollment(campaign)
        enrollment.refresh_from_db()
        self.assertEqual(
            enrollment.status, 'cancelled',
            'they declined and the sequence carried on regardless',
        )

    def test_saying_no_sends_nothing_further(self):
        campaign = self._up_to_the_invitation()
        self._answer('declined')

        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

            process_whatsapp_campaign_enrollments()

        self.assertFalse(
            send.called,
            'a message went out to somebody who had just declined',
        )

    def test_no_answer_sends_nothing(self):
        campaign = self._up_to_the_invitation()

        with patch('apps.whatsapp.tasks.send_whatsapp_message') as send:
            from apps.whatsapp.tasks import process_whatsapp_campaign_enrollments

            process_whatsapp_campaign_enrollments()

        self.assertFalse(
            send.called,
            'the sequence continued without an answer',
        )
