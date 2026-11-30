"""Tests for unified sync engine (Phase 6)."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services.sync_engine import supports_sync, sync_connection
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SyncEngineTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='sync@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Sync WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='hubspot',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'x'},
            created_by=self.user,
        )

    def test_supports_sync_for_crm_providers(self):
        self.assertTrue(supports_sync('hubspot'))
        self.assertTrue(supports_sync('pipedrive'))
        self.assertTrue(supports_sync('salesforce'))
        self.assertTrue(supports_sync('zoho-crm'))
        self.assertTrue(supports_sync('calendly'))
        self.assertFalse(supports_sync('knowlarity'))

    @patch('apps.integrations.services.crm_sync.engine.run_sync_run')
    @patch('apps.integrations.services.crm_sync.engine.create_sync_run')
    def test_sync_hubspot_uses_crm_engine(self, mock_create, mock_run):
        from apps.events.models import Event
        from apps.integrations.models import SyncRun, SyncRunStatus

        event = Event.objects.create(
            workspace=self.workspace,
            name='Test Event',
            owner=self.user,
        )
        sync_run = SyncRun.objects.create(
            connection=self.connection,
            workspace=self.workspace,
            event=event,
            triggered_by=self.user,
            provider_key='hubspot',
            status=SyncRunStatus.QUEUED,
        )
        mock_create.return_value = sync_run
        mock_run.return_value = type('R', (), {
            'sync_run_id': str(sync_run.id),
            'status': SyncRunStatus.COMPLETED,
            'created': 1,
            'updated': 0,
            'skipped': 0,
            'failed': 0,
            'processed': 1,
            'errors': [],
            'to_dict': lambda self: {},
        })()

        result = sync_connection(
            self.connection,
            self.user,
            {'event_id': str(event.id)},
        )
        self.assertEqual(result['created'], 1)
        self.connection.refresh_from_db()

    @patch('apps.integrations.services.zohocrmservice.sync_contacts_to_leads')
    def test_sync_zoho_crm_updates_connection_timestamps(self, mock_sync):
        from apps.events.models import Event

        event = Event.objects.create(
            workspace=self.workspace,
            name='Zoho Event',
            owner=self.user,
        )
        mock_sync.return_value = {'created': 2, 'updated': 1, 'skipped': 0, 'errors': []}

        zoho_connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='zoho-crm',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'zoho-token'},
            created_by=self.user,
        )

        result = sync_connection(
            zoho_connection,
            self.user,
            {'event_id': str(event.id)},
        )

        self.assertEqual(result['created'], 2)
        self.assertEqual(result['updated'], 1)
        zoho_connection.refresh_from_db()
        self.assertIsNotNone(zoho_connection.last_sync_at)
