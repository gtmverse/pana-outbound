"""Olai close-account flow: subscription blockers, feedback, and scheduled deletions."""

from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.billing.services.revenuecat_service import sync_workspace_from_revenuecat_event
from apps.users.models import AccountClosureFeedback, User
from apps.workspaces.models import Workspace, WorkspaceMembership

ELIGIBILITY_URL = '/api/users/me/close/eligibility/'
CLOSE_URL = '/api/users/me/close/'


@patch('apps.workspaces.services.workspace_deletion_email.notify_workspace_deletion_scheduled')
@patch('apps.users.services.account_deletion.send_account_deletion_scheduled_email')
class AccountClosureTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='olai@example.com', password='testpass123', name='Olai User'
        )
        self.workspace = Workspace.objects.create(
            name='My cards', owner=self.user, plan_segment='individual'
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )
        self.client.force_authenticate(user=self.user)

    def _subscribe(self, source, store=''):
        self.workspace.billing_source = source
        self.workspace.subscription_status = 'active'
        self.workspace.subscription_auto_renew = True
        self.workspace.plan_tier = 'individual_pro'
        if source == 'stripe':
            self.workspace.stripe_subscription_id = 'sub_123'
        if store:
            self.workspace.metadata = {'revenuecat_store': store}
        self.workspace.save()

    def test_free_user_is_eligible(self, *_):
        res = self.client.get(ELIGIBILITY_URL)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['eligible'])
        self.assertIsNone(res.data['active_subscription'])

    def test_active_plan_blocks_and_reports_store(self, *_):
        for source, store, expected in [
            ('stripe', '', 'stripe'),
            ('revenuecat', 'APP_STORE', 'app_store'),
            ('revenuecat', 'PLAY_STORE', 'play_store'),
            ('revenuecat', '', 'mobile'),
        ]:
            self.workspace.metadata = {}
            self._subscribe(source, store)
            res = self.client.get(ELIGIBILITY_URL)
            self.assertFalse(res.data['eligible'], source)
            self.assertEqual(res.data['active_subscription']['store'], expected)

    def test_cancelled_plan_no_longer_blocks(self, *_):
        self._subscribe('revenuecat', 'APP_STORE')
        self.workspace.subscription_auto_renew = False
        self.workspace.save()
        self.assertTrue(self.client.get(ELIGIBILITY_URL).data['eligible'])

    def test_close_blocked_with_active_plan(self, *_):
        self._subscribe('stripe')
        res = self.client.post(CLOSE_URL, {'reason': 'too_hard'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertFalse(AccountClosureFeedback.objects.exists())
        self.user.refresh_from_db()
        self.assertIsNone(self.user.deletion_scheduled_at)

    def test_close_schedules_workspace_and_account_and_stores_reason(self, *_):
        res = self.client.post(
            CLOSE_URL,
            {'reason': 'other', 'detail': 'Moving to paper cards'},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['workspaces_scheduled'], 1)

        self.user.refresh_from_db()
        self.workspace.refresh_from_db()
        self.assertIsNotNone(self.user.deletion_scheduled_at)
        self.assertFalse(self.user.is_active)
        self.assertIsNotNone(self.workspace.deletion_scheduled_at)

        fb = AccountClosureFeedback.objects.get()
        self.assertEqual(fb.reason, 'other')
        self.assertEqual(fb.detail, 'Moving to paper cards')
        self.assertEqual(fb.email, 'olai@example.com')
        self.assertEqual(fb.workspace_ids, [str(self.workspace.id)])

    def test_unknown_reason_is_dropped(self, *_):
        self.client.post(CLOSE_URL, {'reason': 'nonsense'}, format='json')
        self.assertEqual(AccountClosureFeedback.objects.get().reason, '')

    def test_shared_workspace_blocks(self, *_):
        teammate = User.objects.create_user(email='mate@example.com', password='x')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=teammate, role='member', is_active=True
        )
        res = self.client.get(ELIGIBILITY_URL)
        self.assertFalse(res.data['eligible'])
        self.assertEqual(res.data['blockers'][0]['type'], 'shared_workspace')


class RevenueCatStoreCaptureTests(TestCase):
    def test_store_saved_on_purchase(self):
        owner = User.objects.create_user(email='rc@example.com', password='x')
        ws = Workspace.objects.create(name='RC', owner=owner)
        sync_workspace_from_revenuecat_event(
            ws,
            {'type': 'INITIAL_PURCHASE', 'app_user_id': 'u1', 'store': 'PLAY_STORE', 'product_id': ''},
        )
        ws.refresh_from_db()
        self.assertEqual(ws.metadata.get('revenuecat_store'), 'PLAY_STORE')
