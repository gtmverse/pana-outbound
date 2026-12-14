"""Unit tests for Stripe webhook subscription sync."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.billing.webhooks import handle_stripe_event
from apps.workspaces.models import Workspace

User = get_user_model()


class StripeWebhookSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='stripe-billing@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Stripe WS',
            owner=self.user,
        )

    def test_subscription_updated_syncs_workspace(self):
        handle_stripe_event(
            {
                'id': 'evt_test_1',
                'type': 'customer.subscription.updated',
                'data': {
                    'object': {
                        'id': 'sub_123',
                        'status': 'active',
                        'customer': 'cus_123',
                        'current_period_end': 1_800_000_000,
                        'trial_end': None,
                        'metadata': {'workspace_id': str(self.workspace.id)},
                        'items': {
                            'data': [
                                {
                                    'price': {
                                        'id': 'price_abc',
                                        'currency': 'usd',
                                    }
                                }
                            ]
                        },
                    }
                },
            }
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.stripe_subscription_id, 'sub_123')
        self.assertEqual(self.workspace.stripe_customer_id, 'cus_123')
        self.assertEqual(self.workspace.subscription_status, 'active')
        self.assertEqual(self.workspace.billing_source, 'stripe')
        self.assertEqual(self.workspace.billing_price_id, 'price_abc')
        self.assertEqual(self.workspace.billing_currency, 'USD')
        self.assertIsNotNone(self.workspace.subscription_current_period_end)

    def test_duplicate_event_is_ignored(self):
        payload = {
            'id': 'evt_dup',
            'type': 'customer.subscription.updated',
            'data': {
                'object': {
                    'id': 'sub_1',
                    'status': 'active',
                    'customer': 'cus_1',
                    'metadata': {'workspace_id': str(self.workspace.id)},
                    'items': {'data': []},
                }
            },
        }
        handle_stripe_event(payload)
        self.workspace.subscription_status = 'canceled'
        self.workspace.save(update_fields=['subscription_status'])
        handle_stripe_event(payload)
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.subscription_status, 'canceled')

    def test_cancel_at_period_end_and_dont_cancel(self):
        """Portal scheduled cancel + Don't cancel flip subscription_auto_renew."""
        base = {
            'id': 'sub_portal',
            'status': 'trialing',
            'customer': 'cus_portal',
            'metadata': {'workspace_id': str(self.workspace.id)},
            'items': {
                'data': [
                    {
                        'price': {
                            'id': 'price_pro',
                            'currency': 'usd',
                            'lookup_key': 'team_professional_usd_monthly',
                            'metadata': {'plan_tier': 'team_professional'},
                        }
                    }
                ]
            },
        }
        handle_stripe_event(
            {
                'id': 'evt_cancel_at_end',
                'type': 'customer.subscription.updated',
                'data': {
                    'object': {
                        **base,
                        'cancel_at_period_end': True,
                        'trial_end': 1_800_000_000,
                    }
                },
            }
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.subscription_status, 'trialing')
        self.assertFalse(self.workspace.subscription_auto_renew)
        # Legacy subscription tiers resolve to pay as you go.
        self.assertEqual(self.workspace.plan_tier, 'free')

        handle_stripe_event(
            {
                'id': 'evt_dont_cancel',
                'type': 'customer.subscription.updated',
                'data': {
                    'object': {
                        **base,
                        'cancel_at_period_end': False,
                        'trial_end': 1_800_000_000,
                    }
                },
            }
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.subscription_status, 'trialing')
        self.assertTrue(self.workspace.subscription_auto_renew)
        self.assertEqual(self.workspace.plan_tier, 'free')

    def test_subscription_deleted_resets_to_free(self):
        from django.utils import timezone

        self.workspace.plan_tier = 'team_business'
        self.workspace.subscription_status = 'trialing'
        self.workspace.stripe_subscription_id = 'sub_cancel_me'
        self.workspace.stripe_customer_id = 'cus_cancel'
        self.workspace.billing_price_id = 'price_biz'
        self.workspace.subscription_trial_end = timezone.now()
        self.workspace.billing_source = 'stripe'
        self.workspace.save()

        handle_stripe_event(
            {
                'id': 'evt_sub_deleted',
                'type': 'customer.subscription.deleted',
                'data': {
                    'object': {
                        'id': 'sub_cancel_me',
                        'status': 'canceled',
                        'customer': 'cus_cancel',
                        'trial_end': 1_800_000_000,
                        'metadata': {'workspace_id': str(self.workspace.id)},
                        'items': {
                            'data': [
                                {
                                    'price': {
                                        'id': 'price_biz',
                                        'currency': 'usd',
                                        'lookup_key': 'team_business_usd_monthly',
                                    }
                                }
                            ]
                        },
                    }
                },
            }
        )
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.plan_tier, 'free')
        self.assertEqual(self.workspace.subscription_status, 'canceled')
        self.assertEqual(self.workspace.stripe_subscription_id, '')
        self.assertEqual(self.workspace.billing_price_id, '')
        self.assertIsNone(self.workspace.subscription_trial_end)
        self.assertEqual(self.workspace.billing_source, '')
        # Keep customer for re-purchase / portal
        self.assertEqual(self.workspace.stripe_customer_id, 'cus_cancel')
