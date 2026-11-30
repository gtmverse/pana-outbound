"""FCM device registration and push delivery."""

from types import SimpleNamespace
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.notifications.models import NotificationPreference, UserDevice
from apps.notifications.services import create_notification
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DeviceRegistrationApiTests(TestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(
            email='device-a@example.com', password='x', name='User A'
        )
        self.user_b = User.objects.create_user(
            email='device-b@example.com', password='x', name='User B'
        )
        self.client = APIClient()

    def test_register_binds_the_token_to_the_logged_in_user(self):
        self.client.force_authenticate(user=self.user_a)
        response = self.client.post(
            '/api/v1/devices/',
            {'fcm_token': 'token_123', 'platform': 'ios'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        device = UserDevice.objects.get(fcm_token='token_123')
        self.assertEqual(device.user_id, self.user_a.id)
        self.assertEqual(device.platform, 'ios')

    def test_register_reassigns_the_same_token_to_the_new_user(self):
        UserDevice.objects.create(user=self.user_a, fcm_token='token_123', platform='ios')
        self.client.force_authenticate(user=self.user_b)
        response = self.client.post(
            '/api/v1/devices/',
            {'fcm_token': 'token_123', 'platform': 'android'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(UserDevice.objects.filter(fcm_token='token_123').count(), 1)
        device = UserDevice.objects.get(fcm_token='token_123')
        self.assertEqual(device.user_id, self.user_b.id)
        self.assertEqual(device.platform, 'android')

    def test_unregister_deletes_only_the_current_users_token(self):
        UserDevice.objects.create(user=self.user_a, fcm_token='token_123', platform='ios')
        self.client.force_authenticate(user=self.user_b)
        response = self.client.delete(
            '/api/v1/devices/',
            {'fcm_token': 'token_123'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertTrue(UserDevice.objects.filter(fcm_token='token_123').exists())

        self.client.force_authenticate(user=self.user_a)
        response = self.client.delete(
            '/api/v1/devices/',
            {'fcm_token': 'token_123'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(UserDevice.objects.filter(fcm_token='token_123').exists())

    def test_register_requires_auth_and_a_known_platform(self):
        response = self.client.post(
            '/api/v1/devices/',
            {'fcm_token': 'token_123', 'platform': 'ios'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

        self.client.force_authenticate(user=self.user_a)
        response = self.client.post(
            '/api/v1/devices/',
            {'fcm_token': 'token_123', 'platform': 'web'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(UserDevice.objects.exists())


class PushDeliveryTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Push Workspace')
        self.recipient = User.objects.create_user(
            email='push-recipient@example.com', password='x', name='Recipient'
        )
        self.actor = User.objects.create_user(
            email='push-actor@example.com', password='x', name='Actor'
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.recipient, role='admin', is_active=True
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.actor, role='admin', is_active=True
        )

    def _create(self, **kwargs):
        defaults = dict(
            workspace=self.workspace,
            recipient=self.recipient,
            actor=self.actor,
            category='lead',
            verb='assigned',
            title='Lead assigned',
            description='Acme is yours',
            target_url='/leads/1',
            skip_slack=True,
            skip_teams=True,
        )
        defaults.update(kwargs)
        with patch('apps.notifications.services._push_ws'):
            return create_notification(**defaults)

    @override_settings(FIREBASE_CREDENTIALS_JSON='{"type":"service_account"}')
    @patch('apps.notifications.push.ensure_firebase_app', return_value=True)
    @patch('apps.notifications.push._fcm_send_each')
    def test_in_app_notification_is_pushed_to_every_device(self, send_each, _ensure):
        UserDevice.objects.create(user=self.recipient, fcm_token='phone', platform='ios')
        UserDevice.objects.create(user=self.recipient, fcm_token='tablet', platform='android')
        UserDevice.objects.create(user=self.actor, fcm_token='other', platform='ios')
        send_each.return_value = SimpleNamespace(
            responses=[SimpleNamespace(success=True, exception=None)] * 2
        )

        notification = self._create()

        self.assertIsNotNone(notification)
        send_each.assert_called_once()
        messages = send_each.call_args.args[0]
        self.assertEqual({m['token'] for m in messages}, {'phone', 'tablet'})
        self.assertEqual(messages[0]['data']['workspace_id'], str(self.workspace.id))
        self.assertEqual(messages[0]['data']['notification_id'], str(notification.id))
        self.assertEqual(messages[0]['title'], 'Lead assigned')

    @override_settings(FIREBASE_CREDENTIALS_JSON='')
    @patch('apps.notifications.push.ensure_firebase_app', return_value=False)
    @patch('apps.notifications.push._fcm_send_each')
    def test_email_only_does_not_push(self, send_each, _ensure):
        NotificationPreference.objects.create(
            user=self.recipient,
            workspace=self.workspace,
            category='lead',
            in_app_enabled=False,
            email_enabled=True,
        )
        UserDevice.objects.create(user=self.recipient, fcm_token='phone', platform='ios')
        with patch('apps.notifications.services._queue_email_only'):
            result = self._create()
        self.assertIsNone(result)
        send_each.assert_not_called()

    @override_settings(FIREBASE_CREDENTIALS_JSON='{"type":"service_account"}')
    @patch('apps.notifications.push.ensure_firebase_app', return_value=True)
    @patch('apps.notifications.push._fcm_send_each')
    def test_unregistered_token_is_removed(self, send_each, _ensure):
        UserDevice.objects.create(user=self.recipient, fcm_token='stale', platform='ios')
        UserDevice.objects.create(user=self.recipient, fcm_token='live', platform='ios')
        send_each.return_value = SimpleNamespace(
            responses=[
                SimpleNamespace(success=False, exception=SimpleNamespace(code='UNREGISTERED')),
                SimpleNamespace(success=True, exception=None),
            ]
        )

        self._create()

        self.assertFalse(UserDevice.objects.filter(fcm_token='stale').exists())
        self.assertTrue(UserDevice.objects.filter(fcm_token='live').exists())
