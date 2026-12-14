"""One-time AI credit pack catalog, checkout, and webhook grant."""

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing.catalog import (
    credit_packs_for_api,
    credits_for_pack_lookup_key,
    is_credit_pack_lookup_key,
)
from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.credit_packs import grant_stripe_credit_pack
from apps.billing.services.credits.queries import get_workspace_credit_balance
from apps.billing.webhooks import handle_stripe_event
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CreditPackCatalogTests(TestCase):
    def test_ladder_keys_and_amounts(self):
        self.assertTrue(is_credit_pack_lookup_key('addon_credits_1000_usd'))
        self.assertEqual(credits_for_pack_lookup_key('addon_credits_1000_usd'), 1000)
        self.assertEqual(credits_for_pack_lookup_key('addon_credits_5000_usd'), 5000)
        self.assertEqual(credits_for_pack_lookup_key('addon_credits_10000_usd'), 10000)
        self.assertEqual(credits_for_pack_lookup_key('addon_credits_25000_usd'), 25000)

        packs = credit_packs_for_api(currency='USD')
        self.assertEqual(
            [p['lookup_key'] for p in packs],
            [
                'addon_credits_1000_usd',
                'addon_credits_5000_usd',
                'addon_credits_10000_usd',
                'addon_credits_25000_usd',
            ],
        )
        by_key = {p['lookup_key']: p for p in packs}
        self.assertEqual(by_key['addon_credits_1000_usd']['unit_amount'], 2900)
        self.assertEqual(by_key['addon_credits_5000_usd']['unit_amount'], 12900)
        self.assertEqual(by_key['addon_credits_10000_usd']['unit_amount'], 22900)
        self.assertEqual(by_key['addon_credits_25000_usd']['unit_amount'], 49900)

    def test_plan_keys_are_not_packs(self):
        self.assertFalse(is_credit_pack_lookup_key('team_business_usd_monthly'))
        self.assertFalse(is_credit_pack_lookup_key('addon_user_business_usd_monthly'))


class CreditPackGrantTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Pack WS')

    def test_grant_is_idempotent_per_session(self):
        first = grant_stripe_credit_pack(
            workspace=self.workspace,
            credits=1000,
            checkout_session_id='cs_test_pack_1',
            lookup_key='addon_credits_1000_usd',
        )
        second = grant_stripe_credit_pack(
            workspace=self.workspace,
            credits=1000,
            checkout_session_id='cs_test_pack_1',
            lookup_key='addon_credits_1000_usd',
        )
        self.assertIsNotNone(first)
        self.assertEqual(first.id, second.id)
        bal = get_workspace_credit_balance(self.workspace.id)
        self.assertEqual(Decimal(str(bal['balance'])), Decimal('1000'))
        self.assertEqual(
            CreditLedgerEntry.objects.filter(
                workspace=self.workspace,
                source='stripe_credit_pack',
            ).count(),
            1,
        )


class CreditPackWebhookTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(
            name='Webhook Pack WS',
            stripe_customer_id='cus_pack_test',
        )

    def test_payment_checkout_grants_credits(self):
        handle_stripe_event(
            {
                'id': 'evt_credit_pack_1',
                'type': 'checkout.session.completed',
                'data': {
                    'object': {
                        'id': 'cs_credit_pack_1',
                        'mode': 'payment',
                        'payment_status': 'paid',
                        'customer': 'cus_pack_test',
                        'client_reference_id': str(self.workspace.id),
                        'metadata': {
                            'workspace_id': str(self.workspace.id),
                            'kind': 'credit_pack',
                            'lookup_key': 'addon_credits_500_usd',
                            'ai_credits': '500',
                        },
                    }
                },
            }
        )
        bal = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(bal.balance, Decimal('500'))

        # Retry same event id — no double grant
        handle_stripe_event(
            {
                'id': 'evt_credit_pack_1',
                'type': 'checkout.session.completed',
                'data': {
                    'object': {
                        'id': 'cs_credit_pack_1',
                        'mode': 'payment',
                        'payment_status': 'paid',
                        'metadata': {
                            'workspace_id': str(self.workspace.id),
                            'kind': 'credit_pack',
                            'ai_credits': '500',
                        },
                    }
                },
            }
        )
        bal.refresh_from_db()
        self.assertEqual(bal.balance, Decimal('500'))


@override_settings(
    STRIPE_SECRET_KEY='sk_test_x',
    STRIPE_PUBLISHABLE_KEY='pk_test_x',
    APP_DOMAIN='https://app.test',
)
class CreditPackCheckoutApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='pack-admin@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Pack Checkout WS',
            owner=self.user,
            plan_segment='team',
            metadata={'plan_segment': 'team'},
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_billing_summary_includes_credit_packs(self):
        url = f'/api/v1/workspaces/{self.workspace.id}/billing/'
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, 200)
        packs = resp.data.get('credit_packs') or []
        self.assertEqual(len(packs), 4)
        self.assertEqual(packs[0]['lookup_key'], 'addon_credits_1000_usd')

    @patch('apps.billing.services.stripe_service.create_credit_pack_checkout_session')
    @patch('apps.billing.services.stripe_service.is_stripe_configured', return_value=True)
    def test_credit_pack_checkout_endpoint(self, _cfg, mock_create):
        mock_create.return_value = {
            'ui_mode': 'hosted',
            'checkout_url': 'https://checkout.stripe.test/pack',
            'session_id': 'cs_pack',
            'credits': 1000,
            'lookup_key': 'addon_credits_1000_usd',
        }
        url = (
            f'/api/v1/workspaces/{self.workspace.id}/billing/credit-packs/checkout/'
        )
        resp = self.client.post(
            url,
            {
                'lookup_key': 'addon_credits_1000_usd',
                'return_path': f'/events/{self.workspace.id}/settings/plans',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data.get('checkout_url'), 'https://checkout.stripe.test/pack')
        self.assertEqual(resp.data.get('credits'), 1000)
        kwargs = mock_create.call_args.kwargs
        self.assertEqual(kwargs.get('price_lookup_or_id'), 'addon_credits_1000_usd')
        self.assertIn('credit_pack_success', kwargs.get('success_url'))
        self.assertIn('{CHECKOUT_SESSION_ID}', kwargs.get('success_url'))

    @patch('apps.billing.services.stripe_service.fulfill_credit_pack_checkout_session')
    @patch('apps.billing.services.stripe_service.is_stripe_configured', return_value=True)
    def test_credit_pack_confirm_endpoint(self, _cfg, mock_fulfill):
        mock_fulfill.return_value = {
            'ok': True,
            'credits': 500,
            'lookup_key': 'addon_credits_500_usd',
            'session_id': 'cs_pack_confirm',
            'balance': {'balance': '500.0000'},
        }
        url = (
            f'/api/v1/workspaces/{self.workspace.id}/billing/credit-packs/confirm/'
        )
        resp = self.client.post(
            url,
            {'session_id': 'cs_pack_confirm'},
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data.get('credits'), 500)
        mock_fulfill.assert_called_once()
        self.assertEqual(
            mock_fulfill.call_args.kwargs.get('session_id'),
            'cs_pack_confirm',
        )
