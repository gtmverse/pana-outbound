"""Individual integrations (e.g. Google Calendar) never expose or resolve another member's account."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.credential_resolver import get_active_connection
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class PerUserConnectionIsolationTests(TestCase):
    def setUp(self):
        self.me = User.objects.create_user(email='me@test.com', password='secret123')
        self.other = User.objects.create_user(email='other@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Iso WS')
        for user in (self.me, self.other):
            WorkspaceMembership.objects.create(
                workspace=self.workspace, user=user, is_active=True, role='admin'
            )
        self.other_gcal = self._connect('google-calendar', self.other, {'calendar_email': 'o@g.com'})
        self.other_calendly = self._connect('calendly', self.other, {'calendly_email': 'paid@c.com'})
        self.client = APIClient()
        self.client.force_authenticate(self.me)

    def _connect(self, provider_key, user, config):
        return Connection.objects.create(
            workspace=self.workspace,
            provider_key=provider_key,
            auth_type=AuthType.OAUTH2,
            external_account_id=str(user.id),
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'a', 'refresh_token': 'r'},
            config=config,
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=user,
        )

    def test_resolver_does_not_fall_back_to_other_member_for_per_user_provider(self):
        self.assertIsNone(get_active_connection(self.workspace.id, 'google-calendar', user=self.me))
        self.assertEqual(
            get_active_connection(self.workspace.id, 'google-calendar', user=self.other),
            self.other_gcal,
        )

    def test_resolver_still_shares_workspace_provider(self):
        self.assertEqual(
            get_active_connection(self.workspace.id, 'calendly', user=self.me),
            self.other_calendly,
        )

    def test_connections_list_hides_other_members_per_user_connections(self):
        mine = self._connect('google-calendar', self.me, {'calendar_email': 'me@g.com'})
        resp = self.client.get(f'/api/v1/{self.workspace.id}/integrations/connections/')
        self.assertEqual(resp.status_code, 200)
        ids = {row['id'] for row in resp.data['results']}
        self.assertIn(str(mine.id), ids)
        self.assertIn(str(self.other_calendly.id), ids)
        self.assertNotIn(str(self.other_gcal.id), ids)

    def test_catalog_connected_flag_is_per_user(self):
        resp = self.client.get(f'/api/v1/{self.workspace.id}/integrations/catalog/')
        self.assertEqual(resp.status_code, 200)
        by_key = {p['key']: p for p in resp.data['providers']}
        self.assertFalse(by_key['google-calendar']['connected'])
        self.assertTrue(by_key['calendly']['connected'])

    def test_connection_detail_hides_other_members_per_user_connection(self):
        resp = self.client.get(f'/api/v1/integrations/connections/{self.other_gcal.id}/')
        self.assertEqual(resp.status_code, 404)
