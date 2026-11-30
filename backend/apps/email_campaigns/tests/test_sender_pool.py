"""Tests for weighted sequence sender pool selection."""

from datetime import date
from types import SimpleNamespace
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.email_campaigns.models import (
    EmailSequence,
    MailboxConnection,
    MailboxConnectionStatus,
    MailboxProvider,
    SequenceStatus,
)
from apps.email_campaigns.services.sender_pool import (
    normalize_sender_pool,
    resolve_enrollment_sender,
    resolve_sequence_sender,
    sequence_has_healthy_senders,
    sequence_has_senders,
    validate_sender_pool_for_workspace,
    validate_sender_pool_healthy,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SenderPoolNormalizeTests(TestCase):
    def test_normalize_dedupes_and_clamps(self):
        mid = '11111111-1111-1111-1111-111111111111'
        out = normalize_sender_pool([
            {'mailbox_id': mid, 'weight': 0},
            {'mailbox_id': mid, 'weight': 50},
            {'mailbox_id': 'not-a-uuid', 'weight': 10},
            {'id': '22222222-2222-2222-2222-222222222222', 'weight': 2000},
        ])
        self.assertEqual(len(out), 2)
        self.assertEqual(out[0]['weight'], 1)
        self.assertEqual(out[1]['weight'], 1000)


class SenderPoolResolveTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='pool@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Pool WS', slug='pool-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        today = date.today()
        self.mb_a = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='a@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_limit=100,
            daily_send_reset_at=today,
        )
        self.mb_b = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.OUTLOOK,
            email_address='b@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_limit=100,
            daily_send_reset_at=today,
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Weighted',
            status=SequenceStatus.DRAFT,
            sender_pool=[
                {'mailbox_id': str(self.mb_a.id), 'weight': 1},
                {'mailbox_id': str(self.mb_b.id), 'weight': 99},
            ],
        )

    def test_validate_rejects_foreign_mailbox(self):
        other = Workspace.objects.create(name='Other', slug='other-ws')
        foreign = MailboxConnection.objects.create(
            workspace=other,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='x@example.com',
            status=MailboxConnectionStatus.CONNECTED,
        )
        with self.assertRaises(ValueError):
            validate_sender_pool_for_workspace(
                self.workspace.id,
                [{'mailbox_id': str(foreign.id), 'weight': 1}],
            )

    def test_sequence_has_senders(self):
        self.assertTrue(sequence_has_senders(self.sequence))
        empty = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Empty',
        )
        self.assertFalse(sequence_has_senders(empty))

    def test_validate_sender_pool_healthy_requires_connected(self):
        validate_sender_pool_healthy(
            self.workspace.id,
            sender_pool=self.sequence.sender_pool,
        )
        self.mb_a.status = MailboxConnectionStatus.ERROR
        self.mb_a.save(update_fields=['status'])
        with self.assertRaises(ValueError):
            validate_sender_pool_healthy(
                self.workspace.id,
                sender_pool=self.sequence.sender_pool,
            )
        self.assertFalse(sequence_has_healthy_senders(self.sequence))

    @patch('apps.email_campaigns.services.sender_pool.random.uniform', return_value=0.5)
    def test_resolve_prefers_higher_weight(self, _uniform):
        # total=100, pick=0.5 → first mailbox (weight 1) since cursor hits at 1
        chosen = resolve_sequence_sender(self.sequence)
        self.assertEqual(chosen.id, self.mb_a.id)

    @patch('apps.email_campaigns.services.sender_pool.random.uniform', return_value=50)
    def test_resolve_second_mailbox(self, _uniform):
        chosen = resolve_sequence_sender(self.sequence)
        self.assertEqual(chosen.id, self.mb_b.id)

    def test_skips_mailboxes_at_daily_limit(self):
        self.mb_a.daily_send_count = 100
        self.mb_a.save(update_fields=['daily_send_count'])
        chosen = resolve_sequence_sender(self.sequence)
        self.assertEqual(chosen.id, self.mb_b.id)

    def test_all_at_limit_returns_none(self):
        self.mb_a.daily_send_count = 100
        self.mb_a.save(update_fields=['daily_send_count'])
        self.mb_b.daily_send_count = 100
        self.mb_b.save(update_fields=['daily_send_count'])
        self.assertIsNone(resolve_sequence_sender(self.sequence))


class StickyEnrollmentSenderTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='sticky@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Sticky WS', slug='sticky-ws')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        today = date.today()
        self.mb_a = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.GMAIL,
            email_address='a@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_limit=100,
            daily_send_reset_at=today,
        )
        self.mb_b = MailboxConnection.objects.create(
            workspace=self.workspace,
            connected_by=self.user,
            provider=MailboxProvider.OUTLOOK,
            email_address='b@example.com',
            status=MailboxConnectionStatus.CONNECTED,
            daily_send_limit=100,
            daily_send_reset_at=today,
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='Sticky Seq',
            status=SequenceStatus.ACTIVE,
            sender_pool=[
                {'mailbox_id': str(self.mb_a.id), 'weight': 1},
                {'mailbox_id': str(self.mb_b.id), 'weight': 99},
            ],
        )
        self.enrollment = SimpleNamespace(
            sender_connection_id=self.mb_a.id,
            sender_connection=self.mb_a,
        )

    def test_prefers_sticky_mailbox_over_pool_weights(self):
        chosen = resolve_enrollment_sender(self.sequence, self.enrollment)
        self.assertEqual(chosen.id, self.mb_a.id)

    def test_sticky_at_limit_still_returned_for_defer(self):
        self.mb_a.daily_send_count = 100
        self.mb_a.save(update_fields=['daily_send_count'])
        chosen = resolve_enrollment_sender(self.sequence, self.enrollment)
        self.assertEqual(chosen.id, self.mb_a.id)

    def test_disconnected_sticky_falls_back_to_pool(self):
        self.mb_a.status = MailboxConnectionStatus.DISCONNECTED
        self.mb_a.save(update_fields=['status'])
        with patch(
            'apps.email_campaigns.services.sender_pool.random.uniform',
            return_value=50,
        ):
            chosen = resolve_enrollment_sender(self.sequence, self.enrollment)
        self.assertEqual(chosen.id, self.mb_b.id)
