"""Tests for Connection-first credential resolution (Phase 10/12)."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.credential_resolver import (
    CalendlyOAuthAdapter,
    ConnectionOAuthAdapter,
    HubSpotOAuthAdapter,
    get_active_connection,
    iter_hubspot_auto_sync_targets,
    resolve_calendly_by_organization,
    resolve_calendly_integration,
    resolve_google_oauth_token,
    resolve_hubspot_auth,
    resolve_pipedrive_auth,
    set_hubspot_default_sync_event,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CredentialResolverTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='resolver@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Resolver WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )

    def test_get_active_connection_skips_disconnected(self):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.DISCONNECTED,
            credentials={'access_token': 'old'},
        )
        active = Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'live'},
            created_by=self.user,
        )
        found = get_active_connection(self.workspace.id, 'hubspot')
        self.assertEqual(found.id, active.id)

    def test_resolve_hubspot_returns_connection_adapter(self):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'from-connection', 'refresh_token': 'r'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        auth = resolve_hubspot_auth(self.workspace.id)
        self.assertIsInstance(auth, HubSpotOAuthAdapter)
        self.assertEqual(auth.access_token, 'from-connection')

    def test_resolve_hubspot_returns_none_without_connection(self):
        self.assertIsNone(resolve_hubspot_auth(self.workspace.id))

    def test_resolve_google_returns_connection_adapter(self):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='google-calendar',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'conn-google', 'refresh_token': 'r'},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        token = resolve_google_oauth_token(self.workspace, self.user)
        from apps.integrations.services.credential_resolver import ConnectionGoogleTokenAdapter

        self.assertIsInstance(token, ConnectionGoogleTokenAdapter)
        self.assertEqual(token.access_token, 'conn-google')

    def test_iter_hubspot_auto_sync_from_connection_config(self):
        from apps.events.models import Event

        event = Event.objects.create(
            workspace=self.workspace,
            name='Auto Sync Event',
            owner=self.user,
        )
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'x'},
            config={'default_sync_event_id': str(event.id)},
            created_by=self.user,
        )
        targets = list(iter_hubspot_auto_sync_targets())
        self.assertEqual(len(targets), 1)
        self.assertEqual(targets[0].event_id, str(event.id))

    def test_set_hubspot_default_sync_event_updates_connection(self):
        from apps.events.models import Event

        event = Event.objects.create(
            workspace=self.workspace,
            name='Default Event',
            owner=self.user,
        )
        connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'x'},
            created_by=self.user,
        )
        set_hubspot_default_sync_event(connection, event)
        connection.refresh_from_db()
        self.assertEqual(connection.config['default_sync_event_id'], str(event.id))

    def test_pipedrive_adapter_exposes_api_domain_from_config(self):
        from apps.integrations.services.credential_resolver import PipedriveOAuthAdapter

        Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'p', 'refresh_token': 'r'},
            config={'pipedrive_company_domain': 'acme'},
            created_by=self.user,
        )
        auth = resolve_pipedrive_auth(self.workspace.id)
        self.assertIsInstance(auth, PipedriveOAuthAdapter)
        self.assertIn('acme', auth.raw_payload.get('api_domain', ''))

    def test_resolve_calendly_returns_connection_adapter(self):
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='calendly',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'conn-cal', 'refresh_token': 'r'},
            config={
                'calendly_user_uri': 'https://api.calendly.com/users/conn',
                'calendly_email': 'user@calendly.com',
                'calendly_organization_uri': 'https://api.calendly.com/organizations/org1',
            },
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        auth = resolve_calendly_integration(self.workspace.id, self.user)
        self.assertIsInstance(auth, CalendlyOAuthAdapter)
        self.assertEqual(auth.access_token, 'conn-cal')
        self.assertEqual(auth.calendly_email, 'user@calendly.com')

    def test_resolve_calendly_by_organization(self):
        org_uri = 'https://api.calendly.com/organizations/org1'
        Connection.objects.create(
            workspace=self.workspace,
            provider_key='calendly',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'tok'},
            config={'calendly_organization_uri': org_uri},
            created_by=self.user,
        )
        auth = resolve_calendly_by_organization(org_uri)
        self.assertIsInstance(auth, CalendlyOAuthAdapter)
        self.assertEqual(auth.access_token, 'tok')
