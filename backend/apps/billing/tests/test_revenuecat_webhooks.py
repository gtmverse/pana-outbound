"""Unit tests for RevenueCat webhook subscription sync."""

import json
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.billing.revenuecat_webhooks import handle_revenuecat_event
from apps.billing.services.stripe_service import (
    clear_workspace_stripe_subscription,
    sync_workspace_from_subscription,
)
from apps.workspaces.models import Workspace

User = get_user_model()


def _rc_payload(*, event_id: str, event_type: str, app_user_id: str, **extra):
    event = {
        'id': event_id,
        'type': event_type,
        'app_user_id': app_user_id,
        'original_app_user_id': app_user_id,
        'product_id': 'solo_monthly_usd',
        'entitlement_ids': ['pro_access'],
        'store': 'PLAY_STORE',
        'environment': 'SANDBOX',
        'purchased_at_ms': 1_727_788_100_000,
        'expiration_at_ms': 1_730_466_500_000,
        'currency': 'USD',
        'price': 10.0,
    }
    event.update(extra)
    return {'api_version': '1.0', 'event': event}


class RevenueCatWebhookSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='rc-billing@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='RC WS',
            owner=self.user,
            plan_segment='individual',
        )

    def test_initial_purchase_by_workspace_id(self):
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_1',
                event_type='INITIAL_PURCHASE',
                app_user_id=str(self.workspace.id),
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.billing_source, 'revenuecat')
        self.assertEqual(self.workspace.subscription_status, 'active')
        self.assertEqual(self.workspace.plan_tier, 'individual_solo')
        self.assertEqual(self.workspace.plan_segment, 'individual')
        self.assertEqual(self.workspace.billing_price_id, 'solo_monthly_usd')
        self.assertTrue(self.workspace.subscription_auto_renew)
        self.assertIsNotNone(self.workspace.subscription_current_period_end)
        self.assertEqual(self.workspace.revenuecat_app_user_id, str(self.workspace.id))

    def test_initial_purchase_by_user_id(self):
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_user',
                event_type='INITIAL_PURCHASE',
                app_user_id=str(self.user.id),
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.billing_source, 'revenuecat')
        self.assertEqual(self.workspace.subscription_status, 'active')

    def test_cancellation_keeps_access(self):
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_buy',
                event_type='INITIAL_PURCHASE',
                app_user_id=str(self.workspace.id),
            )
        )
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_cancel',
                event_type='CANCELLATION',
                app_user_id=str(self.workspace.id),
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.subscription_status, 'active')
        self.assertFalse(self.workspace.subscription_auto_renew)

    def test_expiration_revokes(self):
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_buy2',
                event_type='INITIAL_PURCHASE',
                app_user_id=str(self.workspace.id),
            )
        )
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_exp',
                event_type='EXPIRATION',
                app_user_id=str(self.workspace.id),
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.subscription_status, 'expired')
        self.assertEqual(self.workspace.billing_source, '')
        self.assertEqual(self.workspace.plan_tier, 'free')

    def test_duplicate_event_ignored(self):
        payload = _rc_payload(
            event_id='rc_evt_dup',
            event_type='INITIAL_PURCHASE',
            app_user_id=str(self.workspace.id),
        )
        handle_revenuecat_event(payload)
        self.workspace.subscription_status = 'canceled'
        self.workspace.save(update_fields=['subscription_status'])
        handle_revenuecat_event(payload)
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.subscription_status, 'canceled')

    def test_non_renewing_purchase_grants_credits_without_plan_change(self):
        from apps.billing.models import WorkspaceCreditBalance

        self.workspace.plan_tier = 'free'
        self.workspace.subscription_status = ''
        self.workspace.billing_source = ''
        self.workspace.save()
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_pack',
                event_type='NON_RENEWING_PURCHASE',
                app_user_id=str(self.workspace.id),
                product_id='ai_credit_top_up_5000',
                entitlement_ids=None,
                expiration_at_ms=None,
                transaction_id='GPA.1234-5678-9012-34567',
                price=129.0,
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.plan_tier, 'free')
        self.assertEqual(self.workspace.subscription_status, '')
        self.assertEqual(self.workspace.billing_source, '')
        bal = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(int(bal.purchased_balance), 5000)
        self.assertEqual(int(bal.plan_balance), 0)

    def test_active_stripe_blocks_revenuecat_grant(self):
        self.workspace.billing_source = 'stripe'
        self.workspace.subscription_status = 'active'
        self.workspace.stripe_subscription_id = 'sub_web'
        self.workspace.save()
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_conflict',
                event_type='INITIAL_PURCHASE',
                app_user_id=str(self.workspace.id),
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.billing_source, 'stripe')
        self.assertEqual(self.workspace.stripe_subscription_id, 'sub_web')
        self.assertNotEqual(self.workspace.billing_price_id, 'solo_monthly_usd')

    def test_active_revenuecat_blocks_stripe_sync(self):
        self.workspace.billing_source = 'revenuecat'
        self.workspace.subscription_status = 'active'
        self.workspace.billing_price_id = 'solo_monthly_usd'
        self.workspace.save()
        sync_workspace_from_subscription(
            self.workspace,
            {
                'id': 'sub_should_not_apply',
                'status': 'active',
                'customer': 'cus_x',
                'current_period_end': 1_800_000_000,
                'items': {'data': [{'price': {'id': 'price_web', 'currency': 'usd'}}]},
            },
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.billing_source, 'revenuecat')
        self.assertEqual(self.workspace.billing_price_id, 'solo_monthly_usd')
        self.assertEqual(self.workspace.stripe_subscription_id, '')

    def test_play_lite_product_sets_individual_lite(self):
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_lite',
                event_type='INITIAL_PURCHASE',
                app_user_id=str(self.workspace.id),
                product_id='pana_lite:monthly',
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.plan_tier, 'individual_lite')
        self.assertEqual(self.workspace.billing_price_id, 'pana_lite:monthly')

    def test_product_change_uses_new_product_id(self):
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_from_solo',
                event_type='INITIAL_PURCHASE',
                app_user_id=str(self.workspace.id),
                product_id='solo_monthly_usd',
            )
        )
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_to_lite',
                event_type='PRODUCT_CHANGE',
                app_user_id=str(self.workspace.id),
                product_id='solo_monthly_usd',
                new_product_id='pana_lite:monthly',
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.plan_tier, 'individual_lite')
        self.assertEqual(self.workspace.billing_price_id, 'pana_lite:monthly')

    def test_alias_resolves_workspace_when_app_user_id_is_anonymous(self):
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_alias',
                event_type='INITIAL_PURCHASE',
                app_user_id='$RCAnonymousID:abc',
                original_app_user_id='$RCAnonymousID:abc',
                aliases=['$RCAnonymousID:abc', str(self.workspace.id)],
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.billing_source, 'revenuecat')
        self.assertEqual(self.workspace.subscription_status, 'active')

    def test_unknown_product_does_not_force_solo(self):
        self.workspace.plan_tier = 'free'
        self.workspace.save(update_fields=['plan_tier'])
        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_unknown',
                event_type='INITIAL_PURCHASE',
                app_user_id=str(self.workspace.id),
                product_id='com.pana.unknownsku',
            )
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.plan_tier, 'free')
        self.assertEqual(self.workspace.subscription_status, 'active')
        self.assertEqual(self.workspace.billing_price_id, 'com.pana.unknownsku')

    def test_play_credit_pack_with_base_plan_suffix(self):
        from apps.billing.models import WorkspaceCreditBalance

        handle_revenuecat_event(
            _rc_payload(
                event_id='rc_evt_pack_play',
                event_type='NON_RENEWING_PURCHASE',
                app_user_id=str(self.workspace.id),
                product_id='ai_credit_top_up_5000:default',
                entitlement_ids=None,
                expiration_at_ms=None,
                transaction_id='GPA.pack-base-plan',
            )
        )
        bal = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(int(bal.purchased_balance), 5000)

    def test_canceled_stripe_sub_does_not_clear_current_revenuecat(self):
        self.workspace.billing_source = 'revenuecat'
        self.workspace.subscription_status = 'active'
        self.workspace.plan_tier = 'individual_lite'
        self.workspace.billing_price_id = 'pana_lite:monthly'
        self.workspace.subscription_current_period_end = timezone.now() + timedelta(days=20)
        self.workspace.stripe_customer_id = 'cus_old'
        self.workspace.save()
        sync_workspace_from_subscription(
            self.workspace,
            {
                'id': 'sub_old',
                'status': 'canceled',
                'customer': 'cus_old',
                'current_period_end': 1_700_000_000,
                'items': {'data': [{'price': {'id': 'price_web', 'currency': 'usd'}}]},
            },
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.billing_source, 'revenuecat')
        self.assertEqual(self.workspace.plan_tier, 'individual_lite')
        self.assertEqual(self.workspace.subscription_status, 'active')
        self.assertEqual(self.workspace.billing_price_id, 'pana_lite:monthly')

    def test_missing_stripe_sub_does_not_clear_current_revenuecat(self):
        self.workspace.billing_source = 'revenuecat'
        self.workspace.subscription_status = 'active'
        self.workspace.plan_tier = 'individual_lite'
        self.workspace.billing_price_id = 'pana_lite:monthly'
        self.workspace.subscription_current_period_end = timezone.now() + timedelta(days=20)
        self.workspace.stripe_customer_id = 'cus_old'
        self.workspace.save()
        clear_workspace_stripe_subscription(self.workspace)
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.plan_tier, 'individual_lite')
        self.assertEqual(self.workspace.subscription_status, 'active')
        self.assertEqual(self.workspace.billing_source, 'revenuecat')


@override_settings(REVENUECAT_WEBHOOK_AUTH='test-rc-secret')
class RevenueCatWebhookHttpTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.user = User.objects.create_user(
            email='rc-http@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='RC HTTP',
            owner=self.user,
            plan_segment='individual',
        )

    def test_rejects_missing_auth(self):
        resp = self.client.post(
            '/api/v1/billing/webhooks/revenuecat/',
            data='{}',
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 401)

    def test_accepts_bearer_auth(self):
        payload = _rc_payload(
            event_id='rc_http_1',
            event_type='INITIAL_PURCHASE',
            app_user_id=str(self.workspace.id),
        )
        resp = self.client.post(
            '/api/v1/billing/webhooks/revenuecat/',
            data=json.dumps(payload),
            content_type='application/json',
            HTTP_AUTHORIZATION='Bearer test-rc-secret',
        )
        self.assertEqual(resp.status_code, 204)
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.billing_source, 'revenuecat')
