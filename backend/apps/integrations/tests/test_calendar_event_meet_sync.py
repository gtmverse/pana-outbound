"""Tests for Google Meet on Pana event calendar sync."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.integrations.services.calendar_service import CalendarService
from apps.types.models import EventType
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventShouldIncludeGoogleMeetTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='meet-sync@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Meet Sync WS', owner=self.user)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )

    def _event_with_format(self, format_key, *, venue_name=''):
        event_type = EventType.objects.create(
            workspace=self.workspace,
            name=f'Type {format_key}',
            metadata={'format_key': format_key},
        )
        return Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Test Event',
            event_type=event_type,
            venue_name=venue_name,
            calendar_sync_enabled=True,
        )

    def test_virtual_event_includes_meet(self):
        event = self._event_with_format('virtual')
        self.assertTrue(CalendarService.event_should_include_google_meet(event))

    def test_hybrid_event_includes_meet(self):
        event = self._event_with_format('hybrid', venue_name='Convention Center')
        self.assertTrue(CalendarService.event_should_include_google_meet(event))

    def test_in_person_event_excludes_meet(self):
        event = self._event_with_format('in_person', venue_name='Hall A')
        self.assertFalse(CalendarService.event_should_include_google_meet(event))

    def test_custom_fields_can_force_meet(self):
        event = self._event_with_format('in_person', venue_name='Hall A')
        event.custom_fields_data = {'google_meet_on_calendar_sync': True}
        self.assertTrue(CalendarService.event_should_include_google_meet(event))

    def test_custom_fields_can_disable_meet(self):
        event = self._event_with_format('virtual')
        event.custom_fields_data = {'google_meet_on_calendar_sync': False}
        self.assertFalse(CalendarService.event_should_include_google_meet(event))


class CreateCalendarEventMeetTests(TestCase):
    @patch('apps.integrations.services.calendar_service.requests.post')
    def test_create_calendar_event_requests_conference_data(self, mock_post):
        mock_response = MagicMock()
        mock_response.ok = True
        mock_response.json.return_value = {
            'id': 'gcal-1',
            'hangoutLink': 'https://meet.google.com/abc-defg-hij',
        }
        mock_post.return_value = mock_response

        result = CalendarService.create_calendar_event(
            'token',
            {
                'name': 'Webinar',
                'description': 'Desc',
                'start_date': '2026-03-01T10:00:00',
                'end_date': '2026-03-01T11:00:00',
                'timezone': 'UTC',
            },
            include_google_meet=True,
        )

        self.assertEqual(result['meeting_link'], 'https://meet.google.com/abc-defg-hij')
        mock_post.assert_called_once()
        _args, kwargs = mock_post.call_args
        payload = kwargs['json']
        params = kwargs['params']
        self.assertEqual(params['conferenceDataVersion'], 1)
        self.assertIn('conferenceData', payload)
