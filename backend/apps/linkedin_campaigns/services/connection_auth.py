
from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.linkedin_campaigns.models import (
    LinkedInAuthFlow,
    LinkedInAuthState,
    LinkedInConnection,
    LinkedInConnectionAttempt,
    LinkedInConnectionAttemptStatus,
    LinkedInConnectionStatus,
    MAX_VERIFICATION_ATTEMPTS,
)
from apps.linkedin_campaigns.services.connection import (
    AccountNotConnected,
    CHECKPOINT_EXPIRY_SECONDS,
    checkpoint_prompt,
    client_safe_error,
    expire_stale_connection_attempts,
    sync_unipile_account_to_db,
    verify_account_connected,
)
from apps.linkedin_campaigns.services.unipile_client import (
    CheckpointRequired,
    Unipile,
    UnipileError,
)

logger = logging.getLogger(__name__)

ATTEMPT_WINDOW_SECONDS = CHECKPOINT_EXPIRY_SECONDS

TRY_ANOTHER_WAY = "TRY_ANOTHER_WAY"

_CODE_SUBMITTABLE = frozenset({
    LinkedInAuthState.TWO_FA_REQUIRED,
    LinkedInAuthState.TWO_FA_FAILED,
    LinkedInAuthState.MOBILE_APPROVAL_REQUIRED,
    LinkedInAuthState.VERIFYING,
})

_COARSE_STATUS = {
    LinkedInAuthState.CONNECTED: LinkedInConnectionAttemptStatus.SUCCEEDED,
    LinkedInAuthState.TWO_FA_EXPIRED: LinkedInConnectionAttemptStatus.EXPIRED,
    LinkedInAuthState.AUTH_FAILED: LinkedInConnectionAttemptStatus.FAILED,
    LinkedInAuthState.TWO_FA_FAILED: LinkedInConnectionAttemptStatus.PENDING,
    LinkedInAuthState.CONNECTION_FAILED: LinkedInConnectionAttemptStatus.FAILED,
}


class AttemptNotFound(Exception):
    pass


class ChallengeUnavailable(Exception):

    def __init__(self, message: str, attempt: LinkedInConnectionAttempt | None = None):
        super().__init__(message)
        self.attempt = attempt



def login_fingerprint(workspace_id, identifier: str) -> str:
    raw = f"{workspace_id}:{(identifier or '').strip().lower()}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def mask_identifier(identifier: str) -> str:
    value = (identifier or "").strip()
    if not value:
        return ""

    def _keep(part: str, keep: int = 2) -> str:
        if len(part) <= keep:
            return part[:1] + "•••"
        return part[:keep] + "•••"

    if "@" not in value:
        return _keep(value, 3)
    local, _, domain = value.partition("@")
    name, dot, tld = domain.rpartition(".")
    if not dot:
        return f"{_keep(local)}@{_keep(domain)}"
    return f"{_keep(local)}@{_keep(name)}.{tld}"



def _user_scope(queryset, user):
    return queryset.filter(requested_by__in=[user, None])


def get_latest_attempt(workspace, user) -> LinkedInConnectionAttempt | None:
    expire_stale_connection_attempts(workspace)
    return (
        _user_scope(
            LinkedInConnectionAttempt.objects.filter(workspace=workspace), user,
        )
        .select_related('resulting_connection')
        .order_by('-created_at')
        .first()
    )


def get_active_attempt(workspace, user) -> LinkedInConnectionAttempt | None:
    attempt = get_latest_attempt(workspace, user)
    if attempt and (attempt.is_active or attempt.has_live_challenge):
        return attempt
    return None


def resolve_attempt(
    workspace,
    user,
    attempt_id: str | None = None,
    account_id: str | None = None,
) -> LinkedInConnectionAttempt:
    expire_stale_connection_attempts(workspace)
    base = _user_scope(
        LinkedInConnectionAttempt.objects.filter(workspace=workspace), user,
    ).select_related('resulting_connection', 'workspace', 'requested_by')

    attempt = None
    if attempt_id:
        try:
            uuid.UUID(str(attempt_id))
        except (TypeError, ValueError):
            raise AttemptNotFound()
        attempt = base.filter(id=attempt_id).first()
    elif account_id:
        attempt = (
            base.filter(unipile_account_id=account_id).order_by('-created_at').first()
        )

    if attempt is None:
        raise AttemptNotFound()
    return attempt



def _transition(
    attempt: LinkedInConnectionAttempt,
    state: str,
    error: str = '',
    connection: LinkedInConnection | None = None,
    extra_fields: dict | None = None,
) -> LinkedInConnectionAttempt:
    previous = attempt.auth_state
    now = timezone.now()

    attempt.auth_state = state
    attempt.status = _COARSE_STATUS.get(state, LinkedInConnectionAttemptStatus.PENDING)
    attempt.error_message = (error or '')[:2000]
    attempt.state_changed_at = now

    fields = {
        'auth_state', 'status', 'error_message', 'state_changed_at',
        'unipile_account_id', 'checkpoint_type', 'requires_code',
        'checkpoint_expires_at', 'verification_attempts', 'expires_at',
    }
    for key, value in (extra_fields or {}).items():
        setattr(attempt, key, value)
        fields.add(key)

    if connection is not None:
        attempt.resulting_connection = connection
        fields.add('resulting_connection')
    if state in (
        LinkedInAuthState.CONNECTED,
        LinkedInAuthState.AUTH_FAILED,
        LinkedInAuthState.TWO_FA_EXPIRED,
        LinkedInAuthState.CONNECTION_FAILED,
    ):
        attempt.resolved_at = now
        fields.add('resolved_at')

    attempt.save(update_fields=sorted(fields))
    logger.info(
        'LinkedIn auth attempt %s: %s -> %s (workspace=%s, flow=%s, checkpoint=%s)',
        attempt.id, previous, state, attempt.workspace_id, attempt.flow,
        attempt.checkpoint_type or '-',
    )
    return attempt


def _record_challenge(
    attempt: LinkedInConnectionAttempt, cp: CheckpointRequired,
) -> LinkedInConnectionAttempt:
    checkpoint_type = cp.type
    requires_code, _message = checkpoint_prompt(checkpoint_type)
    deadline = timezone.now() + timedelta(seconds=CHECKPOINT_EXPIRY_SECONDS)

    return _transition(
        attempt,
        LinkedInAuthState.TWO_FA_REQUIRED if requires_code else LinkedInAuthState.MOBILE_APPROVAL_REQUIRED,
        extra_fields={
            'unipile_account_id': cp.account_id or attempt.unipile_account_id,
            'checkpoint_type': checkpoint_type[:64],
            'requires_code': requires_code,
            'checkpoint_expires_at': deadline,
            'expires_at': deadline,
            'verification_attempts': 0,
        },
    )


def _record_provider_error(
    attempt: LinkedInConnectionAttempt, exc: UnipileError, answering_code: bool,
) -> LinkedInConnectionAttempt:
    reason = client_safe_error(exc)
    logger.warning(
        'LinkedIn auth attempt %s: provider error %s (answering_code=%s)',
        attempt.id, exc.status, answering_code,
    )

    if exc.is_transient:
        return _transition(
            attempt,
            LinkedInAuthState.CONNECTION_FAILED,
            error='LinkedIn could not be reached. Please try again in a moment.',
        )

    if not answering_code:
        return _transition(attempt, LinkedInAuthState.AUTH_FAILED, error=reason)

    lowered = reason.lower()
    if 'expire' in lowered or exc.status == 404:
        return _transition(
            attempt,
            LinkedInAuthState.TWO_FA_EXPIRED,
            error='That verification request expired. Start again to get a new code.',
            extra_fields={'checkpoint_expires_at': None, 'requires_code': False},
        )

    attempts_used = attempt.verification_attempts + 1
    if attempts_used >= MAX_VERIFICATION_ATTEMPTS:
        return _transition(
            attempt,
            LinkedInAuthState.TWO_FA_EXPIRED,
            error='Too many incorrect codes. Start the connection again.',
            extra_fields={
                'verification_attempts': attempts_used,
                'checkpoint_expires_at': None,
                'requires_code': False,
            },
        )

    return _transition(
        attempt,
        LinkedInAuthState.TWO_FA_FAILED,
        error=reason or 'That code was not accepted by LinkedIn. Check it and try again.',
        extra_fields={'verification_attempts': attempts_used},
    )


def _finalize(
    attempt: LinkedInConnectionAttempt, account: dict, answering_code: bool,
) -> LinkedInConnectionAttempt:
    payload = account if isinstance(account, dict) else {}
    account_id = (
        payload.get('account_id') or payload.get('id') or attempt.unipile_account_id
    )
    if not account_id:
        return _transition(
            attempt,
            LinkedInAuthState.CONNECTION_FAILED,
            error='LinkedIn did not return an account for this login. Please try again.',
        )

    attempt.unipile_account_id = account_id

    try:
        connection = sync_unipile_account_to_db(
            attempt.workspace, attempt.requested_by, {**payload, 'account_id': account_id},
        )
    except AccountNotConnected as exc:
        if exc.state == 'checkpoint' and exc.verification.checkpoint is not None:
            return _record_challenge(attempt, exc.verification.checkpoint)
        if exc.state == 'pending':
            waiting_out_of_band = bool(attempt.checkpoint_type) and not attempt.requires_code
            return _transition(
                attempt,
                LinkedInAuthState.MOBILE_APPROVAL_REQUIRED if waiting_out_of_band
                else LinkedInAuthState.VERIFYING,
                extra_fields={'unipile_account_id': account_id},
            )
        return _transition(
            attempt,
            LinkedInAuthState.TWO_FA_FAILED if answering_code else LinkedInAuthState.AUTH_FAILED,
            error=exc.verification.reason,
            extra_fields={'unipile_account_id': account_id},
        )
    except UnipileError as exc:
        return _record_provider_error(attempt, exc, answering_code)

    return _transition(
        attempt,
        LinkedInAuthState.CONNECTED,
        connection=connection,
        extra_fields={'unipile_account_id': account_id},
    )


def _call_provider(
    attempt: LinkedInConnectionAttempt, call, answering_code: bool,
) -> LinkedInConnectionAttempt:
    try:
        account = call()
    except CheckpointRequired as cp:
        return _record_challenge(attempt, cp)
    except UnipileError as exc:
        return _record_provider_error(attempt, exc, answering_code)
    except Exception as exc:  # noqa: BLE001 - provider client can raise anything
        logger.exception('LinkedIn auth attempt %s failed unexpectedly', attempt.id)
        return _transition(
            attempt,
            LinkedInAuthState.CONNECTION_FAILED,
            error='Something went wrong talking to LinkedIn. Please try again.',
        )
    return _finalize(attempt, account, answering_code)



def _new_attempt(workspace, user, flow, fingerprint='', masked='') -> LinkedInConnectionAttempt:
    now = timezone.now()
    return LinkedInConnectionAttempt.objects.create(
        workspace=workspace,
        requested_by=user if getattr(user, 'is_authenticated', False) else None,
        correlation_name=f'ws_{workspace.id}_{uuid.uuid4().hex[:12]}',
        flow=flow,
        status=LinkedInConnectionAttemptStatus.PENDING,
        auth_state=LinkedInAuthState.AUTHENTICATING,
        account_fingerprint=fingerprint,
        masked_identifier=masked,
        state_changed_at=now,
        expires_at=now + timedelta(seconds=ATTEMPT_WINDOW_SECONDS),
    )


def start_credentials_auth(
    workspace, user, username: str, password: str, client: Unipile | None = None,
) -> LinkedInConnectionAttempt:
    fingerprint = login_fingerprint(workspace.id, username)
    expire_stale_connection_attempts(workspace)

    with transaction.atomic():
        in_flight = (
            _user_scope(
                LinkedInConnectionAttempt.objects.select_for_update().filter(
                    workspace=workspace,
                    account_fingerprint=fingerprint,
                    status=LinkedInConnectionAttemptStatus.PENDING,
                ),
                user,
            )
            .order_by('-created_at')
            .first()
        )
        if in_flight is not None and (in_flight.is_active or in_flight.has_live_challenge):
            logger.info(
                'LinkedIn auth attempt %s reused for a duplicate connect request '
                '(workspace=%s, state=%s)',
                in_flight.id, workspace.id, in_flight.auth_state,
            )
            return in_flight

        attempt = _new_attempt(
            workspace,
            user,
            LinkedInAuthFlow.CREDENTIALS,
            fingerprint=fingerprint,
            masked=mask_identifier(username),
        )

    logger.info(
        'LinkedIn auth attempt %s started (workspace=%s, flow=credentials)',
        attempt.id, workspace.id,
    )
    try:
        provider = client or Unipile()
    except Exception as exc:
        logger.error('Unipile client unavailable: %s', exc)
        return _transition(
            attempt,
            LinkedInAuthState.CONNECTION_FAILED,
            error='LinkedIn connection is not configured. Contact your administrator.',
        )

    return _call_provider(
        attempt,
        lambda: provider.connect_linkedin_credentials(username, password),
        answering_code=False,
    )


def start_cookie_auth(
    workspace, user, li_at: str, user_agent: str | None = None,
    client: Unipile | None = None,
) -> LinkedInConnectionAttempt:
    expire_stale_connection_attempts(workspace)
    attempt = _new_attempt(workspace, user, LinkedInAuthFlow.COOKIE)
    logger.info(
        'LinkedIn auth attempt %s started (workspace=%s, flow=cookie)',
        attempt.id, workspace.id,
    )
    try:
        provider = client or Unipile()
    except Exception as exc:
        logger.error('Unipile client unavailable: %s', exc)
        return _transition(
            attempt,
            LinkedInAuthState.CONNECTION_FAILED,
            error='LinkedIn connection is not configured. Contact your administrator.',
        )

    return _call_provider(
        attempt,
        lambda: provider.connect_linkedin_cookie(li_at, user_agent),
        answering_code=False,
    )


def submit_verification_code(
    workspace, user, attempt: LinkedInConnectionAttempt, code: str,
    client: Unipile | None = None,
) -> LinkedInConnectionAttempt:
    if attempt.auth_state == LinkedInAuthState.CONNECTED:
        return attempt

    if attempt.auth_state not in _CODE_SUBMITTABLE:
        raise ChallengeUnavailable(
            'There is no verification in progress. Start connecting again.', attempt,
        )
    if not attempt.has_live_challenge:
        _transition(
            attempt,
            LinkedInAuthState.TWO_FA_EXPIRED,
            error='The verification window closed. Start again to get a new code.',
            extra_fields={'checkpoint_expires_at': None, 'requires_code': False},
        )
        return attempt
    if not attempt.unipile_account_id:
        raise ChallengeUnavailable(
            'This verification is no longer valid. Start connecting again.', attempt,
        )

    account_id = attempt.unipile_account_id
    attempt = _transition(
        attempt,
        LinkedInAuthState.VERIFYING,
        extra_fields={'verification_attempts': attempt.verification_attempts},
    )

    try:
        provider = client or Unipile()
    except Exception as exc:
        logger.error('Unipile client unavailable: %s', exc)
        return _transition(
            attempt,
            LinkedInAuthState.CONNECTION_FAILED,
            error='LinkedIn connection is not configured. Contact your administrator.',
        )

    return _call_provider(
        attempt,
        lambda: provider.solve_checkpoint(account_id, code),
        answering_code=True,
    )


def request_alternate_method(
    workspace, user, attempt: LinkedInConnectionAttempt, client: Unipile | None = None,
) -> LinkedInConnectionAttempt:
    return submit_verification_code(workspace, user, attempt, TRY_ANOTHER_WAY, client=client)


def refresh_attempt(
    workspace, user, attempt: LinkedInConnectionAttempt, client: Unipile | None = None,
) -> LinkedInConnectionAttempt:
    if attempt.auth_state == LinkedInAuthState.CONNECTED:
        return attempt
    if not attempt.unipile_account_id:
        return attempt
    if attempt.auth_state not in (
        LinkedInAuthState.MOBILE_APPROVAL_REQUIRED,
        LinkedInAuthState.VERIFYING,
        LinkedInAuthState.AUTHENTICATING,
        LinkedInAuthState.TWO_FA_REQUIRED,
    ):
        return attempt

    try:
        provider = client or Unipile()
    except Exception as exc:
        logger.error('Unipile client unavailable: %s', exc)
        return attempt

    verification = verify_account_connected(
        attempt.unipile_account_id, client=provider, attempts=1,
    )

    if verification.state == 'checkpoint' and verification.checkpoint is not None:
        if str(verification.checkpoint.type) != attempt.checkpoint_type:
            return _record_challenge(attempt, verification.checkpoint)
        return attempt
    if verification.is_connected:
        try:
            connection = sync_unipile_account_to_db(
                attempt.workspace,
                attempt.requested_by,
                verification.detail or {'account_id': attempt.unipile_account_id},
                verification=verification,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                'LinkedIn auth attempt %s could not be stored: %s', attempt.id, exc,
            )
            return attempt
        return _transition(attempt, LinkedInAuthState.CONNECTED, connection=connection)
    if verification.state == 'failed':
        return _transition(
            attempt,
            LinkedInAuthState.TWO_FA_FAILED if attempt.requires_code
            else LinkedInAuthState.CONNECTION_FAILED,
            error=verification.reason,
        )
    return attempt


def abandon_attempt(attempt: LinkedInConnectionAttempt) -> LinkedInConnectionAttempt:
    if attempt.auth_state == LinkedInAuthState.CONNECTED:
        return attempt
    return _transition(
        attempt, LinkedInAuthState.NOT_CONNECTED, error='',
        extra_fields={
            'status': LinkedInConnectionAttemptStatus.EXPIRED,
            'checkpoint_expires_at': None,
            'requires_code': False,
            'resolved_at': timezone.now(),
        },
    )



_STATE_MESSAGES = {
    LinkedInAuthState.NOT_CONNECTED: 'Not connected.',
    LinkedInAuthState.AUTHENTICATING: 'Signing in to LinkedIn…',
    LinkedInAuthState.VERIFYING: 'Checking with LinkedIn…',
    LinkedInAuthState.CONNECTED: 'LinkedIn account connected.',
}


def serialize_attempt(attempt: LinkedInConnectionAttempt | None, connection_data=None) -> dict:
    if attempt is None:
        return {
            'attempt_id': None,
            'state': LinkedInAuthState.NOT_CONNECTED,
            'checkpoint_required': False,
            'requires_code': False,
            'checkpoint_type': '',
            'message': _STATE_MESSAGES[LinkedInAuthState.NOT_CONNECTED],
            'error': '',
            'can_retry': True,
            'expires_at': None,
            'expires_in': 0,
            'account': '',
            'connection': None,
        }

    state = attempt.auth_state
    is_challenge = state in (
        LinkedInAuthState.TWO_FA_REQUIRED, LinkedInAuthState.MOBILE_APPROVAL_REQUIRED,
    )
    if attempt.checkpoint_type:
        _requires_code, message = checkpoint_prompt(attempt.checkpoint_type)
    else:
        message = _STATE_MESSAGES.get(state, '')

    remaining = 0
    if attempt.checkpoint_expires_at:
        remaining = max(
            0, int((attempt.checkpoint_expires_at - timezone.now()).total_seconds()),
        )

    return {
        'attempt_id': str(attempt.id),
        'state': state,
        'checkpoint_required': is_challenge,
        'account_id': attempt.unipile_account_id,
        'checkpoint_type': attempt.checkpoint_type,
        'type': attempt.checkpoint_type,
        'requires_code': bool(attempt.requires_code) and is_challenge,
        'message': message,
        'error': attempt.error_message,
        'can_retry': attempt.can_retry,
        'attempts_remaining': max(
            0, MAX_VERIFICATION_ATTEMPTS - attempt.verification_attempts,
        ),
        'expires_at': attempt.checkpoint_expires_at or attempt.expires_at,
        'expires_in': remaining,
        'account': attempt.masked_identifier,
        'connection': connection_data,
    }


def current_connection_for(attempt: LinkedInConnectionAttempt | None):
    if attempt is None or not attempt.resulting_connection_id:
        return None
    return (
        LinkedInConnection.objects.filter(
            id=attempt.resulting_connection_id,
            status=LinkedInConnectionStatus.CONNECTED,
        ).first()
    )
