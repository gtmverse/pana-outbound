from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.context import credits_scope, get_credits_context
from apps.billing.services.credits.ledger import record_usage
from apps.workspaces.models import Workspace

User = get_user_model()


class CreditLedgerTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='credits@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Credits WS')

    def test_record_usage_debits_balance(self):
        entry = record_usage(
            workspace_id=self.workspace.id,
            source='apollo_people_match',
            raw_quantity=1,
            feature='lead_enrich',
            user_id=self.user.id,
            idempotency_key='test:apollo:1',
        )
        self.assertIsNotNone(entry)
        self.assertEqual(entry.credits, Decimal('1.0000'))
        self.assertEqual(entry.direction, CreditLedgerEntry.Direction.DEBIT)
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('-1.0000'))
        self.assertEqual(balance.lifetime_debited, Decimal('1.0000'))

    def test_idempotency_does_not_double_debit(self):
        kwargs = {
            'workspace_id': self.workspace.id,
            'source': 'apollo_people_match',
            'raw_quantity': 1,
            'idempotency_key': 'test:apollo:same',
        }
        first = record_usage(**kwargs)
        second = record_usage(**kwargs)
        self.assertEqual(first.id, second.id)
        self.assertEqual(CreditLedgerEntry.objects.count(), 1)
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.lifetime_debited, Decimal('1.0000'))

    def test_missing_workspace_skips_without_raising(self):
        entry = record_usage(
            source='openai',
            raw_quantity=1000,
            feature='event_discovery',
        )
        self.assertIsNone(entry)
        self.assertEqual(CreditLedgerEntry.objects.count(), 0)

    def test_credits_scope_fills_context(self):
        with credits_scope(
            workspace_id=self.workspace.id,
            user_id=self.user.id,
            feature='lead_enrich',
            reference_type='lead',
            reference_id='abc',
        ):
            ctx = get_credits_context()
            self.assertEqual(ctx.workspace_id, str(self.workspace.id))
            self.assertEqual(ctx.feature, 'lead_enrich')
            entry = record_usage(
                source='openai',
                raw_quantity=1000,
                idempotency_key='test:openai:ctx',
            )
        self.assertEqual(entry.feature, 'lead_enrich')
        self.assertEqual(entry.reference_id, 'abc')
        self.assertEqual(entry.credits, Decimal('1.0000'))
        self.assertEqual(get_credits_context().workspace_id, None)
