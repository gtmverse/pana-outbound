from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from apps.developers.models import WorkspaceAccessToken, WorkspaceWebhook
from apps.developers.services.tokens import create_workspace_access_token, hash_access_token
from apps.developers.services.webhook_delivery import (
    subscription_keys_for_event,
    validate_event_types,
    webhooks_for_event,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DeveloperServicesTests(TestCase):
    def test_subscription_keys_include_aliases(self):
        keys = subscription_keys_for_event('lead.status_changed')
        self.assertIn('lead.status_changed', keys)
        self.assertIn('lead.updated', keys)

    def test_validate_event_types_rejects_empty(self):
        with self.assertRaises(ValueError):
            validate_event_types([])

    def test_access_token_hash_is_stable(self):
        self.assertEqual(
            hash_access_token('pat_test'),
            hash_access_token('pat_test'),
        )


class DeveloperAPITests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='admin@example.com',
            password='password123',
            name='Admin User',
        )
        self.other = User.objects.create_user(
            email='member@example.com',
            password='password123',
            name='Member User',
        )
        self.workspace = Workspace.objects.create(name='Dev WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.other,
            role='viewer',
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.base = f'/api/v1/{self.workspace.id}/developers'

    def test_create_and_list_access_token(self):
        res = self.client.post(
            f'{self.base}/access-tokens/',
            {'name': 'CI token'},
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(res.data['token'].startswith('pat_'))
        self.assertEqual(res.data['name'], 'CI token')

        listed = self.client.get(f'{self.base}/access-tokens/')
        self.assertEqual(listed.status_code, status.HTTP_200_OK)
        self.assertEqual(len(listed.data), 1)
        self.assertNotIn('token', listed.data[0])

    def test_non_admin_cannot_create_token(self):
        self.client.force_authenticate(user=self.other)
        res = self.client.post(
            f'{self.base}/access-tokens/',
            {'name': 'Nope'},
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_create_webhook_requires_events(self):
        res = self.client.post(
            f'{self.base}/webhooks/',
            {
                'target_url': 'https://example.com/hook',
                'events': [],
            },
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_create_webhook_success(self):
        res = self.client.post(
            f'{self.base}/webhooks/',
            {
                'target_url': 'https://example.com/hook',
                'events': ['lead.created', 'task.assigned'],
            },
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(res.data['events']), 2)
        hook = WorkspaceWebhook.objects.get(pk=res.data['id'])
        self.assertTrue(hook.signing_secret)

    def test_webhook_events_metadata(self):
        res = self.client.get(f'{self.base}/webhook-events/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(any(item['id'] == 'lead.created' for item in res.data))

    def test_delete_access_token_soft_deactivates(self):
        record, raw = create_workspace_access_token(
            workspace=self.workspace,
            created_by=self.user,
            name='Delete me',
        )
        res = self.client.delete(f'{self.base}/access-tokens/{record.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        record.refresh_from_db()
        self.assertFalse(record.is_active)

    def test_webhooks_for_event_query(self):
        hook = WorkspaceWebhook.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            target_url='https://example.com/hook',
            signing_secret='secret',
        )
        hook.events.create(event_type='lead.updated')
        matched = list(webhooks_for_event(self.workspace.id, 'lead.status_changed'))
        self.assertEqual(len(matched), 1)
