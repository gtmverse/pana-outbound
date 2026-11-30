"""Tests for demo booking external sync on update/delete."""

from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.leads.models import DemoBooking
from apps.leads.services.demo_booking_external_sync import (
    sync_demo_booking_after_update,
    sync_demo_booking_before_delete,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DemoBookingExternalSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="demo-sync@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Sync WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.start = timezone.now() + timedelta(days=1)
        self.end = self.start + timedelta(hours=1)

    def _booking(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "lead_name": "Jane Doe",
            "lead_email": "jane@example.com",
            "event_name": "Product demo",
            "start_time": self.start,
            "end_time": self.end,
            "timezone": "UTC",
            "status": "scheduled",
            "source": "manual",
            "mode": "google_meet",
            "meeting_link": "https://meet.google.com/abc-defg-hij",
            "calendar_event_id": "gcal-event-1",
            "created_by": self.user,
        }
        defaults.update(kwargs)
        return DemoBooking.objects.create(**defaults)

    @patch(
        "apps.leads.services.demo_booking_external_sync.CalendarService.update_demo_event_with_meet"
    )
    @patch(
        "apps.leads.services.demo_booking_external_sync.CalendarService.get_workspace_google_token"
    )
    @patch(
        "apps.leads.services.demo_booking_external_sync.CalendarService.ensure_valid_token",
        return_value="token",
    )
    @patch("apps.leads.services.demo_booking_external_sync.sync_demo_booking_to_hubspot")
    def test_update_syncs_google_calendar_on_time_change(
        self,
        mock_hubspot,
        _mock_token,
        mock_get_oauth,
        mock_update_gcal,
    ):
        mock_get_oauth.return_value = MagicMock()
        mock_update_gcal.return_value = {"meeting_link": "https://meet.google.com/abc-defg-hij"}
        mock_hubspot.return_value = (None, None)

        booking = self._booking()
        booking.start_time = self.start + timedelta(hours=2)
        booking.end_time = self.end + timedelta(hours=2)
        booking.save()

        warnings = sync_demo_booking_after_update(
            self.workspace,
            booking,
            self.user,
            time_changed=True,
            title_changed=False,
            status_changed=False,
        )

        self.assertEqual(warnings, [])
        mock_update_gcal.assert_called_once()

    @patch(
        "apps.leads.services.demo_booking_external_sync.CalendarService.delete_calendar_event",
        return_value=True,
    )
    @patch(
        "apps.leads.services.demo_booking_external_sync.CalendarService.get_workspace_google_token"
    )
    @patch(
        "apps.leads.services.demo_booking_external_sync.CalendarService.ensure_valid_token",
        return_value="token",
    )
    @patch("apps.leads.services.demo_booking_external_sync.cancel_demo_booking_in_hubspot")
    def test_delete_syncs_google_and_hubspot(
        self,
        mock_hubspot_cancel,
        _mock_token,
        mock_get_oauth,
        mock_delete_gcal,
    ):
        mock_get_oauth.return_value = MagicMock()
        mock_hubspot_cancel.return_value = None

        booking = self._booking(hubspot_meeting_id="hs-meet-1")
        warnings = sync_demo_booking_before_delete(self.workspace, booking, self.user)

        self.assertEqual(warnings, [])
        mock_delete_gcal.assert_called_once()
        mock_hubspot_cancel.assert_called_once()

    @patch(
        "apps.leads.services.demo_booking_external_sync.cancel_calendly_scheduled_event",
        return_value=(True, None),
    )
    @patch(
        "apps.leads.services.demo_booking_external_sync.resolve_calendly_for_booking"
    )
    @patch("apps.leads.services.demo_booking_external_sync.cancel_demo_booking_in_hubspot")
    def test_update_cancel_status_syncs_calendly(
        self,
        mock_hubspot_cancel,
        mock_resolve_calendly,
        mock_cancel_calendly,
    ):
        mock_resolve_calendly.return_value = MagicMock()
        mock_hubspot_cancel.return_value = None

        booking = self._booking(
            source="calendly",
            mode="calendly",
            calendar_event_id="",
            calendly_event_uri="https://api.calendly.com/scheduled_events/evt-1",
            calendly_event_type_uri="https://api.calendly.com/event_types/et-1",
        )
        booking.status = "cancelled"
        booking.save()

        warnings = sync_demo_booking_after_update(
            self.workspace,
            booking,
            self.user,
            time_changed=False,
            title_changed=False,
            status_changed=True,
        )

        self.assertEqual(warnings, [])
        mock_cancel_calendly.assert_called_once()
