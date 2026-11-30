"""Tests for plan credit grants, hard-stop consume, and seat/contact quotas."""

import uuid
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.billing.entitlements import (
    assert_quota,
    check_seats,
    count_contacts,
    count_pending_invites,
    count_seats,
    usage_snapshot,
)
from apps.billing.entitlements.gates import PlanGateError
from apps.billing.models import CreditLedgerEntry, WorkspaceCreditBalance
from apps.billing.services.credits.grants import (
    ensure_period_credit_grant,
    period_key_for_workspace,
)
from apps.billing.services.credits.ledger import record_usage
from apps.leads.models import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.services.workspace_invite import invite_email_to_workspace

User = get_user_model()


class PlanCreditGrantTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='grants@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Grant WS',
            owner=self.user,
            plan_tier='individual_pro',
            plan_segment='individual',
            subscription_status='active',
            subscription_current_period_end=timezone.now() + timedelta(days=20),
        )

    def test_grants_monthly_allotment(self):
        entry = ensure_period_credit_grant(self.workspace)
        self.assertIsNotNone(entry)
        self.assertEqual(entry.credits, Decimal('500.0000'))
        self.assertEqual(entry.source, 'plan_grant')
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('500.0000'))

    def test_grant_is_idempotent_for_same_period(self):
        first = ensure_period_credit_grant(self.workspace)
        second = ensure_period_credit_grant(self.workspace)
        self.assertIsNotNone(first)
        self.assertIsNone(second)
        self.assertEqual(
            CreditLedgerEntry.objects.filter(source='plan_grant').count(), 1
        )

    def test_upgrade_tops_up_same_period(self):
        ensure_period_credit_grant(self.workspace)
        self.workspace.plan_tier = 'individual_elite'
        self.workspace.save(update_fields=['plan_tier'])
        top_up = ensure_period_credit_grant(self.workspace)
        self.assertIsNotNone(top_up)
        self.assertEqual(top_up.credits, Decimal('500.0000'))  # 1000 - 500
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('1000.0000'))

    def test_free_tier_no_grant(self):
        self.workspace.plan_tier = 'free'
        self.workspace.save(update_fields=['plan_tier'])
        self.assertIsNone(ensure_period_credit_grant(self.workspace))

    def test_period_key_uses_subscription_end(self):
        key = period_key_for_workspace(self.workspace)
        end = self.workspace.subscription_current_period_end
        self.assertEqual(key, end.astimezone(timezone.utc).date().isoformat())


class CreditHardStopTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='hardstop@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Hard Stop WS',
            owner=self.user,
            plan_tier='individual_lite',
            plan_segment='individual',
            subscription_status='active',
        )

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_off_allows_negative_balance(self):
        entry = record_usage(
            workspace_id=self.workspace.id,
            source='apollo_people_match',
            raw_quantity=1,
            idempotency_key='hard:off:1',
        )
        self.assertIsNotNone(entry)
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('-1.0000'))

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_hard_blocks_when_insufficient(self):
        entry = record_usage(
            workspace_id=self.workspace.id,
            source='apollo_people_match',
            raw_quantity=1,
            idempotency_key='hard:block:1',
        )
        self.assertIsNone(entry)
        self.assertEqual(CreditLedgerEntry.objects.count(), 0)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_hard_allows_when_balance_sufficient(self):
        ensure_period_credit_grant(self.workspace)
        entry = record_usage(
            workspace_id=self.workspace.id,
            source='apollo_people_match',
            raw_quantity=1,
            idempotency_key='hard:ok:1',
        )
        self.assertIsNotNone(entry)
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('99.0000'))

    @override_settings(PLAN_ENFORCEMENT_MODE='soft')
    def test_soft_allows_but_logs(self):
        with patch('apps.billing.services.credits.ledger.logger') as mock_logger:
            entry = record_usage(
                workspace_id=self.workspace.id,
                source='apollo_people_match',
                raw_quantity=1,
                idempotency_key='hard:soft:1',
            )
        self.assertIsNotNone(entry)
        mock_logger.warning.assert_called()


class SeatContactQuotaTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email='quota-owner@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Quota WS',
            owner=self.owner,
            plan_tier='free',
            plan_segment='individual',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role='admin',
            is_active=True,
        )

    def test_count_seats_includes_active(self):
        self.assertEqual(count_seats(self.workspace), 1)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_invite_blocked_at_seat_limit(self):
        # Free plan seats=1; owner already occupies it
        outcome = invite_email_to_workspace(
            self.workspace,
            self.owner,
            'new-member@test.com',
            'member',
        )
        self.assertFalse(outcome['ok'])
        self.assertEqual(outcome['code'], 'quota_exceeded')

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_individual_seat_limit_blocks_invite_when_enforcement_off(self):
        # Individual plans are single-seat products: the cap holds in every mode.
        outcome = invite_email_to_workspace(
            self.workspace,
            self.owner,
            'new-member@test.com',
            'member',
        )
        self.assertFalse(outcome['ok'])
        self.assertEqual(outcome['code'], 'quota_exceeded')
        self.assertEqual(outcome['limit'], 1)
        self.assertEqual(outcome['used'], 1)
        self.assertFalse(
            WorkspaceMembership.objects.filter(
                workspace=self.workspace,
                invited_email='new-member@test.com',
            ).exists()
        )

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_pending_invite_does_not_hold_a_seat(self):
        self.workspace.memberships.update(is_active=False)
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            invited_email='pending@test.com',
            role='viewer',
            invite_token=uuid.uuid4(),
            is_active=False,
        )
        self.assertEqual(count_seats(self.workspace), 0)
        self.assertEqual(count_pending_invites(self.workspace), 1)

        snapshot = usage_snapshot(self.workspace)
        self.assertEqual(snapshot['seats']['used'], 0)
        self.assertEqual(snapshot['seats']['pending_invites'], 1)

        with patch(
            'apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation',
            return_value={'id': 'email-1'},
        ):
            outcome = invite_email_to_workspace(
                self.workspace,
                self.owner,
                'another@test.com',
                'member',
            )
        self.assertTrue(outcome['ok'])

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_team_seats_still_follow_enforcement_mode(self):
        self.workspace.plan_tier = 'team_professional'
        self.workspace.plan_segment = 'team'
        self.workspace.save(update_fields=['plan_tier', 'plan_segment'])

        self.assertTrue(check_seats(self.workspace, used=5).allowed)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_team_seats_blocked_at_limit_under_hard_enforcement(self):
        self.workspace.plan_tier = 'team_professional'
        self.workspace.plan_segment = 'team'
        self.workspace.save(update_fields=['plan_tier', 'plan_segment'])

        self.assertFalse(check_seats(self.workspace, used=5).allowed)

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_invite_allowed_when_seat_is_free(self):
        self.workspace.memberships.update(is_active=False)
        with patch(
            'apps.workspaces.services.workspace_invite.InvitationEmailService.send_invitation',
            return_value={'id': 'email-1'},
        ):
            outcome = invite_email_to_workspace(
                self.workspace,
                self.owner,
                'new-member@test.com',
                'member',
            )
        self.assertTrue(outcome['ok'])

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_contacts_quota_assert(self):
        for i in range(10):
            person = Person.objects.create(primary_email=f'c{i}@test.com')
            Lead.objects.create(
                workspace=self.workspace,
                person=person,
                source='manual',
                captured_by=self.owner,
            )
        self.assertEqual(count_contacts(self.workspace), 10)
        with self.assertRaises(PlanGateError):
            assert_quota(self.workspace, 'contacts', used=10, delta=1)
