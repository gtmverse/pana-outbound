"""Accepting an invitation makes you an attendee of that event.

It only did for strangers. Anyone already in Contacts had their existing Lead
reused, and that Lead belongs to whatever event first brought them in — so
accepting left them attached to an event months in the past. No pass, missing
from the attendee list, nothing to check in with at the door.

The people it failed for were the returning ones, which is precisely who an RSVP
campaign is aimed at: that audience is picked out of Contacts, not from this
event's form.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.events.models.invitation import EventInvitation
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.signals import rsvp_accepted
from apps.workspaces.models.workspace import Workspace

PHONE = '919000044001'


class AcceptingMakesAnAttendeeTest(TestCase):

    def setUp(self):
        self.user = User.objects.create_user(
            email='attendee@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(
            name='Attendee WS', owner=self.user, is_whatsapp_enabled=True,
        )
        self.last_year = self._event('Last Year Meetup', days=-300)
        self.upcoming = self._event('Upcoming Meetup', days=20)

    def _event(self, name, *, days):
        at = timezone.now() + timedelta(days=days)
        return Event.objects.create(
            workspace=self.workspace, owner=self.user, name=name,
            start_date=at.date(), start_time=at.time(),
            end_date=at.date(), end_time=at.time(),
            timezone='UTC', status='active',
        )

    def _contact_from_last_year(self, **extra):
        person = Person.objects.create(full_name='Ramesh K', primary_phone=PHONE)
        return Lead.objects.create(
            workspace=self.workspace, event=self.last_year, person=person,
            first_name='Ramesh', last_name='K', phone=PHONE,
            email='ramesh@example.com', source='form', status='qualified',
            **extra
        )

    def _accept(self, event, phone=PHONE, name='Ramesh K'):
        invite = EventInvitation.objects.create(
            event=event, phone=phone, name=name, status='accepted',
        )
        rsvp_accepted.send(sender=EventInvitation, invite=invite)
        return invite

    # ── the case that was broken ──────────────────────────────────────────

    def test_a_returning_contact_becomes_an_attendee_of_this_event(self):
        self._contact_from_last_year()

        self._accept(self.upcoming)

        self.assertTrue(
            Lead.objects.filter(
                event=self.upcoming, phone__contains='9000044001',
            ).exists(),
            'they accepted and still are not on this event',
        )

    def test_their_old_event_attendance_is_left_intact(self):
        old = self._contact_from_last_year()

        self._accept(self.upcoming)

        old.refresh_from_db()
        self.assertEqual(
            old.event_id, self.last_year.id,
            'accepting a new invitation moved them off the event they '
            'actually attended',
        )

    def test_they_stay_one_person(self):
        self._contact_from_last_year()

        self._accept(self.upcoming)

        self.assertEqual(
            Person.objects.filter(primary_phone__contains='9000044001').count(), 1,
            'a second Person was created for somebody already on file',
        )

    def test_what_we_already_knew_about_them_carries_over(self):
        self._contact_from_last_year()

        # The invitation carries only a number and a rough name.
        self._accept(self.upcoming, name='Ramesh')

        lead = Lead.objects.get(event=self.upcoming, phone__contains='9000044001')
        self.assertEqual(lead.email, 'ramesh@example.com')
        self.assertEqual(lead.last_name, 'K')

    def test_somebody_who_opted_out_stays_opted_out(self):
        self._contact_from_last_year(whatsapp_opt_out=True)

        self._accept(self.upcoming)

        lead = Lead.objects.get(event=self.upcoming, phone__contains='9000044001')
        self.assertTrue(
            lead.whatsapp_opt_out,
            'attending a new event reset a refusal to be messaged',
        )

    def test_they_now_have_a_pass_for_this_event(self):
        self._contact_from_last_year()

        self._accept(self.upcoming)

        lead = Lead.objects.get(event=self.upcoming, phone__contains='9000044001')
        self.assertTrue(lead.slug, 'no badge slug, so no pass to check in with')

        from apps.qr.utils import build_badge_qr_public_url

        self.assertIn(
            str(self.upcoming.id),
            build_badge_qr_public_url(lead.event_id, lead.slug),
            'the pass points at the wrong event',
        )

    # ── and the case that already worked must keep working ────────────────

    def test_a_stranger_still_becomes_an_attendee(self):
        self._accept(self.upcoming, phone='919000044002', name='New Person')

        self.assertTrue(
            Lead.objects.filter(
                event=self.upcoming, phone__contains='9000044002',
            ).exists(),
        )

    def test_the_same_acceptance_arriving_twice_does_not_duplicate_them(self):
        # Meta redelivers a webhook it did not get a prompt 200 for, so the same
        # acceptance reaching the signal twice is ordinary, not exotic.
        self._contact_from_last_year()

        invite = self._accept(self.upcoming)
        rsvp_accepted.send(sender=EventInvitation, invite=invite)

        self.assertEqual(
            Lead.objects.filter(
                event=self.upcoming, phone__contains='9000044001',
            ).count(),
            1,
        )

    def test_accepting_for_an_event_they_are_already_on_reuses_that_lead(self):
        person = Person.objects.create(full_name='Direct', primary_phone='919000044003')
        existing = Lead.objects.create(
            workspace=self.workspace, event=self.upcoming, person=person,
            first_name='Direct', phone='919000044003', source='manual',
        )

        self._accept(self.upcoming, phone='919000044003', name='Direct')

        self.assertEqual(
            Lead.objects.filter(event=self.upcoming, person=person).count(), 1,
        )
        self.assertTrue(Lead.objects.filter(pk=existing.pk).exists())
