"""In-app plan change (refused on pay as you go), Stripe period helpers, portal."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


def _sub(
    *,
    status='active',
    price_id='price_pro',
    lookup_key='team_professional_usd_monthly',
    plan_tier='team_professional',
    schedule=None,
    cancel_at_period_end=False,
    trial_end=None,
    current_period_end=1_800_000_000,
    current_period_start=1_700_000_000,
):
    return {
        'id': 'sub_change',
        'status': status,
        'schedule': schedule,
        'cancel_at_period_end': cancel_at_period_end,
        'trial_end': trial_end,
        'current_period_end': current_period_end,
        'current_period_start': current_period_start,
        'start_date': current_period_start,
        'customer': 'cus_change',
        'metadata': {'workspace_id': 'ws'},
        'items': {
            'data': [
                {
                    'id': 'si_1',
                    'price': {
                        'id': price_id,
                        'currency': 'usd',
                        'lookup_key': lookup_key,
                        'metadata': {'plan_tier': plan_tier},
                    },
                }
            ]
        },
    }


@override_settings(STRIPE_SECRET_KEY='sk_test_x', STRIPE_PUBLISHABLE_KEY='pk_test_x')
class ChangePlanServiceTests(TestCase):
    """Pay as you go has no subscription ladder, so in-app plan changes are refused."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='change-plan@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Change Plan WS',
            owner=self.user,
            plan_tier='team_professional',
            plan_segment='team',
            subscription_status='active',
            stripe_customer_id='cus_change',
            stripe_subscription_id='sub_change',
            billing_price_id='price_pro',
            billing_source='stripe',
            metadata={},
        )

    @patch('apps.billing.services.stripe_service.stripe')
    def test_legacy_tier_change_is_rejected(self, mock_stripe):
        from apps.billing.services.stripe_service import change_subscription_plan

        mock_stripe.Subscription.retrieve.return_value = _sub()
        for key in ('team_business_usd_monthly', 'team_professional_usd_monthly'):
            with self.assertRaises(ValueError):
                change_subscription_plan(workspace=self.workspace, lookup_key=key)
        mock_stripe.Subscription.modify.assert_not_called()
        mock_stripe.SubscriptionSchedule.create.assert_not_called()

    @patch('apps.billing.services.stripe_service.stripe')
    def test_credit_pack_is_not_a_plan_change(self, mock_stripe):
        from apps.billing.services.stripe_service import change_subscription_plan

        mock_stripe.Subscription.retrieve.return_value = _sub()
        with self.assertRaises(ValueError):
            change_subscription_plan(
                workspace=self.workspace, lookup_key='addon_credits_1000_usd'
            )
        mock_stripe.Subscription.modify.assert_not_called()


def _basil_sub(**kwargs):
    """Stripe API 2025-03-31.basil+: billing period lives on the items only."""
    sub = _sub(**kwargs)
    end = sub.pop('current_period_end')
    start = sub.pop('current_period_start')
    for item in sub['items']['data']:
        item['current_period_end'] = end
        item['current_period_start'] = start
    return sub


@override_settings(STRIPE_SECRET_KEY='sk_test_x', STRIPE_PUBLISHABLE_KEY='pk_test_x')
class ChangePlanBasilApiTests(TestCase):
    """Period end lives on subscription items on the basil API."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='change-plan-basil@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Basil WS',
            owner=self.user,
            plan_tier='team_professional',
            plan_segment='team',
            subscription_status='active',
            stripe_customer_id='cus_change',
            stripe_subscription_id='sub_change',
            billing_price_id='price_professional',
            billing_source='stripe',
            metadata={},
        )

    def test_period_helper_reads_items(self):
        from apps.billing.services.stripe_service import _subscription_period_ts

        sub = _basil_sub()
        self.assertEqual(_subscription_period_ts(sub, 'current_period_end'), 1_800_000_000)
        self.assertEqual(_subscription_period_ts(sub, 'current_period_start'), 1_700_000_000)
        # Legacy top-level shape still works; empty shape returns 0.
        self.assertEqual(_subscription_period_ts(_sub(), 'current_period_end'), 1_800_000_000)
        self.assertEqual(_subscription_period_ts({'items': {'data': []}}, 'current_period_end'), 0)


@override_settings(STRIPE_SECRET_KEY='sk_test_x')
class BillingPortalSessionTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(
            name='Portal WS',
            stripe_customer_id='cus_portal',
        )

    @patch('apps.billing.services.stripe_service.stripe')
    def test_create_billing_portal_session(self, mock_stripe):
        from apps.billing.services.stripe_service import create_billing_portal_session

        mock_stripe.billing_portal.Session.create.return_value = MagicMock(
            url='https://billing.stripe.com/session/test',
            id='bps_test',
        )
        payload = create_billing_portal_session(
            workspace=self.workspace,
            return_url='https://app.test/billing',
        )
        self.assertEqual(payload['portal_url'], 'https://billing.stripe.com/session/test')
        mock_stripe.billing_portal.Session.create.assert_called_once_with(
            customer='cus_portal',
            return_url='https://app.test/billing',
        )


@override_settings(
    STRIPE_SECRET_KEY='sk_test_x',
    STRIPE_PUBLISHABLE_KEY='pk_test_x',
    APP_DOMAIN='https://app.test',
)
class ChangePlanApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='change-api@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='API Change WS',
            owner=self.user,
            plan_tier='team_professional',
            plan_segment='team',
            subscription_status='active',
            stripe_customer_id='cus_api',
            stripe_subscription_id='sub_api',
            billing_source='stripe',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch('apps.billing.services.stripe_service.change_subscription_plan')
    @patch('apps.billing.services.stripe_service.is_stripe_configured', return_value=True)
    def test_change_plan_endpoint(self, _cfg, mock_change):
        mock_change.return_value = {
            'ok': True,
            'action': 'upgraded',
            'plan_tier': 'team_business',
            'label': 'Business',
            'effective': 'immediate',
            'proration': True,
        }
        url = f'/api/v1/workspaces/{self.workspace.id}/billing/change-plan/'
        resp = self.client.post(
            url,
            {'lookup_key': 'team_business_usd_monthly'},
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data.get('action'), 'upgraded')
        mock_change.assert_called_once()
        self.assertEqual(
            mock_change.call_args.kwargs['lookup_key'],
            'team_business_usd_monthly',
        )
