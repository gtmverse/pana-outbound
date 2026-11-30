"""One person can own two lead rows, and both can be enrolled.

The contacts CSV importer identifies people by email, so a row carrying a new
address and a phone number already on file creates a second lead for the same
person — correct for a contacts list, where an address is an identity. It is
not correct here: a WhatsApp message is addressed to a number, so two rows mean
the same phone receives the campaign twice. Found by importing a CSV with the
live test number under a new email.
"""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.events.models.event import Event
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.services.campaign_enrollment import (
    enroll_phone_numbers,
    manual_enroll_leads,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PHONE = '+917708272266'


class DuplicateNumberEnrolmentTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='dupe@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Dupe WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        now = timezone.now()
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Dupe Event',
            start_datetime=now + timedelta(days=1),
            end_datetime=now + timedelta(days=1, hours=2),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Dupe',
            trigger_type='rsvp_accepted', status='draft',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation',
        )

    def _lead(self, *, phone, email, name):
        return Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name, phone=phone, whatsapp_phone=phone, email=email,
            source='manual',
        )

    def test_one_number_gets_one_enrolment_however_many_rows_it_has(self):
        first = self._lead(phone=PHONE, email='real@example.com', name='Vignesh')
        second = self._lead(phone=PHONE, email='csv@example.com', name='CsvOne')

        result = manual_enroll_leads(
            self.workspace.id, self.campaign, [str(first.id), str(second.id)],
            user=self.user,
        )

        self.assertEqual(result['enrolled_count'], 1)
        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.filter(campaign=self.campaign).count(), 1,
        )

    def test_the_longest_standing_row_is_the_one_that_is_kept(self):
        # Whichever row is enrolled is the one the campaign's history hangs off,
        # so it should be the record that already has a history.
        first = self._lead(phone=PHONE, email='real@example.com', name='Vignesh')
        second = self._lead(phone=PHONE, email='csv@example.com', name='CsvOne')

        manual_enroll_leads(
            self.workspace.id, self.campaign, [str(second.id), str(first.id)],
            user=self.user,
        )

        enrolled = WhatsAppCampaignEnrollment.objects.get(campaign=self.campaign)
        self.assertEqual(enrolled.lead_id, first.id)

    def test_the_row_that_lost_is_reported_as_skipped_not_as_invalid(self):
        first = self._lead(phone=PHONE, email='real@example.com', name='Vignesh')
        second = self._lead(phone=PHONE, email='csv@example.com', name='CsvOne')

        result = manual_enroll_leads(
            self.workspace.id, self.campaign, [str(first.id), str(second.id)],
            user=self.user,
        )

        self.assertIn(str(second.id), result['skipped'])
        self.assertEqual(result['skipped_count'], 1)

    def test_it_matches_across_the_shapes_a_number_is_stored_in(self):
        # One row saved from Meta's wire format, one typed with a plus.
        first = self._lead(phone='917708272266', email='a@example.com', name='A')
        second = self._lead(phone=PHONE, email='b@example.com', name='B')

        result = manual_enroll_leads(
            self.workspace.id, self.campaign, [str(first.id), str(second.id)],
            user=self.user,
        )
        self.assertEqual(result['enrolled_count'], 1)

    def test_different_people_are_still_both_enrolled(self):
        a = self._lead(phone='919000000001', email='a@example.com', name='A')
        b = self._lead(phone='919000000002', email='b@example.com', name='B')

        result = manual_enroll_leads(
            self.workspace.id, self.campaign, [str(a.id), str(b.id)],
            user=self.user,
        )
        self.assertEqual(result['enrolled_count'], 2)

    def test_a_lead_with_no_phone_is_not_collapsed_into_another(self):
        # No phone is not "the same number as the last one with no phone".
        # (Both are rejected earlier for having nothing to message, but the
        # grouping must not be what does it.)
        a = self._lead(phone='919000000001', email='a@example.com', name='A')
        b = self._lead(phone='919000000003', email='b@example.com', name='B')

        result = manual_enroll_leads(
            self.workspace.id, self.campaign, [str(a.id), str(b.id)],
            user=self.user,
        )
        self.assertEqual(result['enrolled_count'], 2)


class TypedNumberFormatTest(TestCase):
    """A number added by typing must be stored the way every other path stores
    one, or the workspace holds the same person under two shapes."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='typed@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Typed WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        now = timezone.now()
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Typed Event',
            start_datetime=now + timedelta(days=1),
            end_datetime=now + timedelta(days=1, hours=2),
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace, event=self.event, name='Typed',
            trigger_type='rsvp_accepted', status='draft',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation',
        )

    def test_a_typed_number_is_saved_in_the_same_shape_as_the_rest(self):
        enroll_phone_numbers(self.campaign, '+919000000077', self.user)

        lead = Lead.objects.get(workspace=self.workspace)
        self.assertEqual(lead.phone, '+919000000077')
        self.assertEqual(lead.person.primary_phone, '+919000000077')

    def test_typing_a_number_already_on_file_reuses_that_person(self):
        existing = Lead.objects.create(
            workspace=self.workspace, event=self.event,
            person=Person.objects.create(full_name='Vignesh', primary_phone=PHONE),
            first_name='Vignesh', phone=PHONE, whatsapp_phone=PHONE, source='form',
        )

        result = enroll_phone_numbers(self.campaign, PHONE, self.user)

        self.assertEqual(result['created_count'], 0)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)
        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.get(campaign=self.campaign).lead_id,
            existing.id,
        )

    def test_rubbish_is_reported_rather_than_saved(self):
        result = enroll_phone_numbers(self.campaign, 'not-a-number', self.user)

        self.assertEqual(result['invalid'], ['not-a-number'])
        self.assertEqual(result['enrolled_count'], 0)
        self.assertFalse(Lead.objects.filter(workspace=self.workspace).exists())
