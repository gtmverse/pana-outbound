"""Separate Calendly OAuth app for Olai (``/calendly/olai/callback/``)."""

import hashlib
import hmac
import json
from datetime import timedelta
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import resolve
from django.utils import timezone
from rest_framework.test import APIRequestFactory

from apps.integrations.api.calendly import _refresh_calendly_token_if_needed
from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.providers.calendly.provider import CalendlyConnector
from apps.integrations.services import calendly_apps
from apps.integrations.services.credential_resolver import CalendlyOAuthAdapter
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

API = 'https://api.example.com'
DEFAULT_CB = f'{API}/api/v1/integrations/calendly/callback/'
OLAI_CB = f'{API}/api/v1/integrations/calendly/olai/callback/'

BOTH_APPS = dict(
    CALENDLY_CLIENT_ID='pana-id',
    CALENDLY_CLIENT_SECRET='pana-secret',
    CALENDLY_OLAI_CLIENT_ID='olai-id',
    CALENDLY_OLAI_CLIENT_SECRET='olai-secret',
)


class CalendlyAppsHelperTests(TestCase):
    def test_app_for_redirect_uri(self):
        self.assertEqual(calendly_apps.app_for_redirect_uri(OLAI_CB), 'olai')
        self.assertEqual(calendly_apps.app_for_redirect_uri(OLAI_CB.rstrip('/')), 'olai')
        self.assertEqual(calendly_apps.app_for_redirect_uri(DEFAULT_CB), 'default')
        self.assertEqual(calendly_apps.app_for_redirect_uri(''), 'default')

    @override_settings(**BOTH_APPS)
    def test_credentials_per_app(self):
        self.assertEqual(calendly_apps.oauth_credentials('olai'), ('olai-id', 'olai-secret'))
        self.assertEqual(calendly_apps.oauth_credentials('default'), ('pana-id', 'pana-secret'))
        self.assertEqual(calendly_apps.oauth_credentials(''), ('pana-id', 'pana-secret'))

    @override_settings(**BOTH_APPS)
    def test_olai_redirect_kept_when_configured(self):
        self.assertEqual(calendly_apps.effective_redirect_uri(OLAI_CB), OLAI_CB)

    @override_settings(CALENDLY_OLAI_CLIENT_ID='', CALENDLY_OLAI_CLIENT_SECRET='')
    def test_olai_redirect_falls_back_when_not_configured(self):
        self.assertEqual(calendly_apps.effective_redirect_uri(OLAI_CB), DEFAULT_CB)

    def test_olai_callback_route_exists(self):
        match = resolve('/api/v1/integrations/calendly/olai/callback/')
        self.assertEqual(match.url_name, 'calendly_olai_callback')


@override_settings(**BOTH_APPS)
class CalendlyOlaiConnectTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='cal-olai@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Olai Cal WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = CalendlyConnector()

    def _client_id_in(self, auth_url):
        return parse_qs(urlparse(auth_url).query)['client_id'][0]

    def test_authorize_url_uses_olai_client(self):
        result = self.connector.start_connect(self.workspace, self.user, redirect_uri=OLAI_CB)
        self.assertEqual(self._client_id_in(result['auth_url']), 'olai-id')

    def test_authorize_url_uses_default_client_for_pana(self):
        result = self.connector.start_connect(self.workspace, self.user, redirect_uri=DEFAULT_CB)
        self.assertEqual(self._client_id_in(result['auth_url']), 'pana-id')

    def test_olai_authorize_url_sends_pkce_challenge(self):
        result = self.connector.start_connect(self.workspace, self.user, redirect_uri=OLAI_CB)
        query = parse_qs(urlparse(result['auth_url']).query)
        state = query['state'][0]
        self.assertEqual(query['code_challenge_method'], ['S256'])
        self.assertEqual(
            query['code_challenge'][0],
            calendly_apps.pkce_code_challenge(calendly_apps.pkce_code_verifier(state)),
        )

    def test_pana_authorize_url_has_no_pkce(self):
        result = self.connector.start_connect(self.workspace, self.user, redirect_uri=DEFAULT_CB)
        self.assertNotIn('code_challenge', parse_qs(urlparse(result['auth_url']).query))

    def test_pkce_verifier_is_valid_and_stable(self):
        v = calendly_apps.pkce_code_verifier('abc')
        self.assertEqual(v, calendly_apps.pkce_code_verifier('abc'))
        self.assertNotEqual(v, calendly_apps.pkce_code_verifier('abd'))
        self.assertTrue(43 <= len(v) <= 128)
        self.assertRegex(v, r'^[A-Za-z0-9\-_]+$')
        # RFC 7636 appendix B test vector
        self.assertEqual(
            calendly_apps.pkce_code_challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
            'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        )

    @patch('apps.integrations.providers.calendly.provider.requests.post')
    @patch('apps.integrations.providers.calendly.provider.requests.get')
    def test_callback_exchanges_with_olai_secret_and_stores_app(self, mock_get, mock_post):
        OAuthState.create_state(
            state='olai-state',
            user_id=str(self.user.id),
            redirect_uri=OLAI_CB,
            provider='calendly',
            workspace_id=str(self.workspace.id),
        )
        mock_post.return_value = MagicMock(
            **{'json.return_value': {'access_token': 'a', 'refresh_token': 'r', 'expires_in': 3600}}
        )
        mock_get.return_value = MagicMock(
            **{'json.return_value': {'resource': {'uri': 'u', 'email': 'e@x.com', 'name': 'N'}}}
        )
        request = APIRequestFactory().get('/cb/', {'code': 'c', 'state': 'olai-state'})

        with patch('apps.integrations.api.calendly.register_webhook'), patch(
            'apps.integrations.api.calendly.sync_calendly_event_types'
        ):
            response = self.connector.complete_oauth_redirect(request)

        self.assertEqual(response.status_code, 302)
        sent = mock_post.call_args.kwargs['data']
        self.assertEqual(sent['client_id'], 'olai-id')
        self.assertEqual(sent['client_secret'], 'olai-secret')
        self.assertEqual(sent['redirect_uri'], OLAI_CB)
        self.assertEqual(sent['code_verifier'], calendly_apps.pkce_code_verifier('olai-state'))
        conn = Connection.objects.get(workspace=self.workspace, provider_key='calendly')
        self.assertEqual(conn.config.get('oauth_app'), 'olai')


@override_settings(**BOTH_APPS)
class CalendlyOlaiRefreshTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='cal-olai-ref@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Olai Refresh WS')

    def _adapter(self, config):
        conn = Connection.objects.create(
            workspace=self.workspace,
            created_by=self.user,
            provider_key='calendly',
            external_account_id=str(self.user.id),
            auth_type=AuthType.OAUTH2,
            credentials={'access_token': 'old', 'refresh_token': 'ref'},
            config=config,
            status=ConnectionStatus.CONNECTED,
            expires_at=timezone.now() - timedelta(hours=1),
        )
        return CalendlyOAuthAdapter(conn, self.user)

    def _refresh(self, adapter):
        with patch('apps.integrations.api.calendly.requests.post') as mock_post:
            mock_post.return_value = MagicMock(
                **{'json.return_value': {'access_token': 'new', 'expires_in': 3600}}
            )
            self.assertTrue(_refresh_calendly_token_if_needed(adapter))
            return mock_post.call_args.kwargs['data']

    def test_olai_connection_refreshes_with_olai_client(self):
        sent = self._refresh(self._adapter({'oauth_app': 'olai'}))
        self.assertEqual((sent['client_id'], sent['client_secret']), ('olai-id', 'olai-secret'))

    def test_legacy_connection_refreshes_with_default_client(self):
        sent = self._refresh(self._adapter({}))
        self.assertEqual((sent['client_id'], sent['client_secret']), ('pana-id', 'pana-secret'))


class CalendlyOlaiWebhookTests(TestCase):
    @override_settings(
        CALENDLY_WEBHOOK_SIGNING_KEY='pana-key',
        CALENDLY_OLAI_WEBHOOK_SIGNING_KEY='olai-key',
    )
    @patch('apps.integrations.api.calendly.handle_invitee_created')
    def test_webhook_signed_with_olai_key_is_accepted(self, mock_created):
        body = json.dumps({'event': 'invitee.created', 'payload': {'uri': 'x'}}).encode()
        signature = hmac.new(b'olai-key', body, hashlib.sha256).hexdigest()
        request = APIRequestFactory().post(
            '/webhook/', body, content_type='application/json',
            HTTP_CALENDLY_WEBHOOK_SIGNATURE=signature,
        )
        response = CalendlyConnector().handle_global_webhook(request)
        self.assertEqual(response.status_code, 200)
        mock_created.assert_called_once()

    @override_settings(CALENDLY_WEBHOOK_SIGNING_KEY='pana-key', CALENDLY_OLAI_WEBHOOK_SIGNING_KEY='')
    def test_webhook_with_unknown_key_is_rejected(self):
        body = b'{"event":"invitee.created","payload":{}}'
        signature = hmac.new(b'other-key', body, hashlib.sha256).hexdigest()
        request = APIRequestFactory().post(
            '/webhook/', body, content_type='application/json',
            HTTP_CALENDLY_WEBHOOK_SIGNATURE=signature,
        )
        self.assertFalse(CalendlyConnector().verify_global_webhook(request))
