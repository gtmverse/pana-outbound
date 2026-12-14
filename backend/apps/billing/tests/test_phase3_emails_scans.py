"""Phase 3: emails_month usage and gates."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.billing.entitlements import (
    count_emails_month,
    usage_snapshot,
)
from apps.billing.models import WorkspacePlanOverride
from apps.email_campaigns.models.send_log import EmailSendLog, SendLogStatus
from apps.email_campaigns.services.send_orchestrator import _emails_month_quota_block
from apps.workspaces.models import Workspace

User = get_user_model()


class EmailsMonthUsageTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='emails-quota@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Emails Quota WS',
            owner=self.user,
            plan_tier='free',
            plan_segment='team',
            subscription_status='active',
        )

    def test_count_emails_month(self):
        EmailSendLog.objects.create(
            workspace=self.workspace,
            recipient_email='a@example.com',
            status=SendLogStatus.SENT,
            sent_at=timezone.now(),
        )
        EmailSendLog.objects.create(
            workspace=self.workspace,
            recipient_email='b@example.com',
            status=SendLogStatus.FAILED,
            sent_at=timezone.now(),
        )
        self.assertEqual(count_emails_month(self.workspace), 1)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_no_email_cap_on_pay_as_you_go(self):
        self.assertIsNone(_emails_month_quota_block(self.workspace))

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_emails_quota_block_when_at_zero_limit(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            limit_overrides={'emails_month': 0},
        )
        blocked = _emails_month_quota_block(self.workspace)
        self.assertIsNotNone(blocked)
        self.assertEqual(blocked['reason'], 'plan_quota_emails_month')

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_emails_quota_allows_when_off(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            limit_overrides={'emails_month': 0},
        )
        self.assertIsNone(_emails_month_quota_block(self.workspace))



class UsageSnapshotTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='snapshot@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Snapshot WS',
            owner=self.user,
            plan_tier='free',
            plan_segment='team',
        )

    def test_usage_snapshot_includes_emails_month(self):
        snap = usage_snapshot(self.workspace)
        self.assertIn('emails_month', snap)
        self.assertNotIn('digital_cards', snap)
        self.assertEqual(snap['emails_month']['used'], 0)
