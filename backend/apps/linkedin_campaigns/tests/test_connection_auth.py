"""LinkedIn connection authentication: the account is connected only when
LinkedIn says it is.

Every test here exists to pin down one rule: nothing short of Unipile reporting a
live account source may produce a CONNECTED LinkedInConnection. Not an HTTP 201,
not an account id, not a checkpoint being raised, not the verification screen
opening, not a duplicate request.
"""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from datetime import timedelta
from rest_framework.test import APIClient

from apps.linkedin_campaigns.models import (
    LinkedInAuthState,
    LinkedInConnection,
    LinkedInConnectionAttempt,
    LinkedInConnectionStatus,
)
from apps.linkedin_campaigns.services import connection as conn_service
from apps.linkedin_campaigns.services import connection_auth
from apps.linkedin_campaigns.services.unipile_client import (
    CheckpointRequired,
    UnipileError,
    _is_checkpoint_body,
)
from apps.workspaces.models import Workspace, WorkspaceMembership


ACCOUNT_ID = 'acct_li_1'

# What Unipile actually answers when an account is created: 201 Created, an
# account id, and no word at all about whether the login finished.
CREATED_201 = {'object': 'AccountCreated', 'account_id': ACCOUNT_ID}

OWN_PROFILE = {
    'object': 'AccountOwnerProfile',
    'provider_id': 'ACoAAB1234',
    'public_identifier': 'mohan-raj',
    'first_name': 'Mohan',
    'last_name': 'Raj',
    'email': 'mohan@example.com',
}


def account_detail(source_status: str) -> dict:
    return {
        'object': 'Account',
        'id': ACCOUNT_ID,
        'type': 'LINKEDIN',
        'sources': [{'id': 'src_1', 'status': source_status}],
        'connection_params': {'im': {'id': 'ACoAAB1234', 'username': 'mohan-raj'}},
    }


def checkpoint(kind: str, account_id: str = ACCOUNT_ID) -> CheckpointRequired:
    return CheckpointRequired({
        'object': 'Checkpoint',
        'account_id': account_id,
        'checkpoint': {'type': kind},
    })


class FakeUnipile:
    """A scripted Unipile. Each hook is a value to return, an exception to raise,
    or a list consumed one call at a time (so an account can change status
    between polls, exactly as a real mobile approval does)."""

    def __init__(self, create=None, solve=None, account=None, profile=None):
        self.create = create
        self.solve = solve
        self.account = account
        self.profile = profile if profile is not None else OWN_PROFILE
        self.calls = []

    @staticmethod
    def _resolve(script, name):
        value = script
        if isinstance(value, list):
            value = script.pop(0) if len(script) > 1 else script[0]
        if isinstance(value, BaseException):
            raise value
        if value is None:
            raise UnipileError(404, {'message': f'no {name} scripted'})
        return value

    def connect_linkedin_credentials(self, username, password):
        self.calls.append('create')
        return self._resolve(self.create, 'create')

    def connect_linkedin_cookie(self, li_at, user_agent=None):
        self.calls.append('cookie')
        return self._resolve(self.create, 'create')

    def solve_checkpoint(self, account_id, code):
        self.calls.append(('solve', account_id, code))
        return self._resolve(self.solve, 'solve')

    def get_account(self, account_id):
        self.calls.append(('get_account', account_id))
        return self._resolve(self.account, 'account')

    def get_own_profile(self, account_id):
        return self.profile

    def delete_account(self, account_id):
        return {}


class LinkedInAuthTestCase(TestCase):
    """Shared fixtures. `self.fake` is the provider every code path talks to."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email='li-auth@test.com', password='secretpassword123',
        )
        self.workspace = Workspace.objects.create(name='LinkedIn Auth WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role='admin', is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

        # Verification retries are real sleeps in production; not here.
        backoff = patch.object(conn_service, 'VERIFY_BACKOFF_SECONDS', 0)
        backoff.start()
        self.addCleanup(backoff.stop)

    def use(self, fake: FakeUnipile):
        """Point every Unipile construction in the stack at this fake."""
        self.fake = fake
        for module in (conn_service, connection_auth):
            patcher = patch.object(module, 'Unipile', return_value=fake)
            patcher.start()
            self.addCleanup(patcher.stop)
        return fake

    # -- assertions ------------------------------------------------------
    def assertNotConnected(self, attempt, expected_state=None):
        if expected_state is not None:
            self.assertEqual(attempt.auth_state, expected_state)
        self.assertNotEqual(attempt.auth_state, LinkedInAuthState.CONNECTED)
        self.assertFalse(
            LinkedInConnection.objects.filter(
                workspace=self.workspace, status=LinkedInConnectionStatus.CONNECTED,
            ).exists(),
            'a LinkedIn account was stored as connected before authentication finished',
        )

    def assertConnected(self, attempt):
        self.assertEqual(attempt.auth_state, LinkedInAuthState.CONNECTED)
        connection = LinkedInConnection.objects.get(
            workspace=self.workspace, unipile_account_id=ACCOUNT_ID,
        )
        self.assertEqual(connection.status, LinkedInConnectionStatus.CONNECTED)
        return connection

    def start(self, username='mohan@example.com', password='hunter2'):
        return connection_auth.start_credentials_auth(
            self.workspace, self.user, username, password,
        )

    def url(self, path):
        return f'/api/v1/{self.workspace.id}/linkedin-connections/{path}'


class NoTwoFactorTests(LinkedInAuthTestCase):
    """Scenarios 1-2: plain logins."""

    def test_valid_credentials_without_2fa_connect_immediately(self):
        self.use(FakeUnipile(create=CREATED_201, account=account_detail('OK')))

        attempt = self.start()

        connection = self.assertConnected(attempt)
        self.assertEqual(connection.linkedin_username, 'Mohan Raj')
        self.assertTrue(connection.is_default)

    def test_invalid_credentials_do_not_connect(self):
        self.use(FakeUnipile(
            create=UnipileError(401, {'message': 'Invalid credentials'}),
        ))

        attempt = self.start()

        self.assertNotConnected(attempt, LinkedInAuthState.AUTH_FAILED)
        self.assertIn('credentials', attempt.error_message.lower())
        self.assertTrue(attempt.can_retry)


class TwoFactorTests(LinkedInAuthTestCase):
    """Scenarios 3-6: the OTP challenge."""

    def test_credentials_accepted_but_2fa_required_is_not_connected(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))

        attempt = self.start()

        self.assertNotConnected(attempt, LinkedInAuthState.TWO_FA_REQUIRED)
        self.assertTrue(attempt.requires_code)
        self.assertEqual(attempt.checkpoint_type, '2FA')
        self.assertEqual(attempt.unipile_account_id, ACCOUNT_ID)
        self.assertIsNotNone(attempt.checkpoint_expires_at)

    def test_wrong_code_does_not_connect_and_keeps_the_challenge_open(self):
        self.use(FakeUnipile(
            create=checkpoint('2FA'),
            solve=UnipileError(400, {'message': 'Invalid checkpoint code'}),
        ))
        attempt = self.start()

        attempt = connection_auth.submit_verification_code(
            self.workspace, self.user, attempt, '000000',
        )

        self.assertNotConnected(attempt, LinkedInAuthState.TWO_FA_FAILED)
        self.assertEqual(attempt.verification_attempts, 1)
        # The window is still open, so the user gets another go.
        self.assertTrue(attempt.has_live_challenge)

    def test_expired_code_does_not_connect(self):
        self.use(FakeUnipile(
            create=checkpoint('2FA'),
            solve=CREATED_201,
            account=account_detail('OK'),
        ))
        attempt = self.start()

        # The five-minute LinkedIn window closes while the user is typing.
        LinkedInConnectionAttempt.objects.filter(pk=attempt.pk).update(
            checkpoint_expires_at=timezone.now() - timedelta(seconds=1),
        )
        attempt.refresh_from_db()

        attempt = connection_auth.submit_verification_code(
            self.workspace, self.user, attempt, '123456',
        )

        self.assertNotConnected(attempt, LinkedInAuthState.TWO_FA_EXPIRED)
        # The dead code was never even offered to LinkedIn.
        self.assertNotIn(('solve', ACCOUNT_ID, '123456'), self.fake.calls)

    def test_provider_reported_expiry_does_not_connect(self):
        self.use(FakeUnipile(
            create=checkpoint('OTP'),
            solve=UnipileError(400, {'message': 'Checkpoint has expired'}),
        ))
        attempt = self.start()

        attempt = connection_auth.submit_verification_code(
            self.workspace, self.user, attempt, '123456',
        )

        self.assertNotConnected(attempt, LinkedInAuthState.TWO_FA_EXPIRED)

    def test_correct_code_connects(self):
        self.use(FakeUnipile(
            create=checkpoint('2FA'),
            solve=CREATED_201,
            account=account_detail('OK'),
        ))
        attempt = self.start()
        self.assertNotConnected(attempt, LinkedInAuthState.TWO_FA_REQUIRED)

        attempt = connection_auth.submit_verification_code(
            self.workspace, self.user, attempt, '123456',
        )

        self.assertConnected(attempt)

    def test_correct_code_still_requires_a_live_account_before_connecting(self):
        """LinkedIn accepted the code, but the account is not usable — the very
        case a 201 would otherwise be mistaken for success."""
        self.use(FakeUnipile(
            create=checkpoint('2FA'),
            solve=CREATED_201,
            account=account_detail('CREDENTIALS'),
        ))
        attempt = self.start()

        attempt = connection_auth.submit_verification_code(
            self.workspace, self.user, attempt, '123456',
        )

        self.assertNotConnected(attempt, LinkedInAuthState.TWO_FA_FAILED)

    def test_chained_challenge_is_reported_not_connected(self):
        """Two-step accounts routinely answer an emailed code with a second
        challenge. That is progress, not success."""
        self.use(FakeUnipile(
            create=checkpoint('OTP'),
            solve=checkpoint('IN_APP_VALIDATION'),
        ))
        attempt = self.start()

        attempt = connection_auth.submit_verification_code(
            self.workspace, self.user, attempt, '123456',
        )

        self.assertNotConnected(attempt, LinkedInAuthState.MOBILE_APPROVAL_REQUIRED)
        self.assertFalse(attempt.requires_code)

    def test_too_many_wrong_codes_closes_the_challenge(self):
        self.use(FakeUnipile(
            create=checkpoint('2FA'),
            solve=UnipileError(400, {'message': 'Invalid checkpoint code'}),
        ))
        attempt = self.start()

        for _ in range(5):
            attempt = connection_auth.submit_verification_code(
                self.workspace, self.user, attempt, '000000',
            )

        self.assertNotConnected(attempt, LinkedInAuthState.TWO_FA_EXPIRED)


class MobileApprovalTests(LinkedInAuthTestCase):
    """Scenarios 7-9: the challenge answered on the user's phone."""

    def test_pending_mobile_approval_is_not_connected(self):
        self.use(FakeUnipile(
            create=checkpoint('IN_APP_VALIDATION'),
            account=account_detail('CONNECTING'),
        ))

        attempt = self.start()
        self.assertNotConnected(attempt, LinkedInAuthState.MOBILE_APPROVAL_REQUIRED)
        self.assertFalse(attempt.requires_code)

        # Polling while the phone is still untouched must not connect it either.
        attempt = connection_auth.refresh_attempt(self.workspace, self.user, attempt)
        self.assertNotConnected(attempt, LinkedInAuthState.MOBILE_APPROVAL_REQUIRED)

    def test_rejected_mobile_approval_is_not_connected(self):
        self.use(FakeUnipile(
            create=checkpoint('IN_APP_VALIDATION'),
            account=account_detail('ERROR'),
        ))
        attempt = self.start()

        attempt = connection_auth.refresh_attempt(self.workspace, self.user, attempt)

        self.assertNotConnected(attempt, LinkedInAuthState.CONNECTION_FAILED)
        self.assertTrue(attempt.error_message)

    def test_accepted_mobile_approval_connects(self):
        # The account flips to OK only on the second poll, once the user taps
        # Approve — which is the entire reason this is polled at all.
        self.use(FakeUnipile(
            create=checkpoint('IN_APP_VALIDATION'),
            account=[account_detail('CONNECTING'), account_detail('OK')],
        ))
        attempt = self.start()

        attempt = connection_auth.refresh_attempt(self.workspace, self.user, attempt)
        self.assertNotConnected(attempt, LinkedInAuthState.MOBILE_APPROVAL_REQUIRED)

        attempt = connection_auth.refresh_attempt(self.workspace, self.user, attempt)
        self.assertConnected(attempt)


class ProviderResponseTests(LinkedInAuthTestCase):
    """Scenario 10: a 201 that means "checkpoint", not "connected"."""

    def test_201_created_with_unpublished_account_is_not_connected(self):
        """The regression this whole change exists for: Unipile answers 201 with
        an account id and no `sources`, and the account is not live yet."""
        self.use(FakeUnipile(
            create=CREATED_201,
            account=UnipileError(404, {'message': 'Resource not found.'}),
        ))

        attempt = self.start()

        self.assertNotConnected(attempt)
        self.assertEqual(attempt.auth_state, LinkedInAuthState.VERIFYING)

    def test_201_body_carrying_a_checkpoint_is_detected(self):
        """A challenge delivered on a 2xx must be read off the body, since the
        status code says "created" either way."""
        self.assertTrue(_is_checkpoint_body(
            {'object': 'Checkpoint', 'account_id': 'x', 'checkpoint': {'type': '2FA'}},
        ))
        self.assertTrue(_is_checkpoint_body(
            {'object': 'AccountCreated', 'account_id': 'x', 'status': 'CHECKPOINT'},
        ))
        self.assertTrue(_is_checkpoint_body({'account_id': 'x', 'type': 'IN_APP_VALIDATION'}))
        self.assertFalse(_is_checkpoint_body({'object': 'AccountCreated', 'account_id': 'x'}))

    def test_flattened_checkpoint_body_keeps_its_type(self):
        cp = CheckpointRequired({'account_id': 'x', 'type': 'OTP', 'source': 'e***@x.com'})
        self.assertEqual(cp.type, 'OTP')
        self.assertEqual(cp.account_id, 'x')

    def test_checkpoint_account_that_later_goes_live_connects(self):
        not_published = UnipileError(404, {'message': 'Resource not found.'})
        self.use(FakeUnipile(
            create=CREATED_201,
            # The first connect verifies three times before giving up; the
            # account only appears once the user finishes at LinkedIn's end.
            account=[not_published, not_published, not_published, account_detail('OK')],
        ))
        attempt = self.start()
        self.assertNotConnected(attempt)

        attempt = connection_auth.refresh_attempt(self.workspace, self.user, attempt)

        self.assertConnected(attempt)


class ProviderFailureTests(LinkedInAuthTestCase):
    """Scenario 14: the provider is down, not the login wrong."""

    def test_timeout_does_not_connect_and_stays_recoverable(self):
        self.use(FakeUnipile(
            create=UnipileError(503, 'Failed to connect to Unipile DSN: timeout'),
        ))

        attempt = self.start()

        self.assertNotConnected(attempt, LinkedInAuthState.CONNECTION_FAILED)
        self.assertTrue(attempt.can_retry)
        self.assertNotIn('timeout', attempt.error_message.lower())

    def test_the_same_login_succeeds_once_the_provider_recovers(self):
        self.use(FakeUnipile(
            create=[UnipileError(502, 'Bad Gateway'), CREATED_201],
            account=account_detail('OK'),
        ))
        first = self.start()
        self.assertNotConnected(first, LinkedInAuthState.CONNECTION_FAILED)

        second = self.start()

        self.assertConnected(second)

    def test_provider_error_bodies_are_not_leaked_to_the_client(self):
        self.use(FakeUnipile(
            create=UnipileError(400, '<html><body>nginx internal 12345</body></html>'),
        ))

        attempt = self.start()

        self.assertNotConnected(attempt, LinkedInAuthState.AUTH_FAILED)
        self.assertNotIn('nginx', attempt.error_message)


class IdempotencyTests(LinkedInAuthTestCase):
    """Scenario 12: duplicate requests must not duplicate anything."""

    def test_duplicate_connect_requests_reuse_one_attempt(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))

        first = self.start()
        second = self.start()

        self.assertEqual(first.id, second.id)
        self.assertEqual(self.fake.calls.count('create'), 1)
        self.assertEqual(
            LinkedInConnectionAttempt.objects.filter(workspace=self.workspace).count(), 1,
        )

    def test_duplicate_verification_requests_create_one_connection(self):
        self.use(FakeUnipile(
            create=checkpoint('2FA'), solve=CREATED_201, account=account_detail('OK'),
        ))
        attempt = self.start()

        attempt = connection_auth.submit_verification_code(
            self.workspace, self.user, attempt, '123456',
        )
        attempt = connection_auth.submit_verification_code(
            self.workspace, self.user, attempt, '123456',
        )

        self.assertConnected(attempt)
        self.assertEqual(
            LinkedInConnection.objects.filter(workspace=self.workspace).count(), 1,
        )
        # The second call short-circuited instead of re-solving the challenge.
        self.assertEqual(
            len([c for c in self.fake.calls if isinstance(c, tuple) and c[0] == 'solve']), 1,
        )

    def test_a_different_login_starts_its_own_attempt(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))

        first = self.start(username='mohan@example.com')
        second = self.start(username='someone-else@example.com')

        self.assertNotEqual(first.id, second.id)


class ChallengeOwnershipTests(LinkedInAuthTestCase):
    """Scenario 13: one user's challenge is useless to anybody else."""

    def setUp(self):
        super().setUp()
        self.other_user = get_user_model().objects.create_user(
            email='li-auth-other@test.com', password='secretpassword123',
        )
        self.other_workspace = Workspace.objects.create(name='Other WS')
        WorkspaceMembership.objects.create(
            workspace=self.other_workspace, user=self.other_user,
            role='admin', is_active=True,
        )

    def test_another_workspace_cannot_resolve_the_attempt(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))
        attempt = self.start()

        with self.assertRaises(connection_auth.AttemptNotFound):
            connection_auth.resolve_attempt(
                self.other_workspace, self.other_user, attempt_id=str(attempt.id),
            )

    def test_another_user_in_the_same_workspace_cannot_resolve_the_attempt(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))
        attempt = self.start()
        intruder = get_user_model().objects.create_user(
            email='li-auth-intruder@test.com', password='secretpassword123',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=intruder, role='admin', is_active=True,
        )

        with self.assertRaises(connection_auth.AttemptNotFound):
            connection_auth.resolve_attempt(
                self.workspace, intruder, attempt_id=str(attempt.id),
            )

    def test_quoting_someone_elses_unipile_account_id_resolves_nothing(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))
        self.start()

        with self.assertRaises(connection_auth.AttemptNotFound):
            connection_auth.resolve_attempt(
                self.other_workspace, self.other_user, account_id=ACCOUNT_ID,
            )

    def test_submitting_a_code_for_another_workspace_is_rejected_over_http(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))
        attempt = self.start()

        other_client = APIClient()
        other_client.force_authenticate(user=self.other_user)
        response = other_client.post(
            f'/api/v1/{self.other_workspace.id}/linkedin-connections/checkpoint/',
            {'attempt_id': str(attempt.id), 'code': '123456'},
            format='json',
        )

        self.assertEqual(response.status_code, 404)
        attempt.refresh_from_db()
        self.assertNotConnected(attempt, LinkedInAuthState.TWO_FA_REQUIRED)


class ExistingAccountTests(LinkedInAuthTestCase):
    """Scenario 15: accounts connected before any of this keep working."""

    def test_existing_connection_is_untouched_by_a_new_attempt(self):
        existing = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acct_legacy',
            linkedin_username='Legacy User',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
            message_daily_limit=17,
        )
        self.use(FakeUnipile(create=checkpoint('2FA')))

        self.start()

        existing.refresh_from_db()
        self.assertEqual(existing.status, LinkedInConnectionStatus.CONNECTED)
        self.assertEqual(existing.message_daily_limit, 17)

    def test_reconnecting_a_known_account_updates_rather_than_duplicates(self):
        LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id=ACCOUNT_ID,
            linkedin_username='Old Name',
            status=LinkedInConnectionStatus.CONNECTED,
            message_daily_limit=17,
        )
        self.use(FakeUnipile(create=CREATED_201, account=account_detail('OK')))

        attempt = self.start()

        connection = self.assertConnected(attempt)
        self.assertEqual(
            LinkedInConnection.objects.filter(workspace=self.workspace).count(), 1,
        )
        self.assertEqual(connection.message_daily_limit, 17)

    def test_a_known_account_that_goes_bad_is_marked_error_not_connected(self):
        LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id=ACCOUNT_ID,
            status=LinkedInConnectionStatus.CONNECTED,
        )
        self.use(FakeUnipile(create=CREATED_201, account=account_detail('CREDENTIALS')))

        attempt = self.start()

        self.assertEqual(attempt.auth_state, LinkedInAuthState.AUTH_FAILED)
        connection = LinkedInConnection.objects.get(unipile_account_id=ACCOUNT_ID)
        self.assertEqual(connection.status, LinkedInConnectionStatus.ERROR)


class AuthStateApiTests(LinkedInAuthTestCase):
    """Scenario 11 plus the HTTP contract the UI depends on."""

    def test_credentials_endpoint_answers_202_for_a_challenge(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))

        response = self.client.post(
            self.url('credentials/'),
            {'username': 'mohan@example.com', 'password': 'hunter2'},
            format='json',
        )

        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data['state'], LinkedInAuthState.TWO_FA_REQUIRED)
        self.assertTrue(response.data['requires_code'])
        self.assertIsNone(response.data['connection'])

    def test_credentials_endpoint_answers_200_and_the_connection_when_live(self):
        self.use(FakeUnipile(create=CREATED_201, account=account_detail('OK')))

        response = self.client.post(
            self.url('credentials/'),
            {'username': 'mohan@example.com', 'password': 'hunter2'},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['state'], LinkedInAuthState.CONNECTED)
        self.assertEqual(response.data['connection']['status'], 'connected')

    def test_credentials_endpoint_answers_400_for_a_bad_password(self):
        self.use(FakeUnipile(create=UnipileError(401, {'message': 'Invalid credentials'})))

        response = self.client.post(
            self.url('credentials/'),
            {'username': 'mohan@example.com', 'password': 'wrong'},
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['state'], LinkedInAuthState.AUTH_FAILED)

    def test_refresh_during_verification_restores_the_state_from_the_backend(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))
        self.client.post(
            self.url('credentials/'),
            {'username': 'mohan@example.com', 'password': 'hunter2'},
            format='json',
        )

        # A brand-new client, exactly like the page after a reload.
        fresh = APIClient()
        fresh.force_authenticate(user=self.user)
        response = fresh.get(self.url('attempt-status/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['state'], LinkedInAuthState.TWO_FA_REQUIRED)
        self.assertTrue(response.data['requires_code'])
        self.assertGreater(response.data['expires_in'], 0)
        self.assertIsNone(response.data['connection'])

    def test_attempt_status_reports_not_connected_when_nothing_is_in_flight(self):
        response = self.client.get(self.url('attempt-status/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['state'], LinkedInAuthState.NOT_CONNECTED)
        self.assertIsNone(response.data['connection'])

    def test_expired_challenge_is_reported_as_expired_after_a_refresh(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))
        attempt = self.start()
        LinkedInConnectionAttempt.objects.filter(pk=attempt.pk).update(
            expires_at=timezone.now() - timedelta(seconds=1),
            checkpoint_expires_at=timezone.now() - timedelta(seconds=1),
        )

        response = self.client.get(self.url('attempt-status/'))

        self.assertEqual(response.data['state'], LinkedInAuthState.TWO_FA_EXPIRED)
        self.assertFalse(response.data['requires_code'])
        self.assertTrue(response.data['can_retry'])

    def test_checkpoint_status_polls_the_provider_and_connects_on_approval(self):
        self.use(FakeUnipile(
            create=checkpoint('IN_APP_VALIDATION'),
            account=[account_detail('CONNECTING'), account_detail('OK')],
        ))
        attempt = self.start()

        pending = self.client.get(
            self.url('checkpoint-status/'), {'attempt_id': str(attempt.id)},
        )
        self.assertEqual(pending.data['state'], LinkedInAuthState.MOBILE_APPROVAL_REQUIRED)
        self.assertEqual(pending.data['status'], 'pending')

        approved = self.client.get(
            self.url('checkpoint-status/'), {'attempt_id': str(attempt.id)},
        )
        self.assertEqual(approved.data['state'], LinkedInAuthState.CONNECTED)
        self.assertEqual(approved.data['connection']['status'], 'connected')

    def test_state_payload_never_carries_provider_secrets(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))
        attempt = self.start()

        payload = connection_auth.serialize_attempt(attempt)

        for forbidden in ('password', 'code', 'access_token', 'cookie', 'li_at', 'api_key'):
            self.assertNotIn(forbidden, payload)

    def test_the_login_is_only_ever_stored_masked(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))

        attempt = self.start(username='mohan@example.com', password='hunter2')

        self.assertNotIn('mohan@example.com', attempt.masked_identifier)
        self.assertNotIn('hunter2', str(attempt.__dict__))
        self.assertTrue(attempt.masked_identifier.startswith('mo'))

    def test_cancelling_clears_the_in_flight_attempt(self):
        self.use(FakeUnipile(create=checkpoint('2FA')))
        self.start()

        response = self.client.post(self.url('cancel-auth/'), {}, format='json')

        self.assertEqual(response.data['state'], LinkedInAuthState.NOT_CONNECTED)
        self.assertIsNone(
            connection_auth.get_active_attempt(self.workspace, self.user),
        )


class MaskIdentifierTests(TestCase):
    def test_masks_an_email_but_keeps_it_recognisable(self):
        self.assertEqual(
            connection_auth.mask_identifier('mohan@example.com'), 'mo•••@ex•••.com',
        )

    def test_masks_a_plain_username(self):
        self.assertEqual(connection_auth.mask_identifier('mohanraj'), 'moh•••')

    def test_empty_stays_empty(self):
        self.assertEqual(connection_auth.mask_identifier(''), '')

    def test_fingerprint_is_stable_scoped_and_one_way(self):
        first = connection_auth.login_fingerprint('ws-1', 'Mohan@Example.com')
        same = connection_auth.login_fingerprint('ws-1', 'mohan@example.com')
        other_workspace = connection_auth.login_fingerprint('ws-2', 'mohan@example.com')

        self.assertEqual(first, same)
        self.assertNotEqual(first, other_workspace)
        self.assertNotIn('mohan', first)
