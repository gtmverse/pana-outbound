from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from apps.leads.models import DemoBooking, Lead, LeadActivity, Person
from apps.leads.services.demo_booking_conversion import (
    convert_demo_booking_to_lead,
    lead_source_from_demo_booking,
)
from apps.users.models import User
from apps.workspaces.models import Workspace


class DemoBookingLeadSourceMappingTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Test WS")
        self.start = timezone.now()
        self.end = self.start + timezone.timedelta(minutes=30)

    def _booking(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "lead_name": "Jane Doe",
            "lead_email": "jane@example.com",
            "start_time": self.start,
            "end_time": self.end,
        }
        defaults.update(kwargs)
        return DemoBooking(**defaults)

    def test_calendly_source_maps_to_calendly(self):
        booking = self._booking(source="calendly", mode="calendly")
        self.assertEqual(lead_source_from_demo_booking(booking), "calendly")

    def test_google_meet_mode_maps_to_google_meet(self):
        booking = self._booking(source="manual", mode="google_meet")
        self.assertEqual(lead_source_from_demo_booking(booking), "google_meet")

    def test_virtual_with_calendar_event_maps_to_google_meet(self):
        booking = self._booking(
            source="manual",
            mode="virtual",
            calendar_event_id="evt-123",
        )
        self.assertEqual(lead_source_from_demo_booking(booking), "google_meet")

    def test_manual_in_person_maps_to_demo_booking_not_manual(self):
        booking = self._booking(source="manual", mode="in_person")
        self.assertEqual(lead_source_from_demo_booking(booking), "demo_booking")

    def test_hubspot_mode_maps_to_crm(self):
        booking = self._booking(source="manual", mode="hubspot")
        self.assertEqual(lead_source_from_demo_booking(booking), "crm")


class DemoBookingConvertEmailOnceTests(TestCase):
    """Calendly convert must not double-fire lead_created via signal + explicit call."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name="Convert WS")
        self.user = User.objects.create_user(
            email="rep@example.com",
            password="test-pass-123",
        )
        start = timezone.now()
        self.booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Cal Invitee",
            lead_email="invitee@example.com",
            start_time=start,
            end_time=start + timezone.timedelta(minutes=30),
            source="calendly",
            mode="calendly",
        )

    @patch("apps.emails.services.trigger_service.EmailTriggerService.trigger_internal_lead_emails")
    @patch("apps.emails.services.trigger_service.EmailTriggerService.trigger_lead_emails")
    def test_calendly_convert_sends_customer_email_once(
        self, mock_lead_emails, mock_internal_emails
    ):
        mock_lead_emails.return_value = []
        mock_internal_emails.return_value = []

        lead, err = convert_demo_booking_to_lead(self.booking, self.user)

        self.assertIsNone(err)
        self.assertIsNotNone(lead)
        self.assertEqual(lead.source, "calendly")
        self.assertEqual(mock_lead_emails.call_count, 1)
        self.assertEqual(mock_lead_emails.call_args.kwargs.get("trigger_type"), "lead_created")
        # Internal may be 1 (conversion only) — signal must not add a second.
        self.assertEqual(mock_internal_emails.call_count, 1)


class DemoBookingMergeExistingContactTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Merge WS")
        self.user = User.objects.create_user(
            email="merge-rep@example.com",
            password="test-pass-123",
        )
        self.person = Person.objects.create(
            primary_email="invitee@example.com",
            full_name="Cal Invitee",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            workspace_assignment_source="explicit",
            person=self.person,
            source="form",
            first_name="Cal",
            last_name="Invitee",
            display_name="Cal Invitee",
            email="invitee@example.com",
            phone="+15551212",
            notes="Form notes",
            company="Form Co",
            custom_fields_data={"budget": "Enterprise"},
            captured_by=self.user,
        )
        start = timezone.now()
        self.booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name="Cal Invitee",
            lead_email="invitee@example.com",
            start_time=start,
            end_time=start + timezone.timedelta(minutes=30),
            source="calendly",
            mode="calendly",
            notes="Timing: next quarter",
        )

    @patch("apps.emails.services.trigger_service.EmailTriggerService.trigger_internal_lead_emails")
    @patch("apps.emails.services.trigger_service.EmailTriggerService.trigger_lead_emails")
    def test_calendly_merge_keeps_form_fields(self, mock_lead_emails, mock_internal_emails):
        mock_lead_emails.return_value = []
        mock_internal_emails.return_value = []

        lead, err = convert_demo_booking_to_lead(self.booking, self.user)

        self.assertIsNone(err)
        self.assertEqual(lead.id, self.lead.id)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)
        lead.refresh_from_db()
        self.assertEqual(lead.phone, "+15551212")
        self.assertEqual(lead.company, "Form Co")
        self.assertEqual(lead.custom_fields_data.get("budget"), "Enterprise")
        self.assertEqual(lead.source, "form")
        self.assertIn("Form notes", lead.notes)
        self.assertIn("Timing: next quarter", lead.notes)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.lead_id, self.lead.id)
        mock_lead_emails.assert_not_called()
        activity = LeadActivity.objects.get(lead=lead, action="lead_updated")
        self.assertIn("Calendly", activity.details)
        self.assertNotIn("phone", activity.changes)
        self.assertIn("Form notes", activity.changes["notes"]["old"])
        self.assertIn("Timing: next quarter", activity.changes["notes"]["new"])
