"""Tests for account deletion and workspace ownership transfer."""

import uuid
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.users.models import OTP, User
from apps.workspaces.models import Workspace, WorkspaceMembership


class OwnershipTransferTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email='owner@example.com',
            password='testpass123',
            name='Owner User',
        )
        self.admin = User.objects.create_user(
            email='admin@example.com',
            password='testpass123',
            name='Admin User',
        )
        self.workspace = Workspace.objects.create(
            name='Acme Corp',
            owner=self.owner,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )

    def test_owner_can_transfer_ownership(self):
        self.client.force_authenticate(user=self.owner)
        with patch(
            'apps.workspaces.services.ownership_transfer_email.send_ownership_transferred_emails',
        ) as mock_emails:
            response = self.client.post(
                f'/api/v1/workspaces/{self.workspace.id}/transfer-ownership/',
                {'new_owner_user_id': str(self.admin.id)},
                format='json',
            )
        self.assertEqual(response.status_code, 200)
        self.workspace.refresh_from_db()
        self.assertEqual(self.workspace.owner_id, self.admin.id)
        mock_emails.assert_called_once()
        call_kwargs = mock_emails.call_args.kwargs
        self.assertEqual(call_kwargs['previous_owner'], self.owner)
        self.assertEqual(call_kwargs['new_owner'], self.admin)
        self.assertEqual(call_kwargs['workspace'].id, self.workspace.id)

    def test_non_owner_cannot_transfer(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.post(
            f'/api/v1/workspaces/{self.workspace.id}/transfer-ownership/',
            {'new_owner_user_id': str(self.owner.id)},
            format='json',
        )
        self.assertEqual(response.status_code, 403)

    def test_cannot_transfer_to_self(self):
        self.client.force_authenticate(user=self.owner)
        response = self.client.post(
            f'/api/v1/workspaces/{self.workspace.id}/transfer-ownership/',
            {'new_owner_user_id': str(self.owner.id)},
            format='json',
        )
        self.assertEqual(response.status_code, 400)


class AccountDeletionEligibilityTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='member@example.com',
            password='testpass123',
            name='Member User',
        )
        self.owner = User.objects.create_user(
            email='wsowner@example.com',
            password='testpass123',
            name='WS Owner',
        )
        self.workspace = Workspace.objects.create(
            name='Owned Workspace',
            owner=self.owner,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role='admin',
            is_active=True,
            joined_at=timezone.now(),
        )

    def test_member_without_owned_workspace_is_eligible(self):
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='viewer',
            is_active=True,
            joined_at=timezone.now(),
        )
        self.client.force_authenticate(user=self.user)
        response = self.client.get('/api/users/me/delete/eligibility/')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['eligible'])
        self.assertEqual(response.data['blockers'], [])

    def test_workspace_owner_is_blocked(self):
        self.client.force_authenticate(user=self.owner)
        response = self.client.get('/api/users/me/delete/eligibility/')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data['eligible'])
        self.assertEqual(response.data['blockers'][0]['type'], 'workspace_owner')


# Deletion endpoints are rate limited per IP; a real cache (Redis in CI) is shared across tests.
@override_settings(RATELIMIT_ENABLE=False)
class AccountDeletionFlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='delete-me@example.com',
            password='testpass123',
            name='Delete Me',
        )

    # Patch where the view looks it up: it imports the function by name.
    @patch('apps.users.api.account_deletion.send_deletion_otp')
    def test_initiate_sends_otp_when_eligible(self, mock_send):
        self.client.force_authenticate(user=self.user)
        response = self.client.post('/api/users/me/delete/initiate/', {}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['otp_sent'])
        mock_send.assert_called_once()

    @patch('apps.users.services.account_deletion.send_account_deletion_scheduled_email')
    @patch('apps.users.services.account_deletion.send_deletion_otp')
    def test_confirm_schedules_deletion(self, mock_send_otp, mock_scheduled_email):
        from django.contrib.auth.hashers import make_password

        otp_code = '123456'
        OTP.objects.create(
            user=self.user,
            email=self.user.email,
            purpose=OTP.PURPOSE_ACCOUNT_DELETION,
            code=make_password(otp_code),
            expires_at=timezone.now() + timedelta(minutes=10),
        )

        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            '/api/users/me/delete/confirm/',
            {
                'otp_code': otp_code,
                'confirmation': self.user.email,
            },
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn('scheduled_at', response.data)
        self.assertIn('cancel_token', response.data)

        self.user.refresh_from_db()
        self.assertIsNotNone(self.user.deletion_scheduled_at)
        self.assertFalse(self.user.is_active)
        mock_scheduled_email.assert_called_once()

    def test_cancel_restores_account(self):
        cancel_token = uuid.uuid4()
        self.user.deletion_scheduled_at = timezone.now() + timedelta(days=7)
        self.user.deletion_cancel_token = cancel_token
        self.user.is_active = False
        self.user.save()

        with patch('apps.users.services.account_deletion.send_account_deletion_cancelled_email'):
            response = self.client.post(
                '/api/users/me/delete/cancel/',
                {'cancel_token': str(cancel_token)},
                format='json',
            )

        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertIsNone(self.user.deletion_scheduled_at)
        self.assertTrue(self.user.is_active)


# Deletion endpoints are rate limited per IP; a real cache (Redis in CI) is shared across tests.
@override_settings(RATELIMIT_ENABLE=False)
class OTPPurposeIsolationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='otp-user@example.com',
            password='testpass123',
            name='OTP User',
        )

    def test_account_deletion_otp_not_valid_for_login_verify(self):
        from django.contrib.auth.hashers import make_password

        otp_code = '654321'
        OTP.objects.create(
            user=self.user,
            email=self.user.email,
            purpose=OTP.PURPOSE_ACCOUNT_DELETION,
            code=make_password(otp_code),
            expires_at=timezone.now() + timedelta(minutes=10),
        )

        response = self.client.post(
            '/api/auth/otp/verify/',
            {'email': self.user.email, 'code': otp_code},
            format='json',
        )
        self.assertEqual(response.status_code, 400)

    def test_auth_otp_not_valid_for_account_deletion_confirm(self):
        from django.contrib.auth.hashers import make_password

        otp_code = '111222'
        OTP.objects.create(
            user=self.user,
            email=self.user.email,
            purpose=OTP.PURPOSE_AUTH,
            code=make_password(otp_code),
            expires_at=timezone.now() + timedelta(minutes=10),
        )

        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            '/api/users/me/delete/confirm/',
            {
                'otp_code': otp_code,
                'confirmation': self.user.email,
            },
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        self.user.refresh_from_db()
        self.assertIsNone(self.user.deletion_scheduled_at)
