"""Tests for unified CRM sync engine."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus, SyncRun, SyncRunStatus
from apps.integrations.services.crm_sync.engine import run_sync_run, start_crm_contact_sync
from apps.integrations.services.crm_sync.registry import supports_crm_contact_sync
from apps.integrations.services.crm_sync.types import CanonicalContact, ContactPage
from apps.integrations.services.sync_engine import supports_sync, sync_connection
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CrmSyncRegistryTests(TestCase):
    def test_supports_crm_providers(self):
        self.assertTrue(supports_crm_contact_sync('hubspot'))
        self.assertTrue(supports_crm_contact_sync('pipedrive'))
        self.assertTrue(supports_crm_contact_sync('salesforce'))
        self.assertFalse(supports_crm_contact_sync('calendly'))


class CrmSyncEngineTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='crm-sync@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='CRM Sync WS')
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
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Sync Event',
            owner=self.user,
        )

    def test_supports_sync_includes_crm(self):
        self.assertTrue(supports_sync('hubspot'))
        self.assertTrue(supports_sync('calendly'))

    @patch('apps.integrations.services.crm_sync.engine.get_crm_sync_adapter')
    def test_run_sync_run_creates_and_updates_leads(self, mock_get_adapter):
        adapter = MagicMock()
        adapter.default_page_size.return_value = 100
        adapter.fetch_contacts_page.side_effect = [
            ContactPage(
                records=[
                    CanonicalContact(
                        crm_id='hs-1',
                        email='alice@example.com',
                        first_name='Alice',
                        last_name='Smith',
                        display_name='Alice Smith',
                    ),
                ],
                has_more=False,
            ),
        ]
        mock_get_adapter.return_value = adapter

        sync_run = SyncRun.objects.create(
            connection=self.connection,
            workspace=self.workspace,
            event=self.event,
            triggered_by=self.user,
            provider_key='hubspot',
            status=SyncRunStatus.QUEUED,
        )

        result = run_sync_run(str(sync_run.id))
        self.assertEqual(result.status, SyncRunStatus.COMPLETED)
        self.assertEqual(result.created, 1)

        sync_run.refresh_from_db()
        self.assertEqual(sync_run.created_count, 1)
        self.assertEqual(sync_run.processed, 1)

        from apps.leads.models import Lead

        lead = Lead.objects.get(workspace=self.workspace, email='alice@example.com')
        self.assertEqual(lead.source, 'hubspot')
        self.assertEqual(lead.status, 'new')

    @patch('apps.integrations.tasks.run_crm_sync_run_task')
    def test_start_crm_contact_sync_queues_background(self, mock_task):
        result = start_crm_contact_sync(
            self.connection,
            self.user,
            {'event_id': str(self.event.id)},
            queue=True,
        )
        sync_run_id = result['id']
        mock_task.delay.assert_called_once_with(sync_run_id)
        self.assertEqual(result['status'], 'queued')

    @patch('apps.integrations.services.crm_sync.engine.run_sync_run')
    def test_sync_connection_uses_crm_engine(self, mock_run):
        sync_run = SyncRun.objects.create(
            connection=self.connection,
            workspace=self.workspace,
            event=self.event,
            triggered_by=self.user,
            provider_key='hubspot',
            status=SyncRunStatus.QUEUED,
        )
        mock_run.return_value = MagicMock(
            sync_run_id=str(sync_run.id),
            status=SyncRunStatus.COMPLETED,
            created=2,
            updated=1,
            skipped=0,
            failed=0,
            processed=3,
            errors=[],
            to_dict=lambda: {'created': 2, 'updated': 1, 'skipped': 0, 'failed': 0, 'processed': 3},
        )

        with patch(
            'apps.integrations.services.crm_sync.engine.create_sync_run',
            return_value=sync_run,
        ):
            result = sync_connection(
                self.connection,
                self.user,
                {'event_id': str(self.event.id)},
            )
        self.assertEqual(result.get('created'), 2)
        self.assertEqual(result.get('updated'), 1)

    @patch('apps.integrations.services.crm_sync.engine.get_crm_sync_adapter')
    def test_hubspot_sync_without_event(self, mock_get_adapter):
        adapter = MagicMock()
        adapter.default_page_size.return_value = 100
        adapter.fetch_contacts_page.side_effect = [
            ContactPage(
                records=[
                    CanonicalContact(
                        crm_id='hs-eventless-1',
                        email='bob@example.com',
                        first_name='Bob',
                        last_name='Jones',
                        display_name='Bob Jones',
                    ),
                ],
                has_more=False,
            ),
        ]
        mock_get_adapter.return_value = adapter

        sync_run = SyncRun.objects.create(
            connection=self.connection,
            workspace=self.workspace,
            event=None,
            triggered_by=self.user,
            provider_key='hubspot',
            status=SyncRunStatus.QUEUED,
        )

        result = run_sync_run(str(sync_run.id))
        self.assertEqual(result.status, SyncRunStatus.COMPLETED)
        self.assertEqual(result.created, 1)

        from apps.leads.models import Lead

        lead = Lead.objects.get(workspace=self.workspace, email='bob@example.com')
        self.assertEqual(lead.source, 'hubspot')
        self.assertIsNone(lead.event)

    def test_start_crm_contact_sync_requires_event_for_other_providers(self):
        pipedrive_conn = Connection.objects.create(
            workspace=self.workspace,
            provider_key='pipedrive',
            auth_type=AuthType.OAUTH2,
            external_account_id='',
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'x'},
            created_by=self.user,
        )
        with self.assertRaises(ValueError):
            start_crm_contact_sync(pipedrive_conn, self.user, {})

