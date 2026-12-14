"""Tests for plan entitlements catalog, resolver, gates, and overrides."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.billing.entitlements import (
    PlanGateError,
    assert_feature,
    assert_quota,
    check_feature,
    check_quota,
    get_workspace_entitlements,
    normalize_plan_tier,
)
from apps.billing.models import WorkspacePlanOverride
from apps.billing.webhooks import handle_stripe_event
from apps.workspaces.models import Workspace

User = get_user_model()


class CatalogNormalizeTests(TestCase):
    def test_old_tiers_normalise_to_pay_as_you_go(self):
        self.assertEqual(normalize_plan_tier('team_business_usd_monthly'), 'free')
        self.assertEqual(normalize_plan_tier('team_professional'), 'free')
        self.assertEqual(normalize_plan_tier('business'), 'free')
        self.assertEqual(normalize_plan_tier(''), 'free')

    def test_enterprise_is_kept(self):
        self.assertEqual(normalize_plan_tier('enterprise'), 'team_enterprise')
        self.assertEqual(
            normalize_plan_tier('team_enterprise_usd_yearly'), 'team_enterprise'
        )


class EntitlementsResolverTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='entitlements@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Entitlements WS',
            owner=self.user,
            plan_tier='free',
            plan_segment='team',
        )

    def test_pay_as_you_go_defaults(self):
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'free')
        self.assertIsNone(ent.limits['contacts'])
        self.assertIsNone(ent.limits['seats'])
        self.assertEqual(ent.limits['ai_credits_month'], 0)
        self.assertEqual(ent.segment, 'team')
        self.assertTrue(ent.has_feature('email_campaigns'))
        self.assertTrue(ent.has_feature('crm'))
        self.assertFalse(ent.has_feature('sso'))

    def test_legacy_tier_resolves_to_pay_as_you_go(self):
        self.workspace.plan_tier = 'team_business'
        self.workspace.subscription_status = 'active'
        self.workspace.save()
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'free')
        self.assertTrue(ent.has_feature('api_access'))

    def test_override_effective_tier(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            effective_plan_tier='team_enterprise',
            notes='pilot',
        )
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'team_enterprise')
        self.assertEqual(ent.source_plan_tier, 'free')
        self.assertTrue(ent.override_active)
        self.assertTrue(ent.has_feature('sso'))

    def test_override_limit_and_feature_merge(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            feature_overrides={'sso': True, 'crm': False},
            limit_overrides={'contacts': 5000, 'ai_credits_month': 'unlimited'},
        )
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'free')
        self.assertTrue(ent.has_feature('sso'))
        self.assertFalse(ent.has_feature('crm'))
        self.assertEqual(ent.limits['contacts'], 5000)
        self.assertIsNone(ent.limits['ai_credits_month'])

    def test_expired_override_ignored(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            effective_plan_tier='team_enterprise',
            expires_at=timezone.now() - timedelta(days=1),
        )
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'free')
        self.assertFalse(ent.override_active)


class GateTests(TestCase):
    """Gate mechanics. Pay as you go has no caps, so limits come from overrides."""

    def setUp(self):
        self.user = User.objects.create_user(
            email='gates@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Gates WS',
            owner=self.user,
            plan_tier='free',
        )

    def _limit(self, **limits):
        WorkspacePlanOverride.objects.update_or_create(
            workspace=self.workspace,
            defaults={'enabled': True, 'limit_overrides': limits},
        )

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_off_allows_locked_feature(self):
        result = check_feature(self.workspace, 'sso')
        self.assertTrue(result.allowed)

    @override_settings(PLAN_ENFORCEMENT_MODE='soft')
    def test_soft_allows_but_marks(self):
        result = check_feature(self.workspace, 'sso')
        self.assertTrue(result.allowed)
        self.assertTrue(result.soft)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_hard_blocks_feature(self):
        result = check_feature(self.workspace, 'sso')
        self.assertFalse(result.allowed)
        with self.assertRaises(PlanGateError):
            assert_feature(self.workspace, 'sso')

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_hard_allows_included_feature(self):
        self.assertTrue(check_feature(self.workspace, 'crm').allowed)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_no_contact_cap_by_default(self):
        self.assertTrue(
            check_quota(self.workspace, 'contacts', used=100_000, delta=1).allowed
        )

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_hard_quota(self):
        self._limit(contacts=10)
        result = check_quota(self.workspace, 'contacts', used=10, delta=1)
        self.assertFalse(result.allowed)
        ok = check_quota(self.workspace, 'contacts', used=9, delta=1)
        self.assertTrue(ok.allowed)
        assert_quota(self.workspace, 'contacts', used=0, delta=1)

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_contacts_always_enforced(self):
        from apps.billing.entitlements import assert_contacts, check_contacts

        self._limit(contacts=10)
        ok = check_contacts(self.workspace, used=9, delta=1)
        self.assertTrue(ok.allowed)
        blocked = check_contacts(self.workspace, used=10, delta=1)
        self.assertFalse(blocked.allowed)
        with self.assertRaises(PlanGateError):
            assert_contacts(self.workspace, used=10, delta=1)

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_always_enforce_blocks_locked_feature(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            feature_overrides={'email_templates': False},
        )
        result = check_feature(
            self.workspace, 'email_templates', always_enforce=True
        )
        self.assertFalse(result.allowed)
        with self.assertRaises(PlanGateError):
            assert_feature(
                self.workspace, 'email_templates', always_enforce=True
            )

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_email_templates_included(self):
        result = check_feature(
            self.workspace, 'email_templates', always_enforce=True
        )
        self.assertTrue(result.allowed)
        assert_feature(self.workspace, 'email_templates', always_enforce=True)


class StripeWebhookPlanTierTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='stripe-plan@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Stripe Plan WS',
            owner=self.user,
        )

    def test_legacy_subscription_lookup_key_maps_to_pay_as_you_go(self):
        handle_stripe_event(
            {
                'id': 'evt_plan_tier_1',
                'type': 'customer.subscription.updated',
                'data': {
                    'object': {
                        'id': 'sub_biz',
                        'status': 'active',
                        'customer': 'cus_biz',
                        'current_period_end': 1_800_000_000,
                        'trial_end': None,
                        'metadata': {'workspace_id': str(self.workspace.id)},
                        'items': {
                            'data': [
                                {
                                    'price': {
                                        'id': 'price_abc',
                                        'currency': 'usd',
                                        'lookup_key': 'team_business_usd_monthly',
                                        'metadata': {
                                            'plan_tier': 'team_business',
                                        },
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
        self.assertEqual(self.workspace.plan_segment, 'team')
        self.assertEqual(self.workspace.subscription_status, 'active')
