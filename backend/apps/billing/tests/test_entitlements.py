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
    def test_normalize_lookup_keys(self):
        self.assertEqual(
            normalize_plan_tier('team_business_usd_monthly'), 'team_business'
        )
        self.assertEqual(
            normalize_plan_tier('individual_pro_usd_monthly'), 'individual_pro'
        )
        self.assertEqual(
            normalize_plan_tier('individual_solo_usd_monthly'), 'individual_solo'
        )
        self.assertEqual(
            normalize_plan_tier('individual_solo_usd_yearly'), 'individual_solo'
        )
        self.assertEqual(normalize_plan_tier('solo'), 'individual_solo')
        self.assertEqual(normalize_plan_tier('business'), 'team_business')
        self.assertEqual(normalize_plan_tier(''), 'free')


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
            plan_segment='individual',
        )

    def test_free_defaults(self):
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'free')
        self.assertEqual(ent.limits['contacts'], 10)
        self.assertIsNone(ent.limits['digital_cards'])
        self.assertEqual(ent.limits['ai_credits_month'], 0)

    def test_individual_solo_limits_match_pricing_copy(self):
        self.workspace.plan_tier = 'individual_solo'
        self.workspace.save(update_fields=['plan_tier'])
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'individual_solo')
        # Sold as Olai "Starter"; the tier id stays individual_solo.
        self.assertEqual(ent.label, 'Starter')
        self.assertEqual(ent.limits['card_scans_month'], 100)
        self.assertEqual(ent.limits['seats'], 1)
        self.assertIsNone(ent.limits['contacts'])
        self.assertIsNone(ent.limits['badge_scans'])
        self.assertIsNone(ent.limits['digital_cards'])
        self.assertEqual(ent.limits['ai_credits_month'], 100)
        self.assertIsNone(ent.limits['personal_calendars'])
        self.assertIsNone(ent.limits['events'])
        self.assertFalse(ent.features.get('offline_capture'))
        self.assertEqual(ent.features.get('ai_enrichment'), 'limited')
        self.assertTrue(ent.features.get('meeting_booking'))
        self.assertTrue(ent.features.get('follow_up_reminder'))
        self.assertFalse(ent.has_feature('email_campaigns'))
        self.assertEqual(ent.features.get('email_templates'), 'basic')
        self.assertTrue(ent.has_feature('email_templates'))
        self.assertFalse(ent.has_feature('crm'))

    def test_lite_digital_cards_unlimited(self):
        self.workspace.plan_tier = 'individual_lite'
        self.workspace.plan_segment = 'individual'
        self.workspace.subscription_status = 'active'
        self.workspace.save()
        ent = get_workspace_entitlements(self.workspace)
        self.assertIsNone(ent.limits['digital_cards'])

    def test_team_business_features(self):
        self.workspace.plan_tier = 'team_business'
        self.workspace.plan_segment = 'team'
        self.workspace.subscription_status = 'active'
        self.workspace.save()
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'team_business')
        self.assertTrue(ent.has_feature('email_campaigns'))
        self.assertTrue(ent.has_feature('api_access'))
        self.assertEqual(ent.limits['seats'], 10)
        self.assertEqual(ent.limits['registrations'], 500)
        self.assertEqual(ent.limits['ai_credits_month'], 10000)

    def test_override_effective_tier(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            effective_plan_tier='team_growth',
            notes='pilot',
        )
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'team_growth')
        self.assertEqual(ent.source_plan_tier, 'free')
        self.assertTrue(ent.override_active)
        self.assertEqual(ent.limits['seats'], 20)

    def test_override_limit_and_feature_merge(self):
        self.workspace.plan_tier = 'individual_lite'
        self.workspace.save(update_fields=['plan_tier'])
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            feature_overrides={'export': True, 'crm': True},
            limit_overrides={'contacts': 5000, 'ai_credits_month': 'unlimited'},
        )
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'individual_lite')
        self.assertTrue(ent.has_feature('crm'))
        self.assertEqual(ent.limits['contacts'], 5000)
        self.assertIsNone(ent.limits['ai_credits_month'])

    def test_expired_override_ignored(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            effective_plan_tier='team_business',
            expires_at=timezone.now() - timedelta(days=1),
        )
        ent = get_workspace_entitlements(self.workspace)
        self.assertEqual(ent.plan_tier, 'free')
        self.assertFalse(ent.override_active)


class GateTests(TestCase):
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

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_off_allows_locked_feature(self):
        result = check_feature(self.workspace, 'crm')
        self.assertTrue(result.allowed)

    @override_settings(PLAN_ENFORCEMENT_MODE='soft')
    def test_soft_allows_but_marks(self):
        result = check_feature(self.workspace, 'crm')
        self.assertTrue(result.allowed)
        self.assertTrue(result.soft)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_hard_blocks_feature(self):
        result = check_feature(self.workspace, 'crm')
        self.assertFalse(result.allowed)
        with self.assertRaises(PlanGateError):
            assert_feature(self.workspace, 'crm')

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_hard_quota(self):
        result = check_quota(self.workspace, 'contacts', used=10, delta=1)
        self.assertFalse(result.allowed)
        ok = check_quota(self.workspace, 'contacts', used=9, delta=1)
        self.assertTrue(ok.allowed)
        assert_quota(self.workspace, 'contacts', used=0, delta=1)

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_contacts_always_enforced(self):
        from apps.billing.entitlements import assert_contacts, check_contacts

        ok = check_contacts(self.workspace, used=9, delta=1)
        self.assertTrue(ok.allowed)
        blocked = check_contacts(self.workspace, used=10, delta=1)
        self.assertFalse(blocked.allowed)
        with self.assertRaises(PlanGateError):
            assert_contacts(self.workspace, used=10, delta=1)

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_individual_digital_cards_are_unlimited(self):
        from apps.billing.entitlements import (
            assert_digital_cards,
            check_digital_cards,
        )

        self.workspace.plan_segment = 'individual'
        self.workspace.save(update_fields=['plan_segment'])
        ok = check_digital_cards(self.workspace, used=50, delta=1)
        self.assertTrue(ok.allowed)
        self.assertIsNone(ok.limit)
        assert_digital_cards(self.workspace, used=50, delta=1)

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_email_templates_always_enforced_on_free(self):
        result = check_feature(
            self.workspace, 'email_templates', always_enforce=True
        )
        self.assertFalse(result.allowed)
        with self.assertRaises(PlanGateError):
            assert_feature(
                self.workspace, 'email_templates', always_enforce=True
            )

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_email_templates_allowed_on_lite(self):
        self.workspace.plan_tier = 'individual_lite'
        self.workspace.save(update_fields=['plan_tier'])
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

    def test_subscription_sets_plan_tier_from_lookup_key(self):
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
        self.assertEqual(self.workspace.plan_tier, 'team_business')
        self.assertEqual(self.workspace.plan_segment, 'team')
        self.assertEqual(self.workspace.subscription_status, 'active')
