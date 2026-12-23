"""Tests for Google Calendar create-demo-event (Google Meet) API."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


# The endpoint answers 503 unless Google app credentials are configured (CI has none).
@override_settings(GOOGLE_OAUTH_CLIENT_ID='client-id', GOOGLE_OAUTH_CLIENT_SECRET='client-secret')
class CreateDemoEventTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='meet-demo@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Meet Demo WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='google-calendar',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(self.user.id),
            credentials={'access_token': 'tok', 'refresh_token': 'ref'},
            config={'calendar_email': 'meet@example.com'},
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.start = timezone.now() + timedelta(days=1)
        self.end = self.start + timedelta(minutes=30)

    @patch('apps.integrations.services.calendar_service.CalendarService.create_demo_event_with_meet')
    @patch('apps.integrations.services.calendar_service.CalendarService.ensure_valid_token')
    @patch('apps.integrations.services.calendar_service.CalendarService.get_workspace_google_token')
    def test_create_demo_event_returns_meet_link(
        self, mock_get_token, mock_ensure_token, mock_create
    ):
        mock_get_token.return_value = object()
        mock_ensure_token.return_value = 'valid-token'
        mock_create.return_value = {
            'calendar_event_id': 'evt-123',
            'meeting_link': 'https://meet.google.com/abc-defg-hij',
            'html_link': 'https://calendar.google.com/event?eid=abc',
        }

        response = self.client.post(
            '/api/v1/integrations/calendar/create-demo-event/',
            {
                'workspace_id': str(self.workspace.id),
                'start_time': self.start.isoformat(),
                'end_time': self.end.isoformat(),
                'attendee_email': 'lead@example.com',
                'title': 'Product demo',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.data['meeting_link'],
            'https://meet.google.com/abc-defg-hij',
        )
        mock_create.assert_called_once()

    def test_create_demo_event_requires_google_calendar_connection(self):
        Connection.objects.filter(workspace=self.workspace).delete()

        response = self.client.post(
            '/api/v1/integrations/calendar/create-demo-event/',
            {
                'workspace_id': str(self.workspace.id),
                'start_time': self.start.isoformat(),
                'end_time': self.end.isoformat(),
                'attendee_email': 'lead@example.com',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data['code'], 'google_calendar_not_connected')

    @patch('apps.integrations.services.calendar_service.CalendarService.create_demo_event_with_meet')
    @patch('apps.integrations.services.calendar_service.CalendarService.ensure_valid_token')
    @patch('apps.integrations.services.calendar_service.CalendarService.get_workspace_google_token')
    def test_create_demo_event_surfaces_google_api_error(
        self, mock_get_token, mock_ensure_token, mock_create
    ):
        from apps.integrations.services.calendar_service import GoogleCalendarApiError

        mock_get_token.return_value = object()
        mock_ensure_token.return_value = 'valid-token'
        mock_create.side_effect = GoogleCalendarApiError(
            'Failed to create Google Calendar demo event: Insufficient Permission',
            status_code=403,
        )

        response = self.client.post(
            '/api/v1/integrations/calendar/create-demo-event/',
            {
                'workspace_id': str(self.workspace.id),
                'start_time': self.start.isoformat(),
                'end_time': self.end.isoformat(),
                'attendee_email': 'lead@example.com',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data['code'], 'google_calendar_reconnect_required')
