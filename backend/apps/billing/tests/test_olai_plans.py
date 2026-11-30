"""Pana Olai plans: Free, Starter, Pro, Team, Enterprise."""

from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.billing.catalog import catalog_by_lookup_key
from apps.billing.entitlements import PlanGateError, get_workspace_entitlements
from apps.billing.entitlements.catalog import (
    PLAN_CATALOG,
    is_olai_plan,
    normalize_plan_tier,
    plan_tier_rank,
)
from apps.billing.entitlements.gates import check_seats
from apps.billing.entitlements.olai import (
    check_olai_feature,
    olai_feature_allowed,
    olai_provider_gate_error,
)
from apps.billing.entitlements.usage import (
    count_card_scans,
    count_trial_badge_scans,
    effective_contacts_limit,
)
from apps.billing.models import CreditLedgerEntry, PlanUsageEvent
from apps.billing.services.credits.grants import (
    ensure_period_credit_grant,
    period_key_for_workspace,
    plan_credits_roll_over,
    plan_spent_for_period,
)
from apps.billing.services.credits.ledger import POOL_PURCHASED, record_usage
from apps.billing.services.credits.queries import get_workspace_credit_balance
from apps.billing.services.revenuecat_service import resolve_product
from apps.billing.services.scans import (
    authorize_ocr_scan,
    precheck_ocr_scan,
    settle_ocr_scan,
    should_auto_enrich_scan,
)
from apps.billing.services.stripe_service import checkout_trial_days
from apps.workspaces.models import Workspace

User = get_user_model()

CARD = {'card_type': 'business_card'}
BADGE = {'card_type': 'event_badge'}


def _olai_workspace(owner, tier='free', **extra):
    return Workspace.objects.create(
        name=f'Olai {tier}',
        owner=owner,
        plan_tier=tier,
        plan_segment='individual',
        metadata={'plan_segment': 'individual'},
        **extra,
    )


def _add_credits(workspace, amount):
    record_usage(
        workspace_id=workspace.pk,
        source='credit_pack',
        direction=CreditLedgerEntry.Direction.CREDIT,
        raw_quantity=Decimal(amount),
        raw_unit='credit',
        multiplier=Decimal('1'),
        credits=Decimal(amount),
        feature='credit_pack',
        pool=POOL_PURCHASED,
        idempotency_key=f'test-credits:{workspace.pk}:{amount}:{timezone.now().timestamp()}',
        enforce_balance=False,
    )


def _balance(workspace) -> Decimal:
    return Decimal(str(get_workspace_credit_balance(workspace.pk)['balance']))


class OlaiCatalogTests(TestCase):
    def test_plan_values_match_pricing_sheet(self):
        expected = {
            # tier: (label, seats, card_scans_month, ai_credits_month)
            'free': ('Free', 1, 10, 0),
            'individual_solo': ('Starter', 1, 100, 100),
            'olai_pro': ('Pro', 1, None, 200),
            'olai_team': ('Team', 3, None, 250),
            'olai_enterprise': ('Enterprise', 3, None, 250),
        }
        for tier, (label, seats, scans, credits) in expected.items():
            plan = PLAN_CATALOG[tier]
            with self.subTest(tier=tier):
                self.assertEqual(plan.label, label)
                self.assertEqual(plan.segment, 'individual')
                self.assertEqual(plan.limits['seats'], seats)
                self.assertEqual(plan.limits['card_scans_month'], scans)
                self.assertEqual(plan.limits['ai_credits_month'], credits)
                self.assertTrue(is_olai_plan(plan))
        self.assertEqual(PLAN_CATALOG['free'].limits['ai_credits_one_time'], 20)
        self.assertEqual(PLAN_CATALOG['olai_enterprise'].limits['min_seats'], 3)

    def test_feature_ladder(self):
        def has(tier, key):
            value = PLAN_CATALOG[tier].features.get(key)
            return bool(value) and value not in ('none',)

        for key in ('calendar_sync', 'contact_import', 'export', 'lead_capture_form',
                    'pana_branding_removed', 'credit_topups'):
            self.assertFalse(has('free', key), key)
            self.assertTrue(has('individual_solo', key), key)
        self.assertFalse(has('individual_solo', 'lead_source_analytics'))
        self.assertTrue(has('olai_pro', 'lead_source_analytics'))
        for key in ('crm_sync', 'calendly', 'hubspot_meetings', 'webhooks', 'team_roles'):
            self.assertFalse(has('olai_pro', key), key)
            self.assertTrue(has('olai_team', key), key)
        for key in ('dedicated_csm', 'custom_reporting', 'invoice_billing'):
            self.assertFalse(has('olai_team', key), key)
            self.assertTrue(has('olai_enterprise', key), key)
        self.assertEqual(PLAN_CATALOG['free'].features['badge_scanning'], 'trial')
        self.assertEqual(PLAN_CATALOG['free'].limits['badge_scans_lifetime'], 1)
        self.assertEqual(PLAN_CATALOG['olai_pro'].features['badge_scanning'], 'credits')
        self.assertEqual(PLAN_CATALOG['olai_enterprise'].features['badge_scanning'], 'unlimited')

    def test_legacy_and_team_tiers_are_not_olai(self):
        for tier in ('individual_lite', 'individual_pro', 'individual_elite',
                     'individual_host', 'team_business'):
            self.assertFalse(is_olai_plan(PLAN_CATALOG[tier]), tier)

    def test_lookup_keys_resolve_to_olai_tiers(self):
        self.assertEqual(normalize_plan_tier('olai_pro_usd_monthly'), 'olai_pro')
        self.assertEqual(normalize_plan_tier('olai_team_usd_yearly'), 'olai_team')
        self.assertEqual(normalize_plan_tier('individual_pro_usd_monthly'), 'individual_pro')
        self.assertEqual(normalize_plan_tier('individual_solo_usd_monthly'), 'individual_solo')

    def test_rank_order(self):
        order = ['free', 'individual_solo', 'olai_pro', 'olai_team', 'olai_enterprise']
        ranks = [plan_tier_rank(t) for t in order]
        self.assertEqual(ranks, sorted(ranks))
        self.assertEqual(len(set(ranks)), len(ranks))

    def test_stripe_csv_prices(self):
        rows = catalog_by_lookup_key()
        expected = {
            'individual_solo_usd_monthly': (100, 9900, None),
            'individual_solo_usd_yearly': (1000, 99900, None),
            'olai_pro_usd_monthly': (600, 49900, None),
            'olai_pro_usd_yearly': (6000, 499900, None),
            'olai_team_usd_monthly': (1000, 99900, None),
            'olai_team_usd_yearly': (10000, 999900, None),
        }
        for key, (usd, inr, trial) in expected.items():
            row = rows[key]
            with self.subTest(key=key):
                self.assertEqual(row.unit_amount, usd)
                self.assertEqual(row.inr_unit_amount, inr)
                self.assertEqual(row.trial_days, trial)
                self.assertEqual(normalize_plan_tier(row.plan_tier), normalize_plan_tier(key))


class OlaiFeatureGateTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='olai-gates@test.com', password='x')

    def test_free_blocks_starter_features(self):
        ws = _olai_workspace(self.user, 'free')
        for feature in ('export', 'contact_import', 'calendar_sync', 'credit_topups'):
            result = check_olai_feature(ws, feature)
            self.assertFalse(result.allowed, feature)
            self.assertEqual(result.code, 'feature_not_entitled')
        error = olai_provider_gate_error(ws, 'google-calendar')
        self.assertIsNotNone(error)
        self.assertIn('Starter', error.message)

    def test_starter_has_calendar_not_crm(self):
        ws = _olai_workspace(self.user, 'individual_solo', subscription_status='active')
        self.assertIsNone(olai_provider_gate_error(ws, 'google-calendar'))
        self.assertIsNone(olai_provider_gate_error(ws, 'microsoft-calendar'))
        for provider in ('hubspot', 'salesforce', 'zoho-crm', 'calendly'):
            self.assertIsNotNone(olai_provider_gate_error(ws, provider), provider)
        self.assertFalse(olai_feature_allowed(ws.pk, 'crm_sync'))

    def test_team_has_crm_and_webhooks(self):
        ws = _olai_workspace(self.user, 'olai_team', subscription_status='active')
        for provider in ('hubspot', 'salesforce', 'zoho-crm', 'calendly'):
            self.assertIsNone(olai_provider_gate_error(ws, provider), provider)
        self.assertTrue(check_olai_feature(ws, 'webhooks').allowed)

    def test_pana_events_workspace_is_never_gated(self):
        ws = Workspace.objects.create(
            name='Events WS',
            owner=self.user,
            plan_tier='free',
            plan_segment='team',
            metadata={'plan_segment': 'team'},
        )
        self.assertIsNone(olai_provider_gate_error(ws, 'hubspot'))
        self.assertTrue(check_olai_feature(ws, 'export').allowed)

    def test_legacy_individual_tier_is_not_gated(self):
        ws = _olai_workspace(self.user, 'individual_pro', subscription_status='active')
        self.assertIsNone(olai_provider_gate_error(ws, 'hubspot'))

    def test_unknown_provider_is_not_gated(self):
        ws = _olai_workspace(self.user, 'free')
        self.assertIsNone(olai_provider_gate_error(ws, 'slack'))


class OlaiLimitsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='olai-limits@test.com', password='x')

    def test_team_allows_three_seats(self):
        ws = _olai_workspace(self.user, 'olai_team', subscription_status='active')
        self.assertTrue(check_seats(ws, used=2, delta=1).allowed)
        self.assertFalse(check_seats(ws, used=3, delta=1).allowed)

    def test_contacts_cap(self):
        starter = _olai_workspace(self.user, 'individual_solo', subscription_status='active')
        self.assertEqual(effective_contacts_limit(get_workspace_entitlements(starter)), 1000)
        for tier in ('olai_pro', 'olai_team', 'olai_enterprise'):
            ws = _olai_workspace(self.user, tier, subscription_status='active')
            self.assertIsNone(effective_contacts_limit(get_workspace_entitlements(ws)), tier)


@override_settings(PRODUCT_CREDITS_PRIMARY=True, PLAN_ENFORCEMENT_MODE='off')
class OlaiScanTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='olai-scans@test.com', password='x')

    def test_free_card_quota_then_blocked(self):
        ws = _olai_workspace(self.user, 'free', created_at=timezone.now())
        for i in range(10):
            precheck_ocr_scan(ws)
            settle_ocr_scan(workspace=ws, extracted=CARD, reference_type='t', reference_id=i)
        self.assertEqual(count_card_scans(ws), 10)
        with self.assertRaises(PlanGateError) as ctx:
            precheck_ocr_scan(ws)
        self.assertEqual(ctx.exception.code, 'quota_exceeded')
        self.assertEqual(ctx.exception.limit_key, 'card_scans_month')

    def test_card_scans_cost_no_credits_and_count_once(self):
        ws = _olai_workspace(self.user, 'individual_solo', subscription_status='active')
        _add_credits(ws, 10)
        settle_ocr_scan(workspace=ws, extracted=CARD, reference_type='t', reference_id='a')
        settle_ocr_scan(workspace=ws, extracted=CARD, reference_type='t', reference_id='a')
        self.assertEqual(count_card_scans(ws), 1)
        self.assertEqual(_balance(ws), Decimal('10'))

    def test_free_one_badge_scan_uses_one_time_credits(self):
        ws = _olai_workspace(self.user, 'free', created_at=timezone.now())
        ensure_period_credit_grant(ws)
        self.assertTrue(should_auto_enrich_scan(ws, BADGE))
        self.assertFalse(should_auto_enrich_scan(ws, CARD))
        settle_ocr_scan(workspace=ws, extracted=BADGE, reference_type='t', reference_id='fb1')
        # Badge costs 2 of the 20 one-time credits; re-settling is idempotent.
        settle_ocr_scan(workspace=ws, extracted=BADGE, reference_type='t', reference_id='fb1')
        self.assertEqual(_balance(ws), Decimal('18'))
        self.assertEqual(count_trial_badge_scans(ws), 1)
        self.assertEqual(count_card_scans(ws), 0)
        with self.assertRaises(PlanGateError) as ctx:
            authorize_ocr_scan(ws, BADGE)
        self.assertEqual(ctx.exception.code, 'quota_exceeded')
        self.assertEqual(ctx.exception.limit_key, 'badge_scans_lifetime')

    def test_free_badge_needs_credits(self):
        ws = _olai_workspace(self.user, 'free')
        with self.assertRaises(PlanGateError) as ctx:
            authorize_ocr_scan(ws, BADGE)
        self.assertEqual(ctx.exception.code, 'insufficient_credits')

    def test_free_precheck_blocks_when_cards_and_badge_trial_used(self):
        ws = _olai_workspace(self.user, 'free', created_at=timezone.now())
        ensure_period_credit_grant(ws)
        for i in range(10):
            PlanUsageEvent.objects.create(
                workspace=ws, key=PlanUsageEvent.KEY_CARD_SCAN, reference=f'r{i}'
            )
        precheck_ocr_scan(ws)  # the trial badge scan is still possible
        settle_ocr_scan(workspace=ws, extracted=BADGE, reference_type='t', reference_id='fb2')
        with self.assertRaises(PlanGateError):
            precheck_ocr_scan(ws)

    def test_paid_badge_scans_do_not_auto_enrich(self):
        ws = _olai_workspace(self.user, 'individual_solo', subscription_status='active')
        self.assertFalse(should_auto_enrich_scan(ws, BADGE))

    def test_badge_uses_two_credits_on_starter(self):
        ws = _olai_workspace(self.user, 'individual_solo', subscription_status='active')
        with self.assertRaises(PlanGateError) as ctx:
            authorize_ocr_scan(ws, BADGE)
        self.assertEqual(ctx.exception.code, 'insufficient_credits')
        _add_credits(ws, 5)
        settle_ocr_scan(workspace=ws, extracted=BADGE, reference_type='t', reference_id='b1')
        self.assertEqual(_balance(ws), Decimal('3'))
        self.assertEqual(count_card_scans(ws), 0)

    def test_enterprise_badges_are_free(self):
        ws = _olai_workspace(self.user, 'olai_enterprise', subscription_status='active')
        settle_ocr_scan(workspace=ws, extracted=BADGE, reference_type='t', reference_id='e1')
        self.assertEqual(_balance(ws), Decimal('0'))

    def test_precheck_allows_badge_when_card_quota_used_but_credits_left(self):
        ws = _olai_workspace(self.user, 'individual_solo', subscription_status='active')
        for i in range(100):
            PlanUsageEvent.objects.create(
                workspace=ws, key=PlanUsageEvent.KEY_CARD_SCAN, reference=f'r{i}'
            )
        with self.assertRaises(PlanGateError):
            precheck_ocr_scan(ws)
        _add_credits(ws, 2)
        precheck_ocr_scan(ws)  # a badge scan is still possible
        with self.assertRaises(PlanGateError):
            authorize_ocr_scan(ws, CARD)

    def test_pana_events_keeps_credit_charging(self):
        ws = Workspace.objects.create(
            name='Events scans',
            owner=self.user,
            plan_tier='team_business',
            plan_segment='team',
            metadata={'plan_segment': 'team'},
            subscription_status='active',
        )
        _add_credits(ws, 5)
        settle_ocr_scan(workspace=ws, extracted=CARD, reference_type='t', reference_id='x')
        self.assertEqual(_balance(ws), Decimal('4'))
        self.assertEqual(count_card_scans(ws), 0)


class OlaiOneTimeCreditTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='olai-credits@test.com', password='x')

    def test_new_free_workspace_gets_20_once(self):
        ws = _olai_workspace(self.user, 'free')
        ensure_period_credit_grant(ws)
        ensure_period_credit_grant(ws)
        self.assertEqual(_balance(ws), Decimal('20'))

    def test_pana_events_free_workspace_gets_nothing(self):
        ws = Workspace.objects.create(
            name='Events free',
            owner=self.user,
            plan_tier='free',
            plan_segment='team',
            metadata={'plan_segment': 'team'},
        )
        ensure_period_credit_grant(ws)
        self.assertEqual(_balance(ws), Decimal('0'))

    def test_leftover_expires_after_30_days(self):
        ws = _olai_workspace(self.user, 'free')
        ensure_period_credit_grant(ws)
        Workspace.objects.filter(pk=ws.pk).update(
            created_at=timezone.now() - timedelta(days=31)
        )
        ws.refresh_from_db()
        ensure_period_credit_grant(ws)
        self.assertEqual(_balance(ws), Decimal('0'))
        ensure_period_credit_grant(ws)  # idempotent
        self.assertEqual(_balance(ws), Decimal('0'))

    @override_settings(PUBLIC_SIGNUP_ENABLED=True)
    def test_mobile_signup_payload_grants_20_immediately(self):
        """The exact payload the mobile app sends to auth/signup/."""
        from rest_framework.test import APIClient

        res = APIClient().post(
            '/api/v1/users/auth/signup/',
            {
                'name': 'Alex Rivera',
                'email': 'alex.rivera@example.com',
                'password': 'Password123!',
                'company_name': 'NextGen AI Labs',
            },
            format='json',
        )
        self.assertEqual(res.status_code, 201, res.data)
        ws = Workspace.objects.get(owner__email='alex.rivera@example.com')
        self.assertEqual(ws.name, 'NextGen AI Labs')
        self.assertEqual(ws.plan_tier, 'free')
        # Credits exist right after signup; no /credits/balance/ call needed.
        self.assertEqual(_balance(ws), Decimal('20'))

    def test_old_free_workspace_gets_nothing(self):
        ws = _olai_workspace(self.user, 'free')
        Workspace.objects.filter(pk=ws.pk).update(
            created_at=timezone.now() - timedelta(days=60)
        )
        ws.refresh_from_db()
        ensure_period_credit_grant(ws)
        self.assertEqual(_balance(ws), Decimal('0'))


def _utc(*args):
    return datetime(*args, tzinfo=dt_timezone.utc)


def _spend(workspace, amount, ref):
    record_usage(
        workspace_id=workspace.pk,
        source='lead_enrich',
        direction=CreditLedgerEntry.Direction.DEBIT,
        raw_quantity=Decimal(amount),
        raw_unit='credit',
        multiplier=Decimal('1'),
        credits=Decimal(amount),
        feature='lead_enrich',
        idempotency_key=f'test-spend:{workspace.pk}:{ref}',
        enforce_balance=False,
    )


class OlaiTeamMonthlyCreditTests(TestCase):
    """Team: 250 shared credits a month (also on yearly billing), unused carry over."""

    def setUp(self):
        self.user = User.objects.create_user(email='olai-team-credits@test.com', password='x')

    def _yearly(self, tier='olai_team'):
        # Yearly subscription started 2026-01-15, renews 2027-01-15.
        return _olai_workspace(
            self.user,
            tier,
            subscription_status='active',
            subscription_current_period_end=_utc(2027, 1, 15, 10),
        )

    def test_yearly_period_key_is_monthly(self):
        ws = self._yearly()
        with patch('django.utils.timezone.now', return_value=_utc(2026, 1, 20)):
            self.assertEqual(period_key_for_workspace(ws), '2026-02-15')
        with patch('django.utils.timezone.now', return_value=_utc(2026, 2, 16)):
            self.assertEqual(period_key_for_workspace(ws), '2026-03-15')
        with patch('django.utils.timezone.now', return_value=_utc(2026, 12, 20)):
            self.assertEqual(period_key_for_workspace(ws), '2027-01-15')

    def test_monthly_period_key_unchanged(self):
        ws = _olai_workspace(
            self.user,
            'olai_team',
            subscription_status='active',
            subscription_current_period_end=_utc(2026, 2, 15, 10),
        )
        with patch('django.utils.timezone.now', return_value=_utc(2026, 1, 20)):
            self.assertEqual(period_key_for_workspace(ws), '2026-02-15')

    def test_yearly_team_grants_monthly_and_carries_unused(self):
        ws = self._yearly()
        with patch('django.utils.timezone.now', return_value=_utc(2026, 1, 20)):
            ensure_period_credit_grant(ws)
            ensure_period_credit_grant(ws)  # idempotent
            self.assertEqual(_balance(ws), Decimal('250'))
            _spend(ws, 100, 'm1')
            self.assertEqual(_balance(ws), Decimal('150'))

        with patch('django.utils.timezone.now', return_value=_utc(2026, 2, 16)):
            ensure_period_credit_grant(ws)
            ensure_period_credit_grant(ws)
            # 150 carried + 250 new.
            self.assertEqual(_balance(ws), Decimal('400'))
            bal = get_workspace_credit_balance(ws.pk)
            self.assertEqual(
                plan_spent_for_period(ws.pk, '2026-03-15', bal['plan_balance']),
                Decimal('0'),
            )
            _spend(ws, 30, 'm2')
            bal = get_workspace_credit_balance(ws.pk)
            self.assertEqual(
                plan_spent_for_period(ws.pk, '2026-03-15', bal['plan_balance']),
                Decimal('30'),
            )

        with patch('django.utils.timezone.now', return_value=_utc(2026, 3, 16)):
            ensure_period_credit_grant(ws)
            self.assertEqual(_balance(ws), Decimal('620'))

    def test_starter_yearly_grants_monthly_but_expires_unused(self):
        ws = self._yearly('individual_solo')
        with patch('django.utils.timezone.now', return_value=_utc(2026, 1, 20)):
            ensure_period_credit_grant(ws)
            _spend(ws, 40, 's1')
            self.assertEqual(_balance(ws), Decimal('60'))
        with patch('django.utils.timezone.now', return_value=_utc(2026, 2, 16)):
            ensure_period_credit_grant(ws)
            self.assertEqual(_balance(ws), Decimal('100'))

    def test_only_team_and_enterprise_roll_over(self):
        self.assertTrue(PLAN_CATALOG['olai_team'].features['credit_rollover'])
        self.assertTrue(PLAN_CATALOG['olai_enterprise'].features['credit_rollover'])
        for tier in ('free', 'individual_solo', 'olai_pro', 'team_business'):
            self.assertFalse(PLAN_CATALOG[tier].features.get('credit_rollover', False))

    def test_events_workspace_credits_unchanged(self):
        # Pana Outbound workspace on a plan that looks Olai: yearly key and expiry stay.
        ws = Workspace.objects.create(
            name='Events yearly',
            owner=self.user,
            plan_tier='olai_team',
            plan_segment='team',
            metadata={'plan_segment': 'team'},
            subscription_status='active',
            subscription_current_period_end=_utc(2027, 1, 15, 10),
        )
        with patch('django.utils.timezone.now', return_value=_utc(2026, 1, 20)):
            self.assertEqual(period_key_for_workspace(ws), '2027-01-15')
        ent = get_workspace_entitlements(ws)
        self.assertFalse(plan_credits_roll_over(ws, ent))

    def test_credits_are_shared_by_team_members(self):
        ws = _olai_workspace(self.user, 'olai_team', subscription_status='active')
        ensure_period_credit_grant(ws)
        other = User.objects.create_user(email='olai-team-mate@test.com', password='x')
        record_usage(
            workspace_id=ws.pk,
            user_id=other.pk,
            source='lead_enrich',
            direction=CreditLedgerEntry.Direction.DEBIT,
            raw_quantity=Decimal(3),
            raw_unit='credit',
            multiplier=Decimal('1'),
            credits=Decimal(3),
            feature='lead_enrich',
            idempotency_key=f'test-mate:{ws.pk}',
            enforce_balance=False,
        )
        self.assertEqual(_balance(ws), Decimal('247'))


@override_settings(
    APP_DOMAIN='https://events.example.test',
    # Differs from APP_DOMAIN on purpose: Events invites must keep APP_DOMAIN.
    FRONTEND_URL='https://frontend.example.test',
    INDIVIDUAL_FRONTEND_URL='https://olai.example.test',
)
class OlaiTeamInviteTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='olai-team-owner@test.com', password='x')

    def _invite_link(self, ws, email):
        from apps.workspaces.services.workspace_invite import invite_email_to_workspace

        with patch(
            'apps.workspaces.services.email_service.send_platform_email',
            return_value={'ok': True},
        ) as send:
            outcome = invite_email_to_workspace(ws, self.user, email, 'member')
        return outcome, (send.call_args[0][2]['invite_link'] if send.called else None)

    def test_olai_invite_links_to_olai_app(self):
        ws = _olai_workspace(self.user, 'olai_team', subscription_status='active')
        outcome, link = self._invite_link(ws, 'mate@example.test')
        self.assertTrue(outcome['ok'])
        self.assertTrue(link.startswith('https://olai.example.test/invite/accept?token='))

    def test_events_invite_links_to_events_app(self):
        ws = Workspace.objects.create(
            name='Events invite',
            owner=self.user,
            plan_tier='team_business',
            plan_segment='team',
            metadata={'plan_segment': 'team'},
            subscription_status='active',
        )
        _outcome, link = self._invite_link(ws, 'mate2@example.test')
        self.assertTrue(link.startswith('https://events.example.test/invite/accept?token='))


class OlaiBillingTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='olai-billing@test.com', password='x')

    @override_settings(STRIPE_TRIAL_DAYS=0)
    def test_olai_plans_have_no_free_trial(self):
        ws = _olai_workspace(self.user, 'free')
        self.assertEqual(checkout_trial_days(ws, 'individual_solo_usd_monthly'), 0)
        self.assertEqual(checkout_trial_days(ws, 'olai_pro_usd_yearly'), 0)
        self.assertEqual(checkout_trial_days(ws, 'olai_team_usd_monthly'), 0)

    def test_no_second_trial(self):
        ws = _olai_workspace(self.user, 'free', stripe_subscription_id='sub_old')
        self.assertEqual(checkout_trial_days(ws, 'olai_pro_usd_monthly'), 0)

    def test_revenuecat_olai_products(self):
        self.assertEqual(resolve_product('olai_pro_monthly')['plan_tier'], 'olai_pro')
        self.assertEqual(resolve_product('olai_team_annual')['plan_tier'], 'olai_team')
        self.assertEqual(resolve_product('olai_starter_monthly')['plan_tier'], 'individual_solo')
        # Token fallback must not map an Olai product to the legacy $19 Pro.
        self.assertEqual(resolve_product('com.pana.olai.pro.quarterly')['plan_tier'], 'olai_pro')
        self.assertEqual(resolve_product('solo_monthly_usd')['plan_tier'], 'individual_solo')


class OlaiFreePlanFlagTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='olai-free-flag@test.com', password='x')

    @override_settings(OLAI_FREE_PLAN_ENABLED=False)
    def test_paywall_stays_when_flag_off(self):
        from apps.billing.services.subscription_access import (
            individual_requires_subscription,
        )

        ws = _olai_workspace(self.user, 'free')
        self.assertTrue(individual_requires_subscription(ws))

    @override_settings(OLAI_FREE_PLAN_ENABLED=True)
    def test_free_plan_skips_paywall_when_flag_on(self):
        from apps.billing.services.subscription_access import (
            individual_requires_subscription,
        )

        ws = _olai_workspace(self.user, 'free')
        self.assertFalse(individual_requires_subscription(ws))
