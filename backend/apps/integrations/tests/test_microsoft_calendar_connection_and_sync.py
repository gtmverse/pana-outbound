"""Microsoft Calendar connection and two-way synchronization tests."""

from datetime import timedelta
from unittest.mock import patch, MagicMock

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.leads.models import DemoBooking
from apps.events.models import Event

User = get_user_model()


class MicrosoftCalendarSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='ms-sync@test.com', password='secret123')
        from apps.workspaces.models import Workspace, WorkspaceMembership

        self.workspace = Workspace.objects.create(name='MS Sync WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )

        # Connection for Microsoft Calendar
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='microsoft-calendar',
            auth_type=AuthType.OAUTH2,
            external_account_id='ms-acc-123',
            credentials={'access_token': 'ms-tok', 'refresh_token': 'ms-refresh'},
            config={'calendar_email': 'ms@example.com'},
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('requests.request')
    def test_demo_booking_update_syncs_to_microsoft(self, mock_request):
        # Mock success response from Microsoft Graph
        mock_response = MagicMock()
        mock_response.ok = True
        mock_response.status_code = 200
        mock_response.content = b'{"id": "ms-evt-999", "webLink": "https://outlook.live.com/evt", "onlineMeeting": {"joinUrl": "https://teams.microsoft.com/j"}}'
        mock_response.json.return_value = {
            "id": "ms-evt-999",
            "webLink": "https://outlook.live.com/evt",
            "onlineMeeting": {"joinUrl": "https://teams.microsoft.com/j"}
        }
        mock_request.return_value = mock_response

        # Create Demo Booking with microsoft provider and calendar_event_id
        booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name='John Doe',
            lead_email='john@example.com',
            start_time=timezone.now() + timedelta(days=1),
            end_time=timezone.now() + timedelta(days=1, hours=1),
            timezone='UTC',
            calendar_provider='microsoft',
            calendar_event_id='ms-evt-999',
            calendar_sync_status='success',
            mode='microsoft_teams',
        )

        # Update Demo Booking via API
        response = self.client.put(
            f'/api/v1/demo-bookings/{booking.id}/update/',
            {
                'event_name': 'Rescheduled Teams Call',
                'notes': 'Rescheduled from yesterday',
            },
            format='json'
        )
        self.assertEqual(response.status_code, 200)

        # Assert requests.request was called for PATCH
        mock_request.assert_called()
        patch_call = [call for call in mock_request.call_args_list if call.kwargs.get('method') == 'PATCH' or call.args[0] == 'PATCH']
        self.assertTrue(len(patch_call) > 0)
        
        # Verify call parameters
        url = patch_call[0].kwargs.get('url') or patch_call[0].args[1]
        self.assertIn('/me/events/ms-evt-999', url)
        
        payload = patch_call[0].kwargs.get('json')
        self.assertEqual(payload['subject'], 'Rescheduled Teams Call')
        self.assertEqual(payload['body']['content'], 'Rescheduled from yesterday')

    @patch('requests.delete')
    def test_demo_booking_delete_syncs_to_microsoft(self, mock_delete):
        mock_response = MagicMock()
        mock_response.ok = True
        mock_response.status_code = 204
        mock_delete.return_value = mock_response

        booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead_name='John Doe',
            lead_email='john@example.com',
            start_time=timezone.now() + timedelta(days=1),
            end_time=timezone.now() + timedelta(days=1, hours=1),
            timezone='UTC',
            calendar_provider='microsoft',
            calendar_event_id='ms-evt-999',
            calendar_sync_status='success',
            mode='microsoft_teams',
        )

        # Delete Demo Booking via API
        response = self.client.delete(
            f'/api/v1/demo-bookings/{booking.id}/delete/',
        )
        self.assertEqual(response.status_code, 200)

        # Assert requests.delete was called
        mock_delete.assert_called_once()
        url = mock_delete.call_args[0][0]
        self.assertIn('/me/events/ms-evt-999', url)

    @patch('requests.request')
    def test_event_update_syncs_to_microsoft(self, mock_request):
        mock_response = MagicMock()
        mock_response.ok = True
        mock_response.status_code = 200
        mock_response.content = b'{"id": "ms-evt-777", "webLink": "https://outlook.live.com/evt", "onlineMeeting": {"joinUrl": "https://teams.microsoft.com/j"}}'
        mock_response.json.return_value = {
            "id": "ms-evt-777",
            "webLink": "https://outlook.live.com/evt",
            "onlineMeeting": {"joinUrl": "https://teams.microsoft.com/j"}
        }
        mock_request.return_value = mock_response

        # Create Event
        event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Original Workshop Name',
            start_date=(timezone.now() + timedelta(days=2)).date(),
            start_time=timezone.now().time(),
            end_date=(timezone.now() + timedelta(days=2)).date(),
            end_time=(timezone.now() + timedelta(days=2, hours=2)).time(),
            timezone='UTC',
            microsoft_calendar_event_id='ms-evt-777',
            calendar_sync_enabled=True,
        )

        # Update Event via API
        response = self.client.patch(
            f'/api/v1/{self.workspace.id}/events/{event.id}/',
            {
                'name': 'Updated Workshop Name',
            },
            format='json'
        )
        self.assertEqual(response.status_code, 200)

        # Verify requests.request was called for PATCH
        patch_call = [call for call in mock_request.call_args_list if call.kwargs.get('method') == 'PATCH' or call.args[0] == 'PATCH']
        self.assertTrue(len(patch_call) > 0)
        url = patch_call[0].kwargs.get('url') or patch_call[0].args[1]
        self.assertIn('/me/events/ms-evt-777', url)
        payload = patch_call[0].kwargs.get('json')
        self.assertEqual(payload['subject'], 'Updated Workshop Name')

    @patch('requests.delete')
    def test_event_delete_syncs_to_microsoft(self, mock_delete):
        mock_response = MagicMock()
        mock_response.ok = True
        mock_response.status_code = 204
        mock_delete.return_value = mock_response

        # Create Event
        event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Delete Me Event',
            start_date=(timezone.now() + timedelta(days=2)).date(),
            start_time=timezone.now().time(),
            end_date=(timezone.now() + timedelta(days=2)).date(),
            end_time=(timezone.now() + timedelta(days=2, hours=2)).time(),
            timezone='UTC',
            microsoft_calendar_event_id='ms-evt-777',
            calendar_sync_enabled=True,
        )

        # Delete Event via API
        response = self.client.delete(
            f'/api/v1/{self.workspace.id}/events/{event.id}/',
        )
        self.assertEqual(response.status_code, 204)

        # Assert requests.delete was called
        mock_delete.assert_called_once()
        url = mock_delete.call_args[0][0]
        self.assertIn('/me/events/ms-evt-777', url)
