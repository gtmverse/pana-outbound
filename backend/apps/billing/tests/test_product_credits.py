"""Flat product credit rates for OCR / enrich / discovery."""

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.context import credits_scope
from apps.billing.services.credits.grants import ensure_period_credit_grant
from apps.billing.services.credits.product import (
    ACTION_EVENT_DISCOVERY,
    ACTION_LEAD_ENRICH,
    ACTION_LEAD_ENRICH_PHONE,
    ACTION_LEAD_OCR_BADGE,
    ACTION_LEAD_OCR_CARD,
    charge_discovery_credits,
    charge_enrich_credits,
    charge_ocr_credits,
    ocr_action_for_card_type,
    product_credit_cost,
    skip_vendor_debit_for_feature,
)
from apps.billing.services.credits.providers import record_apollo_people_match, record_llm_usage
from apps.workspaces.models import Workspace

User = get_user_model()


@override_settings(PRODUCT_CREDITS_PRIMARY=True)
class ProductCreditRateTests(TestCase):
    def test_rate_card(self):
        self.assertEqual(product_credit_cost(ACTION_LEAD_OCR_CARD), Decimal('1.0000'))
        self.assertEqual(product_credit_cost(ACTION_LEAD_OCR_BADGE), Decimal('2.0000'))
        self.assertEqual(product_credit_cost(ACTION_LEAD_ENRICH), Decimal('3.0000'))
        self.assertEqual(product_credit_cost(ACTION_LEAD_ENRICH_PHONE), Decimal('10.0000'))
        self.assertEqual(product_credit_cost(ACTION_EVENT_DISCOVERY), Decimal('5.0000'))

    def test_ocr_action_from_card_type(self):
        self.assertEqual(ocr_action_for_card_type('business_card'), ACTION_LEAD_OCR_CARD)
        self.assertEqual(ocr_action_for_card_type('event_badge'), ACTION_LEAD_OCR_BADGE)
        self.assertEqual(ocr_action_for_card_type('employee_id'), ACTION_LEAD_OCR_BADGE)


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
            plan_tier='individual_solo',
            subscription_status='active',
        )
        ensure_period_credit_grant(self.workspace)

    def test_ocr_card_debits_one(self):
        entry = charge_ocr_credits(
            workspace=self.workspace,
            user=self.owner,
            extracted={'card_type': 'business_card'},
            reference_type='scan_item',
            reference_id='item-1',
        )
        self.assertIsNotNone(entry)
        self.assertEqual(entry.source, ACTION_LEAD_OCR_CARD)
        self.assertEqual(entry.credits, Decimal('1.0000'))
        bal = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(bal.lifetime_debited, Decimal('1.0000'))

    def test_ocr_badge_debits_two(self):
        entry = charge_ocr_credits(
            workspace=self.workspace,
            extracted={'card_type': 'event_badge'},
            reference_type='scan_item',
            reference_id='item-2',
        )
        self.assertEqual(entry.credits, Decimal('2.0000'))

    def test_ocr_idempotent_per_reference(self):
        first = charge_ocr_credits(
            workspace=self.workspace,
            extracted={'card_type': 'business_card'},
            reference_type='scan_item',
            reference_id='same',
        )
        second = charge_ocr_credits(
            workspace=self.workspace,
            extracted={'card_type': 'business_card'},
            reference_type='scan_item',
            reference_id='same',
        )
        self.assertEqual(first.id, second.id)
        self.assertEqual(CreditLedgerEntry.objects.filter(source=ACTION_LEAD_OCR_CARD).count(), 1)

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

    def test_discovery_debits_five(self):
        entry = charge_discovery_credits(
            workspace=self.workspace,
            job_id='job-1',
        )
        self.assertEqual(entry.source, ACTION_EVENT_DISCOVERY)
        self.assertEqual(entry.credits, Decimal('5.0000'))

    def test_vendor_openai_skipped_inside_product_feature(self):
        with credits_scope(workspace_id=self.workspace.id, feature='lead_ocr'):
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
            plan_tier='individual_solo',
            subscription_status='active',
        )
        # No grant — balance stays 0

    def test_hard_mode_blocks_ocr_charge(self):
        from apps.billing.entitlements.gates import PlanGateError

        with self.assertRaises(PlanGateError) as ctx:
            charge_ocr_credits(
                workspace=self.workspace,
                extracted={'card_type': 'business_card'},
                reference_type='scan_item',
                reference_id='blocked',
            )
        self.assertEqual(ctx.exception.code, 'insufficient_credits')


@override_settings(PRODUCT_CREDITS_PRIMARY=False)
class ProductCreditsOffTests(TestCase):
    def test_vendor_still_records_when_primary_off(self):
        workspace = Workspace.objects.create(name='Legacy Vendor')
        with credits_scope(workspace_id=workspace.id, feature='lead_ocr'):
            self.assertFalse(skip_vendor_debit_for_feature())
            entry = record_llm_usage(
                provider='openai',
                usage={'prompt_tokens': 1000, 'completion_tokens': 0},
            )
        self.assertIsNotNone(entry)
        self.assertEqual(entry.credits, Decimal('1.0000'))
