"""Everything that has to line up between accepting and the confirmation going out.

Three defects found only by sending real messages to a real handset, all of them
consequences of making an accepted invitation create a lead for the event:

  the enrolment sat on the lead the organiser picked out of Contacts, so keying
  the unlock to the newly created one left it waiting for a reply that had
  already arrived;

  even once unlocked, the enrolment still pointed at that older lead, so the
  confirmation looked for a pass on the wrong event, found none, and Meta
  rejected the message outright — its template header is an image, and an image
  is not optional;

  and the new lead was not pass-eligible at all, so the badge URL answered 404
  and Meta failed the media fetch.

None of it is visible from a unit test that stops at "a lead was created", which
is exactly where the first round of tests stopped.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.events.models.invitation import EventInvitation
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.leads.services.attendee_pass import build_attendee_pass_payload
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.signals import rsvp_accepted, rsvp_declined
from apps.workspaces.models.workspace import Workspace

PHONE = '919000066001'


class AcceptedInviteUnlocksTheEnrolmentTest(TestCase):
    """A returning contact: enrolled under one lead, accepting creates another."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='unlock@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='Unlock WS', owner=self.user, is_whatsapp_enabled=True,
        )
        self.old_event = self._event('Last Year', days=-200, status='completed')
        self.event = self._event('This One', days=10)

        # They are in Contacts because of the older event — the shape an RSVP
        # audience actually has.
        self.person = Person.objects.create(full_name='Ramesh K', primary_phone=PHONE)
        self.old_lead = Lead.objects.create(
            workspace=self.workspace, event=self.old_event, person=self.person,
            first_name='Ramesh', last_name='K', phone=PHONE,
            email='ramesh@example.com', source='form', status='qualified',
        )

        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Invites',
            trigger_type='rsvp_accepted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation', delay_anchor='previous_step',
        )
        self.gated = WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=2,
            template_type='registration_confirmation',
            delay_anchor='previous_step', wait_for_condition='rsvp_accepted',
        )
        # Enrolled under the OLD lead, which is what manual enrolment does.
        self.enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=self.old_lead,
            current_step_order=2, status='waiting_for_condition',
            next_send_at=None,
        )

    def _event(self, name, *, days, status='active'):
        at = timezone.now() + timedelta(days=days)
        return Event.objects.create(
            workspace=self.workspace, owner=self.user, name=name,
            start_date=at.date(), start_time=at.time(),
            end_date=at.date(), end_time=at.time(),
            timezone='UTC', status=status,
            custom_fields_data={'event_participation': 'owned'},
        )

    def _accept(self, event=None):
        invite = EventInvitation.objects.create(
            event=event or self.event, phone=PHONE, name='Ramesh K',
            status='accepted',
        )
        rsvp_accepted.send(sender=EventInvitation, invite=invite)
        return invite

    # ── 4a: the unlock has to find it ─────────────────────────────────────

    def test_accepting_unlocks_the_enrolment(self):
        self._accept()

        self.enrollment.refresh_from_db()
        self.assertEqual(
            self.enrollment.status, 'active',
            'the enrolment is still waiting for a reply that already arrived',
        )
        self.assertIsNotNone(self.enrollment.next_send_at)

    def test_accepting_another_event_leaves_this_one_waiting(self):
        other = self._event('Somewhere Else', days=30)

        self._accept(event=other)

        self.enrollment.refresh_from_db()
        self.assertEqual(
            self.enrollment.status, 'waiting_for_condition',
            'accepting one invitation released a different event\'s sequence',
        )

    # ── 4b: it has to point at the lead attending this event ──────────────

    def test_the_enrolment_moves_to_the_lead_attending_this_event(self):
        self._accept()

        self.enrollment.refresh_from_db()
        self.assertEqual(
            self.enrollment.lead.event_id, self.event.id,
            'the enrolment still points at the older event, so the '
            'confirmation would look for a pass that does not exist',
        )

    def test_the_confirmation_would_find_a_pass(self):
        """What the send path actually checks before attaching the QR."""
        self._accept()
        self.enrollment.refresh_from_db()

        lead = self.enrollment.lead
        self.assertEqual(str(lead.event_id), str(self.campaign.event_id))

        from apps.qr.utils import build_badge_qr_public_url

        self.assertIn(
            str(self.event.id), build_badge_qr_public_url(lead.event_id, lead.slug),
        )

    # ── 4c: and that pass has to actually be issued ───────────────────────

    def test_the_new_lead_is_issued_a_pass(self):
        self._accept()

        lead = Lead.objects.get(event=self.event, person=self.person)
        self.assertTrue(
            build_attendee_pass_payload(lead),
            'the badge endpoint would answer "Pass unavailable", Meta would '
            'fail the media fetch, and the confirmation would never arrive',
        )

    def test_the_pass_names_this_event(self):
        self._accept()

        lead = Lead.objects.get(event=self.event, person=self.person)
        payload = build_attendee_pass_payload(lead)
        self.assertEqual(payload['event_id'], str(self.event.id))

    def test_how_they_joined_this_event_is_recorded(self):
        self._accept()

        lead = Lead.objects.get(event=self.event, person=self.person)
        self.assertEqual(lead.event_lead_source, 'whatsapp_rsvp')

    # ── declining travels the same path ───────────────────────────────────

    def test_declining_cancels_the_enrolment_on_the_other_lead(self):
        invite = EventInvitation.objects.create(
            event=self.event, phone=PHONE, name='Ramesh K', status='declined',
        )
        rsvp_declined.send(sender=EventInvitation, invite=invite)

        self.enrollment.refresh_from_db()
        self.assertEqual(
            self.enrollment.status, 'cancelled',
            'a decline left them enrolled in the campaign they turned down',
        )

    def test_declining_another_event_leaves_this_one_alone(self):
        other = self._event('Somewhere Else', days=30)
        invite = EventInvitation.objects.create(
            event=other, phone=PHONE, name='Ramesh K', status='declined',
        )
        rsvp_declined.send(sender=EventInvitation, invite=invite)

        self.enrollment.refresh_from_db()
        self.assertEqual(self.enrollment.status, 'waiting_for_condition')
