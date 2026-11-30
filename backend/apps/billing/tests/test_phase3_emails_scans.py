"""Phase 3: emails_month + badge_scans usage and gates."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.billing.entitlements import (
    PlanGateError,
    assert_quota,
    count_badge_scans,
    count_emails_month,
    usage_snapshot,
)
from apps.email_campaigns.models.send_log import EmailSendLog, SendLogStatus
from apps.email_campaigns.services.send_orchestrator import _emails_month_quota_block
from apps.leads.models import Lead
from apps.leads.models.person import Person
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
            plan_tier='individual_elite',
            plan_segment='individual',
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
    def test_emails_quota_block_when_at_zero_limit(self):
        self.workspace.plan_tier = 'free'
        self.workspace.save(update_fields=['plan_tier'])
        blocked = _emails_month_quota_block(self.workspace)
        self.assertIsNotNone(blocked)
        self.assertEqual(blocked['reason'], 'plan_quota_emails_month')

    @override_settings(PLAN_ENFORCEMENT_MODE='off')
    def test_emails_quota_allows_when_off(self):
        self.workspace.plan_tier = 'free'
        self.workspace.save(update_fields=['plan_tier'])
        self.assertIsNone(_emails_month_quota_block(self.workspace))


class BadgeScanUsageTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='scan-quota@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Scan Quota WS',
            owner=self.user,
            plan_tier='free',
            plan_segment='individual',
        )

    def test_count_badge_scans_from_ocr_leads(self):
        for i in range(3):
            person = Person.objects.create(primary_email=f'scan{i}@test.com')
            Lead.objects.create(
                workspace=self.workspace,
                person=person,
                source='ocr',
                captured_by=self.user,
            )
        self.assertEqual(count_badge_scans(self.workspace), 3)

    @override_settings(PLAN_ENFORCEMENT_MODE='hard')
    def test_badge_scans_quota_at_free_limit(self):
        for i in range(10):
            person = Person.objects.create(primary_email=f'limit{i}@test.com')
            Lead.objects.create(
                workspace=self.workspace,
                person=person,
                source='ocr',
                captured_by=self.user,
            )
        with self.assertRaises(PlanGateError):
            assert_quota(
                self.workspace,
                'badge_scans',
                used=count_badge_scans(self.workspace),
                delta=1,
            )

    def test_usage_snapshot_includes_new_keys(self):
        snap = usage_snapshot(self.workspace)
        self.assertIn('emails_month', snap)
        self.assertIn('badge_scans', snap)
        self.assertIn('digital_cards', snap)
        self.assertEqual(snap['emails_month']['used'], 0)
        self.assertEqual(snap['badge_scans']['limit'], 10)
