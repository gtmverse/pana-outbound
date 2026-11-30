"""Tests for workspace deletion."""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.users.models import AuthAudit, User
from apps.workspaces.models import Workspace, WorkspaceMembership


class WorkspaceDeletionTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email='owner@example.com',
            password='testpass123',
            name='Owner User',
        )
        self.admin = User.objects.create_user(
            email='admin@example.com',
            password='testpass123',
            name='Admin User',
        )
        self.workspace = Workspace.objects.create(
            name='Acme Corp',
            owner=self.owner,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )

    def test_owner_eligibility(self):
        self.client.force_authenticate(user=self.owner)
        response = self.client.get(
            f'/api/v1/workspaces/{self.workspace.id}/delete/eligibility/',
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['eligible'])
        self.assertFalse(response.data['already_scheduled'])
        self.assertIsNone(response.data['scheduled_for'])
        self.assertEqual(response.data['summary']['member_count'], 2)

    def test_non_owner_blocked(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(
            f'/api/v1/workspaces/{self.workspace.id}/delete/eligibility/',
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data['eligible'])
        self.assertEqual(response.data['blockers'][0]['type'], 'not_owner')

    @patch('apps.workspaces.services.workspace_deletion_email.notify_workspace_deletion_scheduled')
    @patch('apps.workspaces.services.workspace_deletion._cancel_stripe')
    def test_owner_can_schedule_workspace_deletion(self, _mock_cb, mock_notify):
        other_workspace = Workspace.objects.create(
            name='Other WS',
            owner=self.owner,
        )
        WorkspaceMembership.objects.create(
            workspace=other_workspace,
            user=self.owner,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )

        self.client.force_authenticate(user=self.owner)
        ws_id = self.workspace.id
        response = self.client.post(
            f'/api/v1/workspaces/{ws_id}/delete/confirm/',
            {'confirmation': 'Acme Corp'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['scheduled'])
        self.assertIn('deletion_date', response.data)
        self.assertIn(str(other_workspace.id), response.data['remaining_workspace_ids'])

        self.workspace.refresh_from_db()
        self.assertIsNotNone(self.workspace.deletion_scheduled_at)
        self.assertIsNotNone(self.workspace.deletion_cancel_token)
        mock_notify.assert_called_once()

        audit = AuthAudit.objects.filter(
            user=self.owner,
            event_type='workspace_deletion_scheduled',
        ).first()
        self.assertIsNotNone(audit)
        self.assertEqual(audit.meta['workspace_id'], str(ws_id))

    @patch('apps.workspaces.services.workspace_deletion_email.notify_workspace_deletion_scheduled')
    @patch('apps.workspaces.services.workspace_deletion._cancel_stripe')
    def test_scheduled_workspace_revokes_google_calendar_connections(self, _mock_cb, _mock_notify):
        Connection.objects.create(
            workspace=self.workspace,
            created_by=self.owner,
            provider_key='google-calendar',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(self.owner.id),
            credentials={'access_token': 'x', 'refresh_token': 'r'},
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now() + timedelta(days=1),
        )

        self.client.force_authenticate(user=self.owner)
        response = self.client.post(
            f'/api/v1/workspaces/{self.workspace.id}/delete/confirm/',
            {'confirmation': 'Acme Corp'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        conn = Connection.objects.get(workspace=self.workspace, provider_key='google-calendar')
        self.assertEqual(conn.status, ConnectionStatus.DISCONNECTED)

    def test_scheduled_workspace_blocks_workspace_scoped_api(self):
        self.workspace.deletion_scheduled_at = timezone.now() + timedelta(days=30)
        self.workspace.save(update_fields=['deletion_scheduled_at'])

        self.client.force_authenticate(user=self.owner)
        response = self.client.get(
            f'/api/v1/{self.workspace.id}/events/',
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data['code'], 'WORKSPACE_SCHEDULED_FOR_DELETION')
        self.assertIn('deletion_date', response.data)

    def test_already_scheduled_eligibility(self):
        scheduled_at = timezone.now() + timedelta(days=30)
        self.workspace.deletion_scheduled_at = scheduled_at
        self.workspace.save(update_fields=['deletion_scheduled_at'])

        self.client.force_authenticate(user=self.owner)
        response = self.client.get(
            f'/api/v1/workspaces/{self.workspace.id}/delete/eligibility/',
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data['eligible'])
        self.assertTrue(response.data['already_scheduled'])
        self.assertEqual(response.data['scheduled_for'], scheduled_at.isoformat())
        blocker_types = [b['type'] for b in response.data['blockers']]
        self.assertIn('already_scheduled', blocker_types)

    def test_wrong_confirmation_rejected(self):
        self.client.force_authenticate(user=self.owner)
        response = self.client.post(
            f'/api/v1/workspaces/{self.workspace.id}/delete/confirm/',
            {'confirmation': 'Wrong Name'},
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        self.assertIsNone(self.workspace.deletion_scheduled_at)

    def test_active_subscription_blocks_deletion(self):
        self.workspace.stripe_subscription_id = 'sub_123'
        self.workspace.subscription_status = 'active'
        self.workspace.save(update_fields=[
            'stripe_subscription_id',
            'subscription_status',
        ])

        self.client.force_authenticate(user=self.owner)
        response = self.client.get(
            f'/api/v1/workspaces/{self.workspace.id}/delete/eligibility/',
        )
        self.assertFalse(response.data['eligible'])
        self.assertEqual(response.data['blockers'][0]['type'], 'active_subscription')

    def test_scheduled_workspace_excluded_from_active_workspace(self):
        other_workspace = Workspace.objects.create(
            name='Other WS',
            owner=self.owner,
        )
        WorkspaceMembership.objects.create(
            workspace=other_workspace,
            user=self.owner,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )
        self.workspace.deletion_scheduled_at = timezone.now() + timedelta(days=30)
        self.workspace.save(update_fields=['deletion_scheduled_at'])

        self.client.force_authenticate(user=self.owner)
        response = self.client.get('/api/v1/users/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            str(response.data['active_workspace']['id']),
            str(other_workspace.id),
        )
