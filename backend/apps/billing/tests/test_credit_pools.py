"""Plan credits reset each period; purchased packs roll over; spend plan first."""

from datetime import datetime, timezone as dt_timezone
from decimal import Decimal

from django.test import TestCase, override_settings

from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.credit_packs import grant_stripe_credit_pack
from apps.billing.services.credits.grants import ensure_period_credit_grant
from apps.billing.services.credits.ledger import record_usage
from apps.workspaces.models import Workspace


@override_settings(PLAN_ENFORCEMENT_MODE='off', PRODUCT_CREDITS_PRIMARY=True)
class CreditPoolTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(
            name='Pool WS',
            plan_tier='team_business',
            plan_segment='team',
            subscription_status='active',
            subscription_current_period_end=datetime(
                2026, 11, 1, tzinfo=dt_timezone.utc
            ),
        )
        # Cap monthly grant at 1000 via override for predictable tests
        from apps.billing.models import WorkspacePlanOverride

        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            effective_plan_tier='team_business',
            limit_overrides={'ai_credits_month': 1000},
        )

    def test_plan_grant_goes_to_plan_pool(self):
        ensure_period_credit_grant(self.workspace)
        bal = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(bal.plan_balance, Decimal('1000.0000'))
        self.assertEqual(bal.purchased_balance, Decimal('0.0000'))
        self.assertEqual(bal.balance, Decimal('1000.0000'))
        self.assertEqual(bal.plan_period_key, '2026-11-01')

    def test_purchased_pack_rolls_over_when_plan_expires(self):
        ensure_period_credit_grant(self.workspace)
        grant_stripe_credit_pack(
            workspace=self.workspace,
            credits=500,
            checkout_session_id='cs_pool_pack_1',
            lookup_key='addon_credits_500_usd',
        )
        bal = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(bal.plan_balance, Decimal('1000.0000'))
        self.assertEqual(bal.purchased_balance, Decimal('500.0000'))
        self.assertEqual(bal.balance, Decimal('1500.0000'))

        # Move to next billing period
        self.workspace.subscription_current_period_end = datetime(
            2026, 12, 1, tzinfo=dt_timezone.utc
        )
        self.workspace.save(update_fields=['subscription_current_period_end'])

        ensure_period_credit_grant(self.workspace)
        bal.refresh_from_db()
        # Old plan leftover expired; new 1000 granted; purchased kept
        self.assertEqual(bal.plan_balance, Decimal('1000.0000'))
        self.assertEqual(bal.purchased_balance, Decimal('500.0000'))
        self.assertEqual(bal.balance, Decimal('1500.0000'))
        self.assertEqual(bal.plan_period_key, '2026-12-01')
        self.assertTrue(
            CreditLedgerEntry.objects.filter(
                workspace=self.workspace,
                source='plan_expire',
            ).exists()
        )

    def test_spend_uses_plan_before_purchased(self):
        ensure_period_credit_grant(self.workspace)
        grant_stripe_credit_pack(
            workspace=self.workspace,
            credits=100,
            checkout_session_id='cs_pool_pack_2',
        )
        # Spend 50 — should come entirely from plan
        record_usage(
            workspace_id=self.workspace.pk,
            source='lead_ocr_card',
            raw_quantity=1,
            credits=Decimal('50'),
            raw_unit='call',
            multiplier=Decimal('1'),
            feature='lead_ocr',
            enforce_balance=False,
        )
        bal = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(bal.plan_balance, Decimal('950.0000'))
        self.assertEqual(bal.purchased_balance, Decimal('100.0000'))

        # Spend 980 — drains remaining plan (950) then 30 from purchased
        record_usage(
            workspace_id=self.workspace.pk,
            source='lead_enrich',
            raw_quantity=1,
            credits=Decimal('980'),
            raw_unit='call',
            multiplier=Decimal('1'),
            feature='lead_enrich',
            enforce_balance=False,
        )
        bal.refresh_from_db()
        self.assertEqual(bal.plan_balance, Decimal('0.0000'))
        self.assertEqual(bal.purchased_balance, Decimal('70.0000'))
        self.assertEqual(bal.balance, Decimal('70.0000'))

    def test_period_change_expires_only_remaining_plan(self):
        ensure_period_credit_grant(self.workspace)
        record_usage(
            workspace_id=self.workspace.pk,
            source='event_discovery',
            raw_quantity=1,
            credits=Decimal('200'),
            raw_unit='call',
            multiplier=Decimal('1'),
            feature='event_discovery',
            enforce_balance=False,
        )
        grant_stripe_credit_pack(
            workspace=self.workspace,
            credits=300,
            checkout_session_id='cs_pool_pack_3',
        )
        bal = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(bal.plan_balance, Decimal('800.0000'))
        self.assertEqual(bal.purchased_balance, Decimal('300.0000'))

        self.workspace.subscription_current_period_end = datetime(
            2026, 12, 1, tzinfo=dt_timezone.utc
        )
        self.workspace.save(update_fields=['subscription_current_period_end'])
        ensure_period_credit_grant(self.workspace)
        bal.refresh_from_db()
        expire = CreditLedgerEntry.objects.get(
            workspace=self.workspace, source='plan_expire'
        )
        self.assertEqual(expire.credits, Decimal('800.0000'))
        self.assertEqual(bal.purchased_balance, Decimal('300.0000'))
        self.assertEqual(bal.plan_balance, Decimal('1000.0000'))
        self.assertEqual(bal.balance, Decimal('1300.0000'))

    def test_plan_spent_follows_ledger_not_cap(self):
        from apps.billing.entitlements.usage import usage_snapshot

        before = usage_snapshot(self.workspace)
        self.assertEqual(Decimal(before['ai_credits']['plan_spent']), Decimal('0'))

        ensure_period_credit_grant(self.workspace)
        record_usage(
            workspace_id=self.workspace.pk,
            source='lead_enrich',
            raw_quantity=1,
            credits=Decimal('40'),
            raw_unit='call',
            multiplier=Decimal('1'),
            feature='lead_enrich',
            enforce_balance=False,
        )
        after = usage_snapshot(self.workspace)
        self.assertEqual(Decimal(after['ai_credits']['plan_spent']), Decimal('40'))
        self.assertEqual(after['ai_credits']['monthly_grant'], 1000)
