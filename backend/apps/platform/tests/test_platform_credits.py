from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.billing.services.credits.ledger import record_usage
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership


class PlatformCreditsApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.viewer = User.objects.create_user(
            email='platform-viewer@example.com',
            name='Platform Viewer',
            password='testpass123',
        )
        self.member = User.objects.create_user(
            email='ws-owner@acme.test',
            name='Acme Owner',
            password='testpass123',
        )
        self.outsider = User.objects.create_user(
            email='outsider@example.com',
            name='Outsider',
            password='testpass123',
        )
        PlatformAdmin.objects.create(
            user=self.viewer,
            role=PlatformAdminRole.VIEWER,
        )
        self.workspace = Workspace.objects.create(
            name='Acme Events',
            slug='acme-events',
            owner=self.member,
            subscription_status='active',
            billing_price_id='Teams-USD-Monthly',
            stripe_customer_id='cust_acme',
            stripe_subscription_id='sub_acme',
            subscription_current_period_end=timezone.now(),
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.member,
            role='admin',
            is_active=True,
        )
        self.other = Workspace.objects.create(name='Other Co')
        record_usage(
            workspace_id=self.workspace.id,
            source='openai',
            raw_quantity=1000,
            feature='event_discovery',
            user_id=self.member.id,
            idempotency_key='platform:openai:1',
        )
        record_usage(
            workspace_id=self.workspace.id,
            source='apollo_people_match',
            raw_quantity=1,
            feature='lead_enrich',
            idempotency_key='platform:apollo:1',
        )

    def test_unauthenticated_is_rejected(self):
        response = self.client.get('/api/v1/platform/credits/summary/')
        self.assertIn(
            response.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )

    def test_regular_user_is_forbidden(self):
        self.client.force_authenticate(user=self.outsider)
        response = self.client.get('/api/v1/platform/credits/summary/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_viewer_can_read_summary(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get('/api/v1/platform/credits/summary/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['lifetime_debited'], '2.0000')
        self.assertEqual(response.data['workspaces_with_usage'], 1)
        sources = {row['source']: row for row in response.data['by_source']}
        self.assertEqual(sources['openai']['credits'], '1.0000')
        self.assertEqual(sources['apollo_people_match']['credits'], '1.0000')
        self.assertEqual(response.data['top_workspaces'][0]['id'], str(self.workspace.id))

    def test_search_by_workspace_id(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(
            '/api/v1/platform/workspaces/',
            {'q': str(self.workspace.id)},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(response.data['results'][0]['name'], 'Acme Events')
        self.assertEqual(
            response.data['results'][0]['credits']['lifetime_debited'],
            '2.0000',
        )

    def test_search_by_member_email(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(
            '/api/v1/platform/workspaces/',
            {'q': 'ws-owner@acme.test'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row['id'] for row in response.data['results']}
        self.assertIn(str(self.workspace.id), ids)
        self.assertNotIn(str(self.other.id), ids)

    def test_search_by_email_returns_all_workspace_roles(self):
        second = Workspace.objects.create(name='Viewer Shop', owner=self.member)
        WorkspaceMembership.objects.create(
            workspace=second,
            user=self.member,
            role='viewer',
            is_active=True,
        )
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(
            '/api/v1/platform/workspaces/',
            {'q': 'ws-owner@acme.test'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['users']), 1)
        user = response.data['users'][0]
        self.assertEqual(user['email'], 'ws-owner@acme.test')
        roles = {
            row['id']: row['matched_membership']['role']
            for row in user['workspaces']
        }
        self.assertEqual(roles[str(self.workspace.id)], 'admin')
        self.assertEqual(roles[str(second.id)], 'viewer')
        self.assertNotIn(str(self.other.id), roles)

    def test_inspect_includes_plan_members_and_credits(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(f'/api/v1/platform/workspaces/{self.workspace.id}/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['workspace']['name'], 'Acme Events')
        self.assertEqual(response.data['workspace']['owner_email'], 'ws-owner@acme.test')
        self.assertEqual(response.data['plan']['subscription_status'], 'active')
        self.assertTrue(response.data['plan']['has_active_subscription'])
        self.assertEqual(response.data['plan']['billing_price_id'], 'Teams-USD-Monthly')
        self.assertEqual(len(response.data['members']), 1)
        self.assertEqual(response.data['members'][0]['email'], 'ws-owner@acme.test')
        self.assertEqual(response.data['credits']['lifetime_debited'], '2.0000')

    def test_platform_admin_can_read_ledger_without_membership(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(
            f'/api/v1/platform/workspaces/{self.workspace.id}/credits/ledger/'
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total'], 2)
        emails = {row.get('user_email') for row in response.data['results']}
        self.assertIn('ws-owner@acme.test', emails)

    def test_missing_workspace_is_404(self):
        self.client.force_authenticate(user=self.viewer)
        response = self.client.get(
            '/api/v1/platform/workspaces/00000000-0000-0000-0000-000000000099/'
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
