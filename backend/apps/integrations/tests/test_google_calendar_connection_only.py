"""Google Calendar Connection-only reads (Phase 12)."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus

User = get_user_model()


class GoogleCalendarStatusTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='gcal-status@test.com', password='secret123')
        from apps.workspaces.models import Workspace, WorkspaceMembership

        self.workspace = Workspace.objects.create(name='GCal Status WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='google-calendar',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(self.user.id),
            credentials={'access_token': 'tok', 'refresh_token': 'r'},
            config={'calendar_email': 'gcal@example.com'},
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_calendar_status_uses_connection(self):
        response = self.client.get(
            '/api/v1/integrations/calendar/status/',
            {'workspace_id': str(self.workspace.id)},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertTrue(response.data[0]['is_connected'])
        self.assertEqual(response.data[0]['calendar_email'], 'gcal@example.com')
