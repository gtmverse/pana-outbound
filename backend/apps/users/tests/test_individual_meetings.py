from datetime import datetime, timezone as dt_timezone
from unittest.mock import Mock, patch

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

FROZEN = datetime(2026, 9, 24, 12, 0, tzinfo=dt_timezone.utc)


def _google_response(payload):
    response = Mock()
    response.status_code = 200
    response.raise_for_status.return_value = None
    response.json.return_value = payload
    return response


@override_settings(RATELIMIT_ENABLE=False)
class IndividualMeetingApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="meetings-owner@example.com", password="password")
        self.workspace = Workspace.objects.create(name="Meetings WS", owner=self.user)
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role="owner", is_active=True
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/users/workspaces/{self.workspace.id}/meetings/"

    @patch("apps.users.api.individual_meetings.requests.get")
    @patch("apps.users.api.individual_meetings.CalendarService.ensure_valid_token")
    @patch("apps.users.api.individual_meetings.CalendarService.get_workspace_google_token", return_value=None)
    def test_disconnected_calendar_does_not_call_google(self, _token, ensure_token, google_get):
        listed = self.client.get(self.url)
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data, {"connected": False, "results": []})

        summary = self.client.get(f"{self.url}summary/")
        self.assertEqual(summary.status_code, 200)
        self.assertFalse(summary.data["connected"])
        self.assertEqual(summary.data["today"], 0)
        google_get.assert_not_called()
        ensure_token.assert_not_called()

    @patch("apps.users.api.individual_meetings.timezone.now", return_value=FROZEN)
    @patch("apps.users.api.individual_meetings.requests.get")
    @patch("apps.users.api.individual_meetings.CalendarService.ensure_valid_token", return_value="token")
    @patch("apps.users.api.individual_meetings.CalendarService.get_workspace_google_token", return_value=Mock())
    def test_list_and_summary_use_the_workspace_google_token(self, _token, _ensure, google_get, _now):
        google_get.return_value = _google_response(
            {
                "items": [
                    {
                        "id": "evt-today",
                        "summary": "Intro",
                        "status": "confirmed",
                        "start": {"dateTime": "2026-09-24T15:00:00Z"},
                        "end": {"dateTime": "2026-09-24T15:30:00Z"},
                        "attendees": [{"email": "a@example.com"}],
                        "location": "Cafe",
                    },
                    {
                        "id": "evt-earlier",
                        "summary": "Planning",
                        "status": "confirmed",
                        "start": {"dateTime": "2026-09-10T09:00:00Z"},
                        "end": {"dateTime": "2026-09-10T09:30:00Z"},
                    },
                    {
                        "id": "evt-cancelled",
                        "summary": "Dropped",
                        "status": "cancelled",
                        "start": {"dateTime": "2026-09-24T16:00:00Z"},
                        "end": {"dateTime": "2026-09-24T16:30:00Z"},
                    },
                ]
            }
        )
        listed = self.client.get(self.url, {"timezone": "UTC"})
        self.assertEqual(listed.status_code, 200, listed.data)
        self.assertTrue(listed.data["connected"])
        self.assertEqual([row["id"] for row in listed.data["results"]], ["evt-today", "evt-earlier"])
        self.assertEqual(listed.data["results"][0]["attendees"], ["a@example.com"])
        self.assertEqual(google_get.call_args.kwargs["headers"]["Authorization"], "Bearer token")

        summary = self.client.get(f"{self.url}summary/", {"timezone": "UTC"})
        self.assertEqual(summary.status_code, 200, summary.data)
        self.assertEqual(summary.data["today"], 1)
        self.assertEqual(summary.data["upcoming"], 1)
        self.assertEqual(summary.data["this_month"], 2)

    @patch("apps.users.api.individual_meetings.CalendarService.create_calendar_event")
    @patch("apps.users.api.individual_meetings.CalendarService.ensure_valid_token", return_value="token")
    @patch("apps.users.api.individual_meetings.CalendarService.get_workspace_google_token", return_value=Mock())
    def test_create_sends_the_meeting_to_google_calendar(self, _token, _ensure, create_event):
        create_event.return_value = {
            "id": "evt-new",
            "summary": "Demo",
            "start": {"dateTime": "2026-09-25T15:00:00+00:00"},
            "end": {"dateTime": "2026-09-25T15:30:00+00:00"},
            "hangoutLink": "https://meet.google.com/abc-defg-hij",
        }
        response = self.client.post(
            self.url,
            {
                "title": "Demo",
                "start": "2026-09-25T15:00:00Z",
                "end": "2026-09-25T15:30:00Z",
                "location": "Office",
                "attendees": ["guest@example.com"],
                "add_meet_link": True,
                "timezone": "UTC",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["id"], "evt-new")
        self.assertEqual(response.data["meet_link"], "https://meet.google.com/abc-defg-hij")
        args, kwargs = create_event.call_args
        self.assertEqual(args[0], "token")
        self.assertEqual(args[1]["name"], "Demo")
        self.assertEqual(args[1]["venue_name"], "Office")
        self.assertEqual(args[1]["invited_users"], ["guest@example.com"])
        self.assertTrue(kwargs["include_google_meet"])

    @patch("apps.users.api.individual_meetings.requests.patch")
    @patch("apps.users.api.individual_meetings.requests.get")
    @patch("apps.users.api.individual_meetings.CalendarService.update_calendar_event")
    @patch("apps.users.api.individual_meetings.CalendarService.ensure_valid_token", return_value="token")
    @patch("apps.users.api.individual_meetings.CalendarService.get_workspace_google_token", return_value=Mock())
    def test_update_patches_the_google_event(self, _token, _ensure, update_event, google_get, google_patch):
        google_get.return_value = _google_response(
            {
                "id": "evt-1",
                "summary": "Demo",
                "start": {"dateTime": "2026-09-25T15:00:00Z"},
                "end": {"dateTime": "2026-09-25T15:30:00Z"},
            }
        )
        update_event.return_value = {
            "id": "evt-1",
            "summary": "Demo updated",
            "start": {"dateTime": "2026-09-25T16:00:00Z"},
            "end": {"dateTime": "2026-09-25T16:30:00Z"},
        }
        google_patch.return_value = _google_response(
            {
                "id": "evt-1",
                "summary": "Demo updated",
                "start": {"dateTime": "2026-09-25T16:00:00Z"},
                "end": {"dateTime": "2026-09-25T16:30:00Z"},
                "attendees": [{"email": "guest@example.com"}],
            }
        )
        response = self.client.patch(
            f"{self.url}evt-1/",
            {
                "title": "Demo updated",
                "start": "2026-09-25T16:00:00Z",
                "end": "2026-09-25T16:30:00Z",
                "attendees": ["guest@example.com"],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["title"], "Demo updated")
        update_event.assert_called_once()
        self.assertEqual(update_event.call_args.args[1], "evt-1")
        self.assertEqual(update_event.call_args.args[2]["name"], "Demo updated")
        google_patch.assert_called_once()
