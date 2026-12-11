"""Flat product credit rates for enrichment."""

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.billing.models import CreditLedgerEntry
from apps.billing.services.credits.context import credits_scope
from apps.billing.services.credits.grants import ensure_period_credit_grant
from apps.billing.services.credits.product import (
    ACTION_LEAD_ENRICH,
    ACTION_LEAD_ENRICH_PHONE,
    charge_enrich_credits,
    product_credit_cost,
    skip_vendor_debit_for_feature,
)
from apps.billing.services.credits.providers import record_apollo_people_match, record_llm_usage
from apps.workspaces.models import Workspace

User = get_user_model()


@override_settings(PRODUCT_CREDITS_PRIMARY=True)
class ProductCreditRateTests(TestCase):
    def test_rate_card(self):
        self.assertEqual(product_credit_cost(ACTION_LEAD_ENRICH), Decimal('3.0000'))
        self.assertEqual(product_credit_cost(ACTION_LEAD_ENRICH_PHONE), Decimal('10.0000'))


@override_settings(PRODUCT_CREDITS_PRIMARY=True, PLAN_ENFORCEMENT_MODE='off')
class ProductCreditChargeTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email='credits@example.com',
            password='pass',
            name='Credits',
        )
        self.workspace = Workspace.objects.create(
            name='Product Credits',
            owner=self.owner,
            plan_tier='team_professional',
            subscription_status='active',
        )
        ensure_period_credit_grant(self.workspace)

    def test_enrich_and_phone_rates(self):
        from types import SimpleNamespace

        lead = SimpleNamespace(id='lead-enrich-1', workspace=self.workspace)
        basic = charge_enrich_credits(workspace=self.workspace, lead=lead, phone_reveal=False)
        self.assertEqual(basic.credits, Decimal('3.0000'))
        phone = charge_enrich_credits(workspace=self.workspace, lead=lead, phone_reveal=True)
        self.assertEqual(phone.credits, Decimal('10.0000'))
        # Different actions → different idempotency keys
        self.assertEqual(
            CreditLedgerEntry.objects.filter(feature='lead_enrich').count(),
            2,
        )

    def test_vendor_openai_skipped_inside_product_feature(self):
        with credits_scope(workspace_id=self.workspace.id, feature='lead_enrich'):
            self.assertTrue(skip_vendor_debit_for_feature())
            entry = record_llm_usage(
                provider='openai',
                usage={'prompt_tokens': 1000, 'completion_tokens': 0},
                model='gpt-4o-mini',
            )
        self.assertIsNone(entry)
        self.assertEqual(CreditLedgerEntry.objects.filter(source='openai').count(), 0)

    def test_vendor_apollo_skipped_inside_lead_enrich(self):
        with credits_scope(workspace_id=self.workspace.id, feature='lead_enrich'):
            entry = record_apollo_people_match(
                {'email': 'a@example.com', 'reveal_personal_emails': True}
            )
        self.assertIsNone(entry)
        self.assertEqual(CreditLedgerEntry.objects.filter(source='apollo_people_match').count(), 0)


@override_settings(PRODUCT_CREDITS_PRIMARY=True, PLAN_ENFORCEMENT_MODE='hard')
class ProductCreditGateTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(
            name='Empty Credits',
            plan_tier='team_professional',
            subscription_status='active',
        )
        # No grant — balance stays 0

    def test_hard_mode_blocks_enrich_charge(self):
        from types import SimpleNamespace

        from apps.billing.entitlements.gates import PlanGateError

        lead = SimpleNamespace(id='blocked-lead', workspace=self.workspace)
        with self.assertRaises(PlanGateError) as ctx:
            charge_enrich_credits(workspace=self.workspace, lead=lead)
        self.assertEqual(ctx.exception.code, 'insufficient_credits')


@override_settings(PRODUCT_CREDITS_PRIMARY=False)
class ProductCreditsOffTests(TestCase):
    def test_vendor_still_records_when_primary_off(self):
        workspace = Workspace.objects.create(name='Legacy Vendor')
        with credits_scope(workspace_id=workspace.id, feature='lead_enrich'):
            self.assertFalse(skip_vendor_debit_for_feature())
            entry = record_llm_usage(
                provider='openai',
                usage={'prompt_tokens': 1000, 'completion_tokens': 0},
            )
        self.assertIsNotNone(entry)
        self.assertEqual(entry.credits, Decimal('1.0000'))
