"""Salesforce OAuth: PKCE (required on new orgs) and refresh token rotation."""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse

from django.test import SimpleTestCase

from apps.integrations.services import salesforce_service as sf

REDIRECT = 'https://olai.example/auth/oauth/callback?provider=salesforce'


class SalesforcePkceTests(SimpleTestCase):
    def test_auth_url_sends_s256_challenge_for_state(self):
        url = sf.generate_auth_url(REDIRECT, 'state-1', client_id='cid')
        q = parse_qs(urlparse(url).query)
        self.assertEqual(q['code_challenge_method'], ['S256'])
        self.assertEqual(
            q['code_challenge'][0], sf.pkce_code_challenge(sf.pkce_code_verifier('state-1'))
        )

    def test_verifier_is_valid_and_bound_to_state(self):
        v = sf.pkce_code_verifier('state-1')
        self.assertEqual(v, sf.pkce_code_verifier('state-1'))
        self.assertNotEqual(v, sf.pkce_code_verifier('state-2'))
        self.assertTrue(43 <= len(v) <= 128)
        self.assertRegex(v, r'^[A-Za-z0-9\-_]+$')
        # RFC 7636 appendix B test vector
        self.assertEqual(
            sf.pkce_code_challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
            'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        )

    @patch('apps.integrations.services.salesforce_service.requests.post')
    def test_exchange_sends_code_verifier(self, mock_post):
        mock_post.return_value = MagicMock(status_code=200, **{'json.return_value': {}})
        sf.exchange_code_for_tokens(
            'code', REDIRECT, client_id='cid', client_secret='sec', state='state-1'
        )
        sent = mock_post.call_args.kwargs['data']
        self.assertEqual(sent['code_verifier'], sf.pkce_code_verifier('state-1'))

    @patch('apps.integrations.services.salesforce_service.requests.post')
    def test_exchange_without_state_has_no_verifier(self, mock_post):
        mock_post.return_value = MagicMock(status_code=200, **{'json.return_value': {}})
        sf.exchange_code_for_tokens('code', REDIRECT, client_id='cid', client_secret='sec')
        self.assertNotIn('code_verifier', mock_post.call_args.kwargs['data'])


class SalesforceRefreshRotationTests(SimpleTestCase):
    def _integration(self):
        integ = SimpleNamespace(
            refresh_token='old-refresh',
            oauth_client_id='cid',
            oauth_client_secret='sec',
            access_token_encrypted='',
            refresh_token_encrypted='old-refresh',
            expires_at=None,
        )
        integ.save = MagicMock()
        return integ

    @patch('apps.integrations.services.salesforce_service.requests.post')
    def test_rotated_refresh_token_is_saved(self, mock_post):
        mock_post.return_value = MagicMock(
            status_code=200,
            **{'json.return_value': {'access_token': 'new-access', 'refresh_token': 'new-refresh'}},
        )
        integ = self._integration()
        token, err = sf.refresh_tokens(integ)
        self.assertEqual((token, err), ('new-access', None))
        self.assertEqual(integ.refresh_token_encrypted, 'new-refresh')
        self.assertIn('refresh_token_encrypted', integ.save.call_args.kwargs['update_fields'])

    @patch('apps.integrations.services.salesforce_service.requests.post')
    def test_refresh_without_rotation_keeps_token(self, mock_post):
        mock_post.return_value = MagicMock(
            status_code=200, **{'json.return_value': {'access_token': 'new-access'}}
        )
        integ = self._integration()
        sf.refresh_tokens(integ)
        self.assertEqual(integ.refresh_token_encrypted, 'old-refresh')
        self.assertNotIn('refresh_token_encrypted', integ.save.call_args.kwargs['update_fields'])
