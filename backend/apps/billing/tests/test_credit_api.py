from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.billing.services.credits.ledger import record_usage
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CreditApiTests(TestCase):
    def setUp(self):
        self.member = User.objects.create_user(
            email='credit-member@example.com',
            password='testpass123',
        )
        self.outsider = User.objects.create_user(
            email='credit-outsider@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Credit API WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.member,
            role='admin',
            is_active=True,
        )
        self.client = APIClient()
        self.balance_url = f'/api/v1/{self.workspace.id}/credits/balance/'
        self.ledger_url = f'/api/v1/{self.workspace.id}/credits/ledger/'

    def test_member_can_read_balance(self):
        record_usage(
            workspace_id=self.workspace.id,
            source='apollo_people_match',
            raw_quantity=1,
            idempotency_key='api:apollo:1',
        )
        self.client.force_authenticate(user=self.member)
        response = self.client.get(self.balance_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['lifetime_debited'], '1.0000')
        self.assertEqual(response.data['balance'], '-1.0000')

    def test_member_can_list_ledger(self):
        record_usage(
            workspace_id=self.workspace.id,
            source='openai',
            raw_quantity=500,
            feature='event_discovery',
            idempotency_key='api:openai:1',
        )
        self.client.force_authenticate(user=self.member)
        response = self.client.get(self.ledger_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total'], 1)
        self.assertEqual(response.data['results'][0]['source'], 'openai')
        self.assertEqual(response.data['results'][0]['feature'], 'event_discovery')

    def test_outsider_is_forbidden(self):
        self.client.force_authenticate(user=self.outsider)
        response = self.client.get(self.balance_url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_balance_read_grants_plan_credits(self):
        solo = Workspace.objects.create(
            name='Solo credits',
            plan_tier='individual_solo',
            plan_segment='individual',
            subscription_status='active',
        )
        WorkspaceMembership.objects.create(
            workspace=solo,
            user=self.member,
            role='admin',
            is_active=True,
        )
        self.client.force_authenticate(user=self.member)
        url = f'/api/v1/{solo.id}/credits/balance/'
        first = self.client.get(url)
        second = self.client.get(url)
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertEqual(first.data['balance'], '100.0000')
        self.assertEqual(first.data['plan_balance'], '100.0000')
        self.assertEqual(second.data['balance'], '100.0000')

    def test_unauthenticated_is_rejected(self):
        response = self.client.get(self.balance_url)
        self.assertIn(
            response.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )
