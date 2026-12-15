"""Tests for plan credit grants, hard-stop consume, and seat/contact quotas."""

from datetime import timezone as dt_timezone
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
from apps.billing.models import (
    CreditLedgerEntry,
    WorkspaceCreditBalance,
    WorkspacePlanOverride,
)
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


def _set_overrides(workspace, *, limits=None, tier=''):
    """Pay as you go has no allotment or caps; contracts set them by override."""
    WorkspacePlanOverride.objects.update_or_create(
        workspace=workspace,
        defaults={
            'enabled': True,
            'limit_overrides': limits or {},
            'effective_plan_tier': tier,
        },
    )


class PlanCreditGrantTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='grants@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Grant WS',
            owner=self.user,
            plan_tier='team_enterprise',
            plan_segment='team',
            subscription_status='active',
            subscription_current_period_end=timezone.now() + timedelta(days=20),
        )
        _set_overrides(self.workspace, limits={'ai_credits_month': 5000})

    def test_grants_monthly_allotment(self):
        entry = ensure_period_credit_grant(self.workspace)
        self.assertIsNotNone(entry)
        self.assertEqual(entry.credits, Decimal('5000.0000'))
        self.assertEqual(entry.source, 'plan_grant')
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('5000.0000'))

    def test_grant_is_idempotent_for_same_period(self):
        first = ensure_period_credit_grant(self.workspace)
        second = ensure_period_credit_grant(self.workspace)
        self.assertIsNotNone(first)
        self.assertIsNone(second)
        self.assertEqual(
            CreditLedgerEntry.objects.filter(source='plan_grant').count(), 1
        )

    def test_raised_allotment_tops_up_same_period(self):
        ensure_period_credit_grant(self.workspace)
        _set_overrides(self.workspace, limits={'ai_credits_month': 10000})
        self.workspace = Workspace.objects.get(pk=self.workspace.pk)
        top_up = ensure_period_credit_grant(self.workspace)
        self.assertIsNotNone(top_up)
        self.assertEqual(top_up.credits, Decimal('5000.0000'))  # 10000 - 5000
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('10000.0000'))

    def test_pay_as_you_go_has_no_monthly_grant(self):
        WorkspacePlanOverride.objects.filter(workspace=self.workspace).delete()
        self.workspace = Workspace.objects.get(pk=self.workspace.pk)
        self.workspace.plan_tier = 'free'
        self.workspace.save(update_fields=['plan_tier'])
        self.assertIsNone(ensure_period_credit_grant(self.workspace))

    def test_period_key_uses_subscription_end(self):
        key = period_key_for_workspace(self.workspace)
        end = self.workspace.subscription_current_period_end
        self.assertEqual(key, end.astimezone(dt_timezone.utc).date().isoformat())


class CreditHardStopTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='hardstop@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Hard Stop WS',
            owner=self.user,
            plan_tier='free',
            plan_segment='team',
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
        _set_overrides(self.workspace, limits={'ai_credits_month': 5000})
        self.workspace = Workspace.objects.get(pk=self.workspace.pk)
        ensure_period_credit_grant(self.workspace)
        entry = record_usage(
            workspace_id=self.workspace.id,
            source='apollo_people_match',
            raw_quantity=1,
            idempotency_key='hard:ok:1',
        )
        self.assertIsNotNone(entry)
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('4999.0000'))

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
            plan_segment='team',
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
    def test_no_seat_cap_on_pay_as_you_go(self):
        self.assertTrue(check_seats(self.workspace, used=500).allowed)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_invite_blocked_at_seat_limit(self):
        # A contract seat cap of 1; the owner already occupies it.
        _set_overrides(self.workspace, limits={'seats': 1})
        outcome = invite_email_to_workspace(
            self.workspace,
            self.owner,
            'new-member@test.com',
            'member',
        )
        self.assertFalse(outcome['ok'])
        self.assertEqual(outcome['code'], 'quota_exceeded')

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_seat_limit_follows_enforcement_mode(self):
        # With enforcement off the seat cap does not block invites.
        from apps.billing.entitlements import check_seats

        self.assertTrue(check_seats(self.workspace).allowed)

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
    def test_seat_cap_follows_enforcement_mode(self):
        _set_overrides(self.workspace, limits={'seats': 5})

        self.assertTrue(check_seats(self.workspace, used=5).allowed)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_seat_cap_blocks_under_hard_enforcement(self):
        _set_overrides(self.workspace, limits={'seats': 5})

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
        _set_overrides(self.workspace, limits={'contacts': 10})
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


@override_settings(WELCOME_CREDITS=150)
class WelcomeGrantTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='welcome@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Welcome WS',
            owner=self.user,
            plan_tier='free',
            plan_segment='team',
        )

    def test_signup_grants_welcome_credits_once(self):
        from apps.billing.services.credits.grants import grant_signup_credits

        grant_signup_credits(self.workspace)
        grant_signup_credits(self.workspace)

        entries = CreditLedgerEntry.objects.filter(
            workspace=self.workspace, source='welcome_grant'
        )
        self.assertEqual(entries.count(), 1)
        self.assertEqual(entries.get().credits, Decimal('150.0000'))
        balance = WorkspaceCreditBalance.objects.get(workspace=self.workspace)
        self.assertEqual(balance.balance, Decimal('150.0000'))
        self.assertFalse(
            CreditLedgerEntry.objects.filter(
                workspace=self.workspace, source='plan_grant'
            ).exists()
        )
