"""Plan upgrade through Stripe Checkout: new subscription replaces the old one."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing import webhooks
from apps.billing.services import stripe_service
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


def _sub(
    *,
    sub_id='sub_new',
    status='active',
    lookup_key='team_business_usd_monthly',
    plan_tier='team_business',
    replaces='sub_old',
):
    meta = {'workspace_id': 'ws'}
    if replaces:
        meta['replaces_subscription_id'] = replaces
    return {
        'id': sub_id,
        'status': status,
        'customer': 'cus_switch',
        'cancel_at_period_end': False,
        'trial_end': None,
        'current_period_end': 1_800_000_000,
        'metadata': meta,
        'items': {
            'data': [
                {
                    'id': 'si_1',
                    'price': {
                        'id': f'price_{plan_tier}',
                        'currency': 'usd',
                        'lookup_key': lookup_key,
                        'metadata': {'plan_tier': plan_tier},
                    },
                }
            ]
        },
    }


@override_settings(STRIPE_SECRET_KEY='sk_test_x', STRIPE_PUBLISHABLE_KEY='pk_test_x')
class PlanSwitchSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='switch@test.com', password='secret123')
        self.workspace = Workspace.objects.create(
            name='Switch WS',
            owner=self.user,
            plan_tier='team_professional',
            plan_segment='team',
            subscription_status='trialing',
            stripe_customer_id='cus_switch',
            stripe_subscription_id='sub_old',
            billing_price_id='price_professional',
            billing_source='stripe',
            metadata={'billing_pending_plan': {'plan_tier': 'free'}},
        )

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.cancel_replaced_subscription')
    def test_replacement_subscription_takes_over_and_cancels_old(self, mock_cancel, _grant):
        stripe_service.sync_workspace_from_subscription(self.workspace, _sub())

        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.stripe_subscription_id, 'sub_new')
        self.assertEqual(self.workspace.subscription_status, 'active')
        self.assertNotIn('billing_pending_plan', self.workspace.metadata or {})
        mock_cancel.assert_called_once_with(
            old_subscription_id='sub_old',
            new_subscription_id='sub_new',
        )

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.cancel_replaced_subscription')
    def test_unrelated_subscription_does_not_overwrite_current(self, mock_cancel, _grant):
        stripe_service.sync_workspace_from_subscription(
            self.workspace, _sub(sub_id='sub_other', replaces='')
        )

        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.stripe_subscription_id, 'sub_old')
        self.assertEqual(self.workspace.plan_tier, 'team_professional')
        mock_cancel.assert_not_called()

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    def test_old_subscription_deleted_event_is_ignored_after_switch(self, _grant):
        Workspace.objects.filter(pk=self.workspace.pk).update(
            stripe_subscription_id='sub_new',
            subscription_status='active',
            plan_tier='team_business',
        )
        self.workspace.refresh_from_db()

        stripe_service.sync_workspace_from_subscription(
            self.workspace,
            _sub(sub_id='sub_old', status='canceled', plan_tier='team_professional', replaces=''),
        )

        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.stripe_subscription_id, 'sub_new')
        self.assertEqual(self.workspace.plan_tier, 'team_business')
        self.assertEqual(self.workspace.subscription_status, 'active')

    @patch('apps.billing.services.credits.grants.ensure_period_credit_grant')
    @patch('apps.billing.services.stripe_service.cancel_replaced_subscription')
    def test_incomplete_replacement_waits(self, mock_cancel, _grant):
        stripe_service.sync_workspace_from_subscription(
            self.workspace, _sub(status='incomplete')
        )

        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.stripe_subscription_id, 'sub_old')
        mock_cancel.assert_not_called()


@override_settings(STRIPE_SECRET_KEY='sk_test_x')
class CancelReplacedSubscriptionTests(TestCase):
    @patch('apps.billing.services.stripe_service.stripe')
    def test_active_old_subscription_is_cancelled_with_proration(self, mock_stripe):
        mock_stripe.error = stripe_service.stripe.error
        mock_stripe.Subscription.retrieve.return_value = {
            'id': 'sub_old', 'status': 'active', 'schedule': 'sub_sched_1',
        }

        sent = stripe_service.cancel_replaced_subscription(
            old_subscription_id='sub_old', new_subscription_id='sub_new'
        )

        self.assertTrue(sent)
        mock_stripe.SubscriptionSchedule.release.assert_called_once_with('sub_sched_1')
        mock_stripe.Subscription.cancel.assert_called_once_with(
            'sub_old', prorate=True, invoice_now=True
        )

    @patch('apps.billing.services.stripe_service.stripe')
    def test_trialing_old_subscription_is_cancelled_without_invoice(self, mock_stripe):
        mock_stripe.error = stripe_service.stripe.error
        mock_stripe.Subscription.retrieve.return_value = {
            'id': 'sub_old', 'status': 'trialing', 'schedule': None,
        }

        stripe_service.cancel_replaced_subscription(
            old_subscription_id='sub_old', new_subscription_id='sub_new'
        )

        mock_stripe.Subscription.cancel.assert_called_once_with(
            'sub_old', prorate=False, invoice_now=False
        )

    @patch('apps.billing.services.stripe_service.stripe')
    def test_already_cancelled_is_noop(self, mock_stripe):
        mock_stripe.error = stripe_service.stripe.error
        mock_stripe.Subscription.retrieve.return_value = {
            'id': 'sub_old', 'status': 'canceled',
        }

        sent = stripe_service.cancel_replaced_subscription(
            old_subscription_id='sub_old', new_subscription_id='sub_new'
        )

        self.assertFalse(sent)
        mock_stripe.Subscription.cancel.assert_not_called()


@override_settings(STRIPE_SECRET_KEY='sk_test_x')
class PlanSwitchWebhookTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='switch-hook@test.com', password='secret123')
        self.workspace = Workspace.objects.create(
            name='Hook WS',
            owner=self.user,
            plan_tier='team_professional',
            plan_segment='team',
            subscription_status='active',
            stripe_customer_id='cus_switch',
            stripe_subscription_id='sub_old',
            billing_source='stripe',
        )

    def _session(self, payment_status='paid'):
        return {
            'id': 'cs_1',
            'mode': 'subscription',
            'payment_status': payment_status,
            'customer': 'cus_switch',
            'subscription': 'sub_new',
            'client_reference_id': str(self.workspace.id),
            'metadata': {
                'workspace_id': str(self.workspace.id),
                'replaces_subscription_id': 'sub_old',
            },
        }

    @patch('apps.billing.webhooks.cancel_replaced_subscription')
    def test_paid_session_switches_and_cancels_old(self, mock_cancel):
        webhooks._process_checkout_session(self._session())

        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.stripe_subscription_id, 'sub_new')
        mock_cancel.assert_called_once_with(
            old_subscription_id='sub_old', new_subscription_id='sub_new'
        )

    @patch('apps.billing.webhooks.cancel_replaced_subscription')
    def test_unpaid_session_keeps_old_subscription(self, mock_cancel):
        webhooks._process_checkout_session(self._session(payment_status='unpaid'))

        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.stripe_subscription_id, 'sub_old')
        mock_cancel.assert_not_called()


@override_settings(STRIPE_SECRET_KEY='sk_test_x', STRIPE_PUBLISHABLE_KEY='pk_test_x')
class PlanSwitchCheckoutApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='switch-api@test.com', password='secret123')
        self.workspace = Workspace.objects.create(
            name='Switch API WS',
            owner=self.user,
            plan_tier='team_professional',
            plan_segment='team',
            subscription_status='trialing',
            stripe_customer_id='cus_switch',
            stripe_subscription_id='sub_old',
            billing_price_id='price_professional',
            billing_source='stripe',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role='admin', is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = f'/api/v1/workspaces/{self.workspace.id}/billing/checkout/'

    def test_active_subscription_without_replace_flag_is_rejected(self):
        resp = self.client.post(self.url, {'lookup_key': 'team_business_usd_monthly'}, format='json')
        self.assertEqual(resp.status_code, 400)

    @patch('apps.billing.services.stripe_service.create_checkout_session')
    @patch(
        'apps.billing.services.stripe_service.is_checkoutable_lookup_key',
        return_value=True,
    )
    def test_upgrade_with_replace_flag_starts_checkout(self, _ok, mock_create):
        mock_create.return_value = {
            'ui_mode': 'hosted',
            'checkout_url': 'https://checkout.stripe.test/cs_1',
            'session_id': 'cs_1',
        }
        resp = self.client.post(
            self.url,
            {
                'lookup_key': 'team_business_usd_monthly',
                'replace_subscription': True,
                'skip_trial': True,
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data['checkout_url'], 'https://checkout.stripe.test/cs_1')
        self.assertEqual(
            mock_create.call_args.kwargs['replaces_subscription_id'], 'sub_old'
        )

    @patch(
        'apps.billing.services.stripe_service.is_checkoutable_lookup_key',
        return_value=True,
    )
    def test_downgrade_with_replace_flag_is_rejected(self, _ok):
        Workspace.objects.filter(pk=self.workspace.pk).update(plan_tier='team_business')
        resp = self.client.post(
            self.url,
            {'lookup_key': 'team_professional_usd_monthly', 'replace_subscription': True},
            format='json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn('Downgrade', resp.data['error'])


@override_settings(STRIPE_SECRET_KEY='sk_test_x', STRIPE_PUBLISHABLE_KEY='pk_test_x')
class CheckoutSessionReplaceMetadataTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='switch-meta@test.com', password='secret123')
        self.workspace = Workspace.objects.create(
            name='Meta WS',
            owner=self.user,
            stripe_customer_id='cus_switch',
            stripe_subscription_id='sub_old',
        )

    @patch('apps.billing.services.stripe_service.ensure_stripe_customer', return_value='cus_switch')
    @patch('apps.billing.services.stripe_service.stripe')
    def test_replace_id_lands_in_session_and_subscription_metadata(self, mock_stripe, _cust):
        mock_stripe.checkout.Session.create.return_value = MagicMock(
            url='https://checkout.stripe.test/cs_1', id='cs_1'
        )
        stripe_service.create_checkout_session(
            workspace=self.workspace,
            billing_email='a@b.c',
            billing_name='A',
            price_lookup_or_id='price_123',
            success_url='https://x/s',
            cancel_url='https://x/c',
            replaces_subscription_id='sub_old',
        )
        kwargs = mock_stripe.checkout.Session.create.call_args.kwargs
        self.assertEqual(kwargs['metadata']['replaces_subscription_id'], 'sub_old')
        self.assertEqual(
            kwargs['subscription_data']['metadata']['replaces_subscription_id'], 'sub_old'
        )
        self.assertNotIn('trial_period_days', kwargs['subscription_data'])
