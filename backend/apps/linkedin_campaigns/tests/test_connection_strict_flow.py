import uuid
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInConnectionAttempt,
    LinkedInAuthState,
)
from apps.linkedin_campaigns.services.unipile_client import CheckpointRequired, UnipileError

# Re-use the fakes from test_connection_auth
from apps.linkedin_campaigns.tests.test_connection_auth import (
    FakeUnipile,
    CREATED_201,
    account_detail,
    checkpoint,
    ACCOUNT_ID,
)
from apps.linkedin_campaigns.services import connection as conn_service
from apps.linkedin_campaigns.services import connection_auth


class ConnectionStrictFlowTests(TestCase):
    """
    Strict flows for LinkedIn account connection as described:
    1. Connect using email + password.
    2. If 2FA enabled: verify code, then connect.
    3. If 2FA not enabled: connect directly.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email='strict-flow@example.com', password='password123'
        )
        self.workspace = Workspace.objects.create(name='Strict Flow WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role='admin', is_active=True
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

        backoff = patch.object(conn_service, 'VERIFY_BACKOFF_SECONDS', 0)
        backoff.start()
        self.addCleanup(backoff.stop)

    def use_unipile(self, fake: FakeUnipile):
        self.fake = fake
        for module in (conn_service, connection_auth):
            patcher = patch.object(module, 'Unipile', return_value=fake)
            patcher.start()
            self.addCleanup(patcher.stop)
        return fake

    def url(self, path):
        return f'/api/v1/{self.workspace.id}/linkedin-connections/{path}'

    def test_flow_without_2fa_connects_directly(self):
        """
        3. If that LinkedIn account does not have two-factor authentication enabled, 
           connect the account directly after successful email + password authentication.
        """
        self.use_unipile(FakeUnipile(create=CREATED_201, account=account_detail('OK')))

        # 1. Connect using email + password
        response = self.client.post(
            self.url('credentials/'),
            {'username': 'no-2fa@example.com', 'password': 'password123'},
            format='json'
        )
        
        # It should connect immediately
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['state'], LinkedInAuthState.CONNECTED)
        
        # Verify database
        connections = LinkedInConnection.objects.filter(workspace=self.workspace)
        self.assertEqual(connections.count(), 1)
        self.assertEqual(connections.first().status, LinkedInConnectionStatus.CONNECTED)

    def test_flow_with_2fa_requires_verification_then_connects(self):
        """
        2. If that LinkedIn account has two-factor authentication enabled, 
           proceed with the verification step. Only connect after successful verification.
        """
        self.use_unipile(FakeUnipile(
            create=checkpoint('2FA'), 
            solve=CREATED_201, 
            account=account_detail('OK')
        ))

        # 1. Connect using email + password
        response = self.client.post(
            self.url('credentials/'),
            {'username': 'has-2fa@example.com', 'password': 'password123'},
            format='json'
        )

        # 2. Proceeds with verification step
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data['state'], LinkedInAuthState.TWO_FA_REQUIRED)
        self.assertTrue(response.data['requires_code'])
        
        attempt_id = response.data['attempt_id']
        
        # Not connected yet
        connections = LinkedInConnection.objects.filter(workspace=self.workspace)
        self.assertEqual(connections.count(), 0)

        # 3. Supply verification code
        verify_response = self.client.post(
            self.url('checkpoint/'),
            {'attempt_id': attempt_id, 'code': '123456'},
            format='json'
        )

        # Only connect after successful verification
        self.assertEqual(verify_response.status_code, 200)
        self.assertEqual(verify_response.data['state'], LinkedInAuthState.CONNECTED)

        # Verify database
        connections = LinkedInConnection.objects.filter(workspace=self.workspace)
        self.assertEqual(connections.count(), 1)
        self.assertEqual(connections.first().status, LinkedInConnectionStatus.CONNECTED)

