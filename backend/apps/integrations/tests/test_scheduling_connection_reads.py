"""Phase 10b — Calendly scheduling and HubSpot meetings use Connection-first reads."""

from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CalendlyAvailableTimesConnectionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='cal@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Cal WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='calendly',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'conn-token', 'refresh_token': 'r'},
            config={'calendly_user_uri': 'https://api.calendly.com/users/u1'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )

    @patch('apps.integrations.api.calendly.requests.get')
    def test_available_times_uses_connection_credentials(self, mock_get):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        # Dates relative to today: a window already in the past returns no slots.
        start = timezone.now().date() + timedelta(days=7)
        end = start + timedelta(days=6)
        mock_resp.json.return_value = {'collection': [{'start_time': f'{start.isoformat()}T10:00:00Z'}]}
        mock_resp.raise_for_status = MagicMock()
        mock_get.return_value = mock_resp

        response = self.client.get(
            '/api/v1/integrations/calendly/available-times/',
            {
                'workspace_id': str(self.workspace.id),
                'event_type_uri': 'https://api.calendly.com/event_types/abc',
                'start_date': start.isoformat(),
                'end_date': end.isoformat(),
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data['slots']), 1)
        mock_get.assert_called_once()
        headers = mock_get.call_args.kwargs.get('headers') or mock_get.call_args[1].get('headers')
        self.assertEqual(headers['Authorization'], 'Bearer conn-token')


class HubSpotMeetingsConnectionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='hs-meet@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='HS Meet WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.integrations.api.hubspot.hubspot_service.fetch_all_hubspot_meeting_rows')
    @patch('apps.integrations.api.hubspot.hubspot_service.get_valid_access_token')
    def test_meetings_uses_connection_portal_id(self, mock_token, mock_fetch):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'conn-hs', 'refresh_token': 'r'},
            config={'hubspot_portal_id': 'conn-portal'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        mock_token.return_value = ('conn-hs', None)
        mock_fetch.return_value = (
            [
                {
                    'id': '1',
                    'properties': {
                        'hs_meeting_title': 'Demo',
                        'hs_meeting_start_time': str(int(timezone.now().timestamp() * 1000)),
                        'hs_meeting_end_time': str(
                            int((timezone.now() + timedelta(hours=1)).timestamp() * 1000)
                        ),
                    },
                }
            ],
            None,
        )

        with patch(
            'apps.integrations.api.hubspot.hubspot_service.meeting_rows_to_calendar_items'
        ) as mock_calendar:
            mock_calendar.return_value = [{'id': '1', 'title': 'Demo'}]
            response = self.client.get(
                '/api/v1/integrations/hubspot/meetings/',
                {
                    'workspace_id': str(self.workspace.id),
                    'sync_demo_bookings': 'false',
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['connected'])
        mock_token.assert_called_once()
        auth_arg = mock_token.call_args[0][0]
        self.assertEqual(auth_arg.access_token, 'conn-hs')
        mock_calendar.assert_called_once()
        self.assertEqual(mock_calendar.call_args[0][1], 'conn-portal')


class HubSpotMeetingLinksConnectionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='hs-links@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='HS Links WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'conn-hs', 'refresh_token': 'r'},
            config={'hubspot_portal_id': 'conn-portal'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )

    @patch('apps.integrations.api.hubspot.hubspot_service.fetch_all_hubspot_meeting_links')
    @patch('apps.integrations.api.hubspot.hubspot_service.get_valid_access_token')
    def test_meeting_links_uses_connection_credentials(self, mock_token, mock_fetch):
        mock_token.return_value = ('conn-hs', None)
        mock_fetch.return_value = (
            [
                {
                    'id': '3779484',
                    'name': 'Sales Pro Demo',
                    'slug': 'pana',
                    'link': 'https://meetings.hubspot.com/pana',
                    'type': 'PERSONAL_LINK',
                    'type_label': 'One-on-one',
                    'organizer_user_id': '2195101',
                    'organizer_name': 'Pana Outbound',
                    'default_link': True,
                    'member_user_ids': ['2195101'],
                }
            ],
            None,
        )

        response = self.client.get(
            '/api/v1/integrations/hubspot/meeting-links/',
            {'workspace_id': str(self.workspace.id)},
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['connected'])
        self.assertEqual(len(response.data['meeting_links']), 1)
        self.assertEqual(response.data['meeting_links'][0]['name'], 'Sales Pro Demo')
        mock_token.assert_called_once()
        self.assertEqual(mock_token.call_args[0][0].access_token, 'conn-hs')
        mock_fetch.assert_called_once_with('conn-hs')

    @patch('apps.integrations.api.hubspot.hubspot_service.fetch_all_hubspot_meeting_links')
    @patch('apps.integrations.api.hubspot.hubspot_service.get_valid_access_token')
    def test_meeting_links_returns_scope_error(self, mock_token, mock_fetch):
        mock_token.return_value = ('conn-hs', None)
        mock_fetch.return_value = (None, 'Could not load HubSpot scheduling pages. Reconnect.')

        response = self.client.get(
            '/api/v1/integrations/hubspot/meeting-links/',
            {'workspace_id': str(self.workspace.id)},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['meeting_links'], [])
        self.assertIn('scheduling pages', response.data['error'])


class HubSpotAvailableTimesConnectionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='hs-slots@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='HS Slots WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'conn-hs', 'refresh_token': 'r'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )

    @patch('apps.integrations.api.hubspot.hubspot_service.fetch_hubspot_meeting_availability')
    @patch('apps.integrations.api.hubspot.hubspot_service.get_valid_access_token')
    def test_available_times_returns_slots_for_day(self, mock_token, mock_fetch):
        from datetime import datetime, timezone as dt_timezone

        start = datetime(2026, 6, 18, 14, 0, tzinfo=dt_timezone.utc)
        end = datetime(2026, 6, 18, 14, 30, tzinfo=dt_timezone.utc)
        mock_token.return_value = ('conn-hs', None)
        mock_fetch.return_value = (
            {
                'isOffline': False,
                'linkAvailability': {
                    'hasMore': False,
                    'linkAvailabilityByDuration': {
                        '1800000': {
                            'meetingDurationMillis': 1800000,
                            'availabilities': [
                                {
                                    'startMillisUtc': int(start.timestamp() * 1000),
                                    'endMillisUtc': int(end.timestamp() * 1000),
                                }
                            ],
                        }
                    },
                },
            },
            None,
        )

        response = self.client.get(
            '/api/v1/integrations/hubspot/available-times/',
            {
                'workspace_id': str(self.workspace.id),
                'slug': 'pana',
                'start_date': '2026-06-18',
                'timezone': 'UTC',
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['connected'])
        self.assertEqual(len(response.data['slots']), 1)
        self.assertEqual(response.data['durations'][0]['minutes'], 30)
        mock_fetch.assert_called_once()
        self.assertEqual(mock_fetch.call_args[0][1], 'pana')
