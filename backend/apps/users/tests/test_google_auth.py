"""Tests for Google ID token verification and user resolution."""

from unittest.mock import patch

from django.db import connection
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.users.models import AuthProviderAccount, User


GOOGLE_CLAIMS = {
    'iss': 'https://accounts.google.com',
    'sub': '117195656573339230416',
    'email': 'maharajakumar28@gmail.com',
    'email_verified': 'true',
    'aud': 'web-client-id.apps.googleusercontent.com',
    'name': 'Maharaja Kumar V',
    'given_name': 'Maharaja',
    'family_name': 'Kumar V',
    'picture': 'https://lh3.googleusercontent.com/a/example',
}


def _ensure_auth_provider_table():
    """Create auth_provider_accounts when pytest runs with --nomigrations."""
    table_names = connection.introspection.table_names()
    if AuthProviderAccount._meta.db_table in table_names:
        return
    with connection.schema_editor() as editor:
        editor.create_model(AuthProviderAccount)


@override_settings(GOOGLE_ALLOWED_AUDIENCES=['web-client-id.apps.googleusercontent.com'])
class GoogleAuthApiTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_auth_provider_table()

    def setUp(self):
        self.client = APIClient()
        self.url = '/api/v1/users/auth/google/'
        self.mobile_url = '/api/v1/users/auth/google/mobile/'
        AuthProviderAccount.objects.all().delete()
        User.objects.filter(email='maharajakumar28@gmail.com').delete()

    @patch('apps.users.api.google_auth.verify_google_id_token')
    def test_new_user_signup_returns_jwt(self, mock_verify):
        mock_verify.return_value = GOOGLE_CLAIMS
        response = self.client.post(
            self.url,
            {'id_token': 'fake-token'},
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        self.assertIn('access', response.data)
        self.assertIn('refresh', response.data)
        self.assertIn('active_workspace', response.data)
        self.assertIn('memberships', response.data)
        self.assertIsNotNone(response.data['active_workspace'])
        user = User.objects.get(email='maharajakumar28@gmail.com')
        account = AuthProviderAccount.objects.get(
            provider='google',
            provider_account_id=GOOGLE_CLAIMS['sub'],
        )
        self.assertEqual(account.user_id, user.id)

    @patch('apps.users.api.google_auth.verify_google_id_token')
    def test_existing_google_sub_logs_in(self, mock_verify):
        mock_verify.return_value = GOOGLE_CLAIMS
        self.client.post(self.url, {'id_token': 't1'}, format='json')
        response = self.client.post(self.url, {'id_token': 't2'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(User.objects.filter(email='maharajakumar28@gmail.com').count(), 1)

    @patch('apps.users.api.google_auth.verify_google_id_token')
    def test_links_google_to_existing_email_user(self, mock_verify):
        existing = User.objects.create_user(
            email='maharajakumar28@gmail.com',
            password='localpass123',
            name='Existing User',
        )
        mock_verify.return_value = GOOGLE_CLAIMS
        response = self.client.post(self.url, {'id_token': 'fake'}, format='json')
        self.assertEqual(response.status_code, 200)
        account = AuthProviderAccount.objects.get(
            provider='google',
            provider_account_id=GOOGLE_CLAIMS['sub'],
        )
        self.assertEqual(account.user_id, existing.id)

    @patch('apps.users.api.google_auth.verify_google_id_token')
    def test_accepts_camel_case_id_token(self, mock_verify):
        mock_verify.return_value = GOOGLE_CLAIMS
        response = self.client.post(
            self.mobile_url,
            {'idToken': 'fake-token'},
            format='json',
        )
        self.assertEqual(response.status_code, 201)

    @patch('apps.users.api.google_auth.verify_google_id_token')
    def test_accepts_native_sdk_wrapper_payload(self, mock_verify):
        mock_verify.return_value = GOOGLE_CLAIMS
        response = self.client.post(
            self.mobile_url,
            {
                'type': 'success',
                'data': {'idToken': 'fake-token'},
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)

    @patch('apps.users.api.google_auth.verify_google_id_token')
    def test_invalid_audience_rejected(self, mock_verify):
        from apps.users.services.google_token_service import GoogleTokenVerificationError

        mock_verify.side_effect = GoogleTokenVerificationError(
            'Invalid ID token audience',
            status_code=400,
        )
        response = self.client.post(self.url, {'id_token': 'bad'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['error'], 'Invalid ID token audience')

    def test_missing_token_rejected(self):
        response = self.client.post(self.url, {}, format='json')
        self.assertEqual(response.status_code, 400)
