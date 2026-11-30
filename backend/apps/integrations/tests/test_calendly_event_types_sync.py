"""Tests for Calendly event type sync and cache invalidation."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.integrations.api.calendly import (
    _event_types_need_resync,
    sync_calendly_event_types,
)
from apps.integrations.models import AuthType, CalendlyEventType, Connection, ConnectionStatus
from apps.integrations.services.credential_resolver import CalendlyOAuthAdapter
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CalendlyEventTypesSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='et-sync@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='ET Sync WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            provider_key='calendly',
            external_account_id=str(self.user.id),
            auth_type=AuthType.OAUTH2,
            credentials={'access_token': 'tok', 'refresh_token': 'ref'},
            config={
                'calendly_user_uri': 'https://api.calendly.com/users/user-a',
                'calendly_organization_uri': 'https://api.calendly.com/organizations/org-a',
            },
            status=ConnectionStatus.CONNECTED,
        )
        self.integration = CalendlyOAuthAdapter(self.connection, self.user)

    @patch('apps.integrations.api.calendly._calendly_get')
    def test_sync_prunes_stale_event_types(self, mock_get):
        CalendlyEventType.objects.create(
            workspace=self.workspace,
            calendly_event_type_uri='https://api.calendly.com/event_types/old',
            name='Old Type',
            slug='old',
            scheduling_url='https://calendly.com/old',
        )
        list_response = MagicMock()
        list_response.raise_for_status = MagicMock()
        list_response.json.return_value = {
            'collection': [
                {
                    'uri': 'https://api.calendly.com/event_types/new',
                    'name': 'New Type',
                    'slug': 'new',
                    'scheduling_url': 'https://calendly.com/new',
                    'active': True,
                },
                {
                    'uri': 'https://api.calendly.com/event_types/no-url',
                    'name': 'No URL',
                    'slug': 'no-url',
                    'scheduling_url': '',
                    'active': True,
                },
            ]
        }
        mock_get.return_value = list_response

        count = sync_calendly_event_types(self.integration, self.workspace)

        self.assertEqual(count, 1)
        uris = list(
            CalendlyEventType.objects.filter(workspace=self.workspace).values_list(
                'calendly_event_type_uri', flat=True
            )
        )
        self.assertEqual(uris, ['https://api.calendly.com/event_types/new'])
        self.connection.refresh_from_db()
        self.assertEqual(
            self.connection.config.get('event_types_calendly_user_uri'),
            'https://api.calendly.com/users/user-a',
        )

    @patch('apps.integrations.api.calendly._calendly_get')
    def test_sync_skips_inactive_event_types(self, mock_get):
        list_response = MagicMock()
        list_response.raise_for_status = MagicMock()
        list_response.json.return_value = {
            'collection': [
                {
                    'uri': 'https://api.calendly.com/event_types/active',
                    'name': 'Active',
                    'slug': 'active',
                    'scheduling_url': 'https://calendly.com/active',
                    'active': True,
                },
                {
                    'uri': 'https://api.calendly.com/event_types/inactive',
                    'name': 'Inactive',
                    'slug': 'inactive',
                    'scheduling_url': 'https://calendly.com/inactive',
                    'active': False,
                },
            ]
        }
        mock_get.return_value = list_response

        count = sync_calendly_event_types(self.integration, self.workspace)

        self.assertEqual(count, 1)
        row = CalendlyEventType.objects.get(workspace=self.workspace)
        self.assertEqual(row.name, 'Active')

    def test_event_types_need_resync_when_calendly_user_changes(self):
        CalendlyEventType.objects.create(
            workspace=self.workspace,
            calendly_event_type_uri='https://api.calendly.com/event_types/x',
            name='X',
            slug='x',
            scheduling_url='https://calendly.com/x',
        )
        self.connection.config = {
            **(self.connection.config or {}),
            'event_types_calendly_user_uri': 'https://api.calendly.com/users/old-user',
        }
        self.connection.save(update_fields=['config'])
        self.integration = CalendlyOAuthAdapter(self.connection, self.user)

        self.assertTrue(_event_types_need_resync(self.integration, self.workspace))
