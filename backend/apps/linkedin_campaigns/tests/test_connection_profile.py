"""LinkedIn account profile enrichment: name/headline/picture pulled from Unipile."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.linkedin_campaigns.models import LinkedInConnection, LinkedInConnectionStatus
from apps.linkedin_campaigns.services import connection as conn_service
from apps.workspaces.models import Workspace


USERS_ME = {
    'object': 'AccountOwnerProfile',
    'provider_id': 'ACoAAB1234',
    'public_identifier': 'mohan-raj',
    'first_name': 'Mohan',
    'last_name': 'Raj',
    'headline': 'Growth Engineer at Mathiverse',
    'location': 'Chennai, Tamil Nadu, India',
    'profile_picture_url': 'https://media.licdn.com/dms/image/mohan.jpg',
    'email': 'mohan@mathiverse.com',
    'premium': True,
    'connections_count': 812,
}

ACCOUNT_DETAIL = {
    'object': 'Account',
    'id': 'acct_1',
    'type': 'LINKEDIN',
    'sources': [{'id': 'src_1', 'status': 'OK'}],
    'connection_params': {'im': {'id': 'ACoAAB1234', 'username': 'mohan-raj'}},
}


def _fake_client(me=USERS_ME, detail=ACCOUNT_DETAIL, me_side_effect=None):
    client = MagicMock()
    client.get_account.return_value = detail
    if me_side_effect is not None:
        client.get_own_profile.side_effect = me_side_effect
    else:
        client.get_own_profile.return_value = me
    return client


class NormalizeProfileTests(TestCase):
    def test_maps_users_me_payload(self):
        profile = conn_service._normalize_profile(USERS_ME, ACCOUNT_DETAIL)

        self.assertEqual(profile['full_name'], 'Mohan Raj')
        self.assertEqual(profile['headline'], 'Growth Engineer at Mathiverse')
        self.assertEqual(profile['location'], 'Chennai, Tamil Nadu, India')
        self.assertEqual(profile['public_identifier'], 'mohan-raj')
        self.assertEqual(profile['provider_id'], 'ACoAAB1234')
        self.assertEqual(profile['profile_url'], 'https://www.linkedin.com/in/mohan-raj')
        self.assertEqual(profile['profile_picture_url'], USERS_ME['profile_picture_url'])
        self.assertEqual(profile['email'], 'mohan@mathiverse.com')
        self.assertTrue(profile['premium'])

    def test_falls_back_to_account_connection_params(self):
        profile = conn_service._normalize_profile({}, ACCOUNT_DETAIL)

        self.assertEqual(profile['public_identifier'], 'mohan-raj')
        self.assertEqual(profile['profile_url'], 'https://www.linkedin.com/in/mohan-raj')

    def test_placeholder_name_is_not_treated_as_a_name(self):
        profile = conn_service._normalize_profile({'name': 'LinkedIn Profile'}, {})

        self.assertEqual(profile['full_name'], '')


class FetchProfileTests(TestCase):
    def test_retries_while_account_is_still_syncing(self):
        client = _fake_client(me_side_effect=[RuntimeError('account not synced'), USERS_ME])

        with patch.object(conn_service.time, 'sleep'):
            profile = conn_service.fetch_linkedin_profile('acct_1', client=client)

        self.assertEqual(client.get_own_profile.call_count, 2)
        self.assertEqual(profile['full_name'], 'Mohan Raj')
        self.assertEqual(profile['sync_error'], '')

    def test_records_error_when_profile_never_arrives(self):
        client = _fake_client(me_side_effect=RuntimeError('boom'))

        with patch.object(conn_service.time, 'sleep'):
            profile = conn_service.fetch_linkedin_profile('acct_1', client=client)

        self.assertEqual(client.get_own_profile.call_count, conn_service.PROFILE_FETCH_ATTEMPTS)
        self.assertIn('boom', profile['sync_error'])
        # Handle still recovered from the account record.
        self.assertEqual(profile['public_identifier'], 'mohan-raj')


class SyncAccountTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email='profile-sync@test.com',
            password='secretpassword123',
        )
        self.workspace = Workspace.objects.create(name='Profile Sync WS')

    def test_stores_full_profile_on_connect(self):
        client = _fake_client()
        with patch.object(conn_service, 'Unipile', return_value=client):
            connection = conn_service.sync_unipile_account_to_db(
                self.workspace, self.user, {'account_id': 'acct_1'},
            )

        self.assertEqual(connection.linkedin_username, 'Mohan Raj')
        self.assertEqual(connection.linkedin_profile_url, 'https://www.linkedin.com/in/mohan-raj')
        self.assertEqual(connection.linkedin_provider_id, 'ACoAAB1234')
        self.assertEqual(connection.label, 'mohan@mathiverse.com')
        self.assertEqual(connection.status, LinkedInConnectionStatus.CONNECTED)
        self.assertEqual(connection.config['headline'], 'Growth Engineer at Mathiverse')
        self.assertEqual(connection.config['location'], 'Chennai, Tamil Nadu, India')
        self.assertEqual(
            connection.config['profile_picture_url'], USERS_ME['profile_picture_url'],
        )
        self.assertTrue(connection.config['profile_synced_at'])
        self.assertEqual(connection.config['profile_sync_error'], '')
        self.assertTrue(connection.is_default)

    def test_second_connect_updates_rather_than_duplicates(self):
        client = _fake_client()
        with patch.object(conn_service, 'Unipile', return_value=client):
            first = conn_service.sync_unipile_account_to_db(
                self.workspace, self.user, {'account_id': 'acct_1'},
            )
            second = conn_service.sync_unipile_account_to_db(
                self.workspace, self.user, {'account_id': 'acct_1'},
            )

        self.assertEqual(first.id, second.id)
        self.assertEqual(
            LinkedInConnection.objects.filter(workspace=self.workspace).count(), 1,
        )


class RefreshProfileTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Profile Refresh WS')

    def _connection(self, **kwargs):
        defaults = dict(
            workspace=self.workspace,
            unipile_account_id='acct_1',
            linkedin_username='LinkedIn Profile',
            label='LinkedIn Profile',
            status=LinkedInConnectionStatus.CONNECTED,
            config={},
        )
        defaults.update(kwargs)
        return LinkedInConnection.objects.create(**defaults)

    def test_heals_a_placeholder_account(self):
        connection = self._connection()
        self.assertTrue(conn_service.profile_needs_refresh(connection))

        client = _fake_client()
        conn_service.refresh_connection_profile(connection, client=client)
        connection.refresh_from_db()

        self.assertEqual(connection.linkedin_username, 'Mohan Raj')
        self.assertEqual(connection.config['headline'], 'Growth Engineer at Mathiverse')
        self.assertFalse(conn_service.profile_needs_refresh(connection))

    def test_failed_refresh_keeps_existing_profile(self):
        connection = self._connection(
            linkedin_username='Mohan Raj',
            label='mohan@mathiverse.com',
            config={
                'headline': 'Growth Engineer at Mathiverse',
                'profile_picture_url': 'https://media.licdn.com/dms/image/mohan.jpg',
            },
        )
        client = _fake_client(me_side_effect=RuntimeError('unipile down'), detail={})

        with patch.object(conn_service.time, 'sleep'):
            conn_service.refresh_connection_profile(
                connection, force=True, client=client, attempts=1,
            )
        connection.refresh_from_db()

        self.assertEqual(connection.linkedin_username, 'Mohan Raj')
        self.assertEqual(connection.config['headline'], 'Growth Engineer at Mathiverse')
        self.assertIn('unipile down', connection.config['profile_sync_error'])

    def test_fresh_profile_is_not_refetched(self):
        connection = self._connection(
            linkedin_username='Mohan Raj',
            config={
                'profile_picture_url': 'https://media.licdn.com/dms/image/mohan.jpg',
                'profile_synced_at': timezone.now().isoformat(),
                'profile_sync_error': '',
            },
        )
        client = _fake_client()

        conn_service.refresh_connection_profile(connection, client=client)

        client.get_own_profile.assert_not_called()
