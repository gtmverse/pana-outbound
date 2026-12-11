"""In-app plan change: prorated upgrade vs scheduled downgrade."""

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

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.stripe')
    def test_upgrade_modifies_with_proration(self, mock_stripe, _grant):
        from apps.billing.services.stripe_service import change_subscription_plan

        upgraded = _sub(
            price_id='price_biz',
            lookup_key='team_business_usd_monthly',
            plan_tier='team_business',
        )
        mock_stripe.Subscription.retrieve.return_value = _sub()
        mock_stripe.Price.list.return_value = MagicMock(
            data=[MagicMock(id='price_biz')]
        )
        mock_stripe.Subscription.modify.return_value = upgraded

        with patch(
            'apps.billing.services.stripe_service.is_checkoutable_lookup_key',
            return_value=True,
        ):
            result = change_subscription_plan(
                workspace=self.workspace,
                lookup_key='team_business_usd_monthly',
            )

        self.assertEqual(result['action'], 'upgraded')
        self.assertEqual(result['effective'], 'immediate')
        self.assertTrue(result['proration'])
        kwargs = mock_stripe.Subscription.modify.call_args.kwargs
        self.assertEqual(kwargs['proration_behavior'], 'create_prorations')
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.plan_tier, 'team_business')

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.stripe')
    @override_settings(STRIPE_TRIAL_DAYS=0)
    def test_upgrade_ends_legacy_trial(self, mock_stripe, _grant):
        from apps.billing.services.stripe_service import change_subscription_plan

        trialing = _sub(
            status='trialing',
            trial_end=1_800_000_000,
        )
        upgraded = _sub(
            status='active',
            price_id='price_biz',
            lookup_key='team_business_usd_monthly',
            plan_tier='team_business',
            trial_end=None,
        )
        mock_stripe.Subscription.retrieve.return_value = trialing
        mock_stripe.Price.list.return_value = MagicMock(
            data=[MagicMock(id='price_biz')]
        )
        mock_stripe.Subscription.modify.return_value = upgraded

        with patch(
            'apps.billing.services.stripe_service.is_checkoutable_lookup_key',
            return_value=True,
        ):
            result = change_subscription_plan(
                workspace=self.workspace,
                lookup_key='team_business_usd_monthly',
            )

        self.assertEqual(result['action'], 'upgraded')
        self.assertTrue(result.get('trial_ended'))
        kwargs = mock_stripe.Subscription.modify.call_args.kwargs
        self.assertEqual(kwargs.get('trial_end'), 'now')
        self.assertFalse(kwargs.get('cancel_at_period_end'))

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.stripe')
    def test_upgrade_removes_scheduled_cancellation(self, mock_stripe, _grant):
        from apps.billing.services.stripe_service import change_subscription_plan

        canceling = _sub(cancel_at_period_end=True)
        upgraded = _sub(
            price_id='price_biz',
            lookup_key='team_business_usd_monthly',
            plan_tier='team_business',
            cancel_at_period_end=False,
        )
        mock_stripe.Subscription.retrieve.return_value = canceling
        mock_stripe.Price.list.return_value = MagicMock(
            data=[MagicMock(id='price_biz')]
        )
        mock_stripe.Subscription.modify.return_value = upgraded

        with patch(
            'apps.billing.services.stripe_service.is_checkoutable_lookup_key',
            return_value=True,
        ):
            result = change_subscription_plan(
                workspace=self.workspace,
                lookup_key='team_business_usd_monthly',
            )

        self.assertEqual(result['action'], 'upgraded')
        self.assertTrue(result.get('cancellation_removed'))
        kwargs = mock_stripe.Subscription.modify.call_args.kwargs
        self.assertFalse(kwargs.get('cancel_at_period_end'))

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.stripe')
    def test_downgrade_creates_schedule(self, mock_stripe, _grant):
        from apps.billing.services.stripe_service import (
            change_subscription_plan,
            get_pending_plan_change,
        )

        self.workspace.plan_tier = 'team_business'
        self.workspace.billing_price_id = 'price_biz'
        self.workspace.save()

        biz_sub = _sub(
            price_id='price_biz',
            lookup_key='team_business_usd_monthly',
            plan_tier='team_business',
        )
        mock_stripe.Subscription.retrieve.return_value = biz_sub
        mock_stripe.Price.list.return_value = MagicMock(
            data=[MagicMock(id='price_pro')]
        )
        mock_stripe.SubscriptionSchedule.create.return_value = {
            'id': 'sub_sched_1',
            'phases': [{'start_date': 1_700_000_000}],
        }
        mock_stripe.SubscriptionSchedule.modify.return_value = {
            'id': 'sub_sched_1',
        }

        with patch(
            'apps.billing.services.stripe_service.is_checkoutable_lookup_key',
            return_value=True,
        ):
            result = change_subscription_plan(
                workspace=self.workspace,
                lookup_key='team_professional_usd_monthly',
            )

        self.assertEqual(result['action'], 'downgrade_scheduled')
        self.assertEqual(result['effective'], 'period_end')
        self.assertFalse(result['proration'])
        mock_stripe.SubscriptionSchedule.create.assert_called_once()
        phases = mock_stripe.SubscriptionSchedule.modify.call_args.kwargs['phases']
        self.assertEqual(len(phases), 2)
        self.assertEqual(phases[0]['items'][0]['price'], 'price_biz')
        self.assertEqual(phases[1]['items'][0]['price'], 'price_pro')

        self.workspace.refresh_from_db()
        # Still on Business until period end
        self.assertEqual(self.workspace.plan_tier, 'team_business')
        pending = get_pending_plan_change(self.workspace)
        self.assertIsNotNone(pending)
        self.assertEqual(pending['plan_tier'], 'team_professional')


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
    """Regression: 'Could not determine subscription period end.' on basil API."""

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
        self.starter = dict(
            price_id='price_professional',
            lookup_key='team_professional_usd_monthly',
            plan_tier='team_professional',
        )
        self.pro = dict(
            price_id='price_business',
            lookup_key='team_business_usd_monthly',
            plan_tier='team_business',
        )

    def test_period_helper_reads_items(self):
        from apps.billing.services.stripe_service import _subscription_period_ts

        sub = _basil_sub()
        self.assertEqual(_subscription_period_ts(sub, 'current_period_end'), 1_800_000_000)
        self.assertEqual(_subscription_period_ts(sub, 'current_period_start'), 1_700_000_000)
        # Legacy top-level shape still works; empty shape returns 0.
        self.assertEqual(_subscription_period_ts(_sub(), 'current_period_end'), 1_800_000_000)
        self.assertEqual(_subscription_period_ts({'items': {'data': []}}, 'current_period_end'), 0)

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.stripe')
    def test_upgrade_professional_to_business(self, mock_stripe, _grant):
        from apps.billing.services.stripe_service import change_subscription_plan

        mock_stripe.Subscription.retrieve.return_value = _basil_sub(**self.starter)
        mock_stripe.Price.list.return_value = MagicMock(data=[MagicMock(id='price_business')])
        mock_stripe.Subscription.modify.return_value = _basil_sub(**self.pro)

        result = change_subscription_plan(
            workspace=self.workspace,
            lookup_key='team_business_usd_monthly',
        )

        self.assertEqual(result['action'], 'upgraded')
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.plan_tier, 'team_business')
        self.assertIsNotNone(self.workspace.subscription_current_period_end)
        self.assertEqual(
            int(self.workspace.subscription_current_period_end.timestamp()),
            1_800_000_000,
        )

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.stripe')
    def test_downgrade_business_to_professional_schedules_at_item_period_end(self, mock_stripe, _grant):
        from apps.billing.services.stripe_service import change_subscription_plan

        self.workspace.plan_tier = 'team_business'
        self.workspace.billing_price_id = 'price_business'
        self.workspace.save()

        mock_stripe.Subscription.retrieve.return_value = _basil_sub(**self.pro)
        mock_stripe.Price.list.return_value = MagicMock(data=[MagicMock(id='price_professional')])
        mock_stripe.SubscriptionSchedule.create.return_value = {
            'id': 'sub_sched_1',
            'phases': [{'start_date': 1_700_000_000}],
        }
        mock_stripe.SubscriptionSchedule.modify.return_value = {'id': 'sub_sched_1'}

        result = change_subscription_plan(
            workspace=self.workspace,
            lookup_key='team_professional_usd_monthly',
        )

        self.assertEqual(result['action'], 'downgrade_scheduled')
        phases = mock_stripe.SubscriptionSchedule.modify.call_args.kwargs['phases']
        self.assertEqual(phases[0]['end_date'], 1_800_000_000)
        self.assertEqual(phases[1]['items'][0]['price'], 'price_professional')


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
