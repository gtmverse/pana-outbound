"""RSVP handlers have to find people who gave only a WhatsApp number.

The form asks for a WhatsApp number separately from the phone precisely because
they are often different handsets — a desk line is fine to call but has no
WhatsApp account. Somebody who filled in only the WhatsApp field has `phone`
empty, and both RSVP handlers looked at `phone` alone.

On an accept that created a second Lead for a person already on file. On a
decline the handler returned early, so the decline was discarded and they stayed
enrolled in the campaign they had just turned down.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.events.models.invitation import EventInvitation
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.signals import rsvp_accepted, rsvp_declined
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '919000000081'


class RsvpPhoneMatchTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='rsvp-match@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='RSVP Match WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        starts_at = timezone.now() + timedelta(days=2)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='RSVP Event',
            start_date=starts_at.date(), start_time=starts_at.time(),
        )

    def _invite(self, phone=PHONE):
        return EventInvitation.objects.create(
            event=self.event, phone=phone, name='Ramesh', status='invited',
        )

    def _lead(self, *, phone='', whatsapp_phone=''):
        return Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(
                full_name='Ramesh', primary_phone=phone or whatsapp_phone,
            ),
            first_name='Ramesh', phone=phone, whatsapp_phone=whatsapp_phone,
            source='form',
        )

    # ── accept ────────────────────────────────────────────────────────────

    def test_accept_finds_a_whatsapp_only_lead_instead_of_duplicating(self):
        existing = self._lead(whatsapp_phone=PHONE)
        invite = self._invite()

        rsvp_accepted.send(sender=EventInvitation, invite=invite)

        self.assertEqual(Lead.objects.count(), 1)
        self.assertEqual(Lead.objects.first().id, existing.id)

    def test_accept_still_finds_a_lead_by_plain_phone(self):
        existing = self._lead(phone=PHONE)
        invite = self._invite()

        rsvp_accepted.send(sender=EventInvitation, invite=invite)

        self.assertEqual(Lead.objects.count(), 1)
        self.assertEqual(Lead.objects.first().id, existing.id)

    def test_accept_still_creates_a_lead_when_there_genuinely_is_none(self):
        # The fallback must survive: an invite sent to somebody not on file at
        # all should still produce a lead when they accept.
        invite = self._invite()

        rsvp_accepted.send(sender=EventInvitation, invite=invite)

        self.assertEqual(Lead.objects.count(), 1)
        self.assertEqual(Lead.objects.first().phone, PHONE)

    def test_accept_matches_a_number_stored_without_a_country_code(self):
        existing = self._lead(whatsapp_phone='9000000081')
        invite = self._invite()

        rsvp_accepted.send(sender=EventInvitation, invite=invite)

        self.assertEqual(Lead.objects.count(), 1)
        self.assertEqual(Lead.objects.first().id, existing.id)

    # ── decline ───────────────────────────────────────────────────────────

    def _enrollment_waiting_on_rsvp(self, lead):
        campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Invites',
            trigger_type='rsvp_accepted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=1,
            template_type='event_invitation',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=2,
            template_type='registration_confirmation',
            wait_for_condition='rsvp_accepted',
        )
        return WhatsAppCampaignEnrollment.objects.create(
            campaign=campaign, lead=lead,
            current_step_order=2, status='waiting_for_condition',
        )

    def test_decline_cancels_a_whatsapp_only_leads_enrollment(self):
        # The bug: this person was never found, so their decline was dropped
        # and they stayed queued for the campaign they had just refused.
        lead = self._lead(whatsapp_phone=PHONE)
        enrollment = self._enrollment_waiting_on_rsvp(lead)
        invite = self._invite()

        rsvp_declined.send(sender=EventInvitation, invite=invite)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'cancelled')

    def test_decline_still_works_for_a_plain_phone_lead(self):
        lead = self._lead(phone=PHONE)
        enrollment = self._enrollment_waiting_on_rsvp(lead)
        invite = self._invite()

        rsvp_declined.send(sender=EventInvitation, invite=invite)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, 'cancelled')

    def test_decline_with_no_matching_lead_is_survivable(self):
        invite = self._invite(phone='919000009999')

        rsvp_declined.send(sender=EventInvitation, invite=invite)

        self.assertEqual(Lead.objects.count(), 0)

    def test_decline_does_not_touch_another_workspaces_lead(self):
        other_workspace = Workspace.objects.create(name='Other WS')
        other_user = User.objects.create_user(
            email='rsvp-other@example.com', password='password',
        )
        other_event = Event.objects.create(
            workspace=other_workspace, owner=other_user, name='Other Event',
            start_date=self.event.start_date, start_time=self.event.start_time,
        )
        theirs = Lead.objects.create(
            workspace=other_workspace, event=other_event,
            person=Person.objects.create(full_name='R', primary_phone=PHONE),
            first_name='R', whatsapp_phone=PHONE, source='form',
        )
        campaign = WhatsAppCampaign.objects.create(
            workspace=other_workspace, event=other_event, name='Theirs',
            trigger_type='rsvp_accepted', status='active',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=campaign, step_order=1, template_type='event_invitation',
            wait_for_condition='rsvp_accepted',
        )
        their_enrollment = WhatsAppCampaignEnrollment.objects.create(
            campaign=campaign, lead=theirs, status='waiting_for_condition',
        )

        rsvp_declined.send(sender=EventInvitation, invite=self._invite())

        their_enrollment.refresh_from_db()
        self.assertEqual(their_enrollment.status, 'waiting_for_condition')
