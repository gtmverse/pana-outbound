from __future__ import annotations

import logging
import time
import uuid
from datetime import datetime, timedelta, timezone

from django.utils import timezone as dj_timezone

from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInConnectionAttempt,
    LinkedInConnectionAttemptStatus,
    LinkedInAuthFlow,
    LinkedInAuthState,
    get_workspace_daily_limits,
)
from apps.linkedin_campaigns.services.unipile_client import (
    Unipile,
    UnipileError,
    CheckpointRequired,
    DEAD_SOURCE_STATUSES,
    LIVE_SOURCE_STATUSES,
)

CONNECTION_ATTEMPT_EXPIRY_MINUTES = 5

logger = logging.getLogger(__name__)

PROFILE_FETCH_ATTEMPTS = 3
PROFILE_FETCH_BACKOFF_SECONDS = 2

PROFILE_REFRESH_INTERVAL = timedelta(hours=12)

PROFILE_RETRY_INTERVAL = timedelta(minutes=15)

_PLACEHOLDER_NAMES = {'linkedin profile', 'linkedin account', 'linkedin user'}


_EXPIRY_TARGET_STATES = (
    (
        (
            LinkedInAuthState.TWO_FA_REQUIRED,
            LinkedInAuthState.TWO_FA_FAILED,
            LinkedInAuthState.VERIFYING,
        ),
        LinkedInAuthState.TWO_FA_EXPIRED,
        LinkedInConnectionAttemptStatus.EXPIRED,
        'The verification window closed before the code was accepted.',
    ),
    (
        (LinkedInAuthState.MOBILE_APPROVAL_REQUIRED,),
        LinkedInAuthState.CONNECTION_FAILED,
        LinkedInConnectionAttemptStatus.EXPIRED,
        'The LinkedIn approval request timed out before it was approved.',
    ),
    (
        (LinkedInAuthState.AUTHENTICATING, LinkedInAuthState.NOT_CONNECTED),
        LinkedInAuthState.CONNECTION_FAILED,
        LinkedInConnectionAttemptStatus.EXPIRED,
        'LinkedIn did not finish authenticating in time.',
    ),
)


def expire_stale_connection_attempts(workspace) -> int:
    now = dj_timezone.now()
    base = LinkedInConnectionAttempt.objects.filter(
        workspace=workspace,
        status=LinkedInConnectionAttemptStatus.PENDING,
        expires_at__lt=now,
    )
    updated = 0
    for from_states, target_state, target_status, reason in _EXPIRY_TARGET_STATES:
        updated += base.filter(auth_state__in=from_states).update(
            status=target_status,
            auth_state=target_state,
            error_message=reason,
            state_changed_at=now,
            resolved_at=now,
        )
    updated += base.exclude(
        auth_state__in=[s for states, _, _, _ in _EXPIRY_TARGET_STATES for s in states],
    ).update(
        status=LinkedInConnectionAttemptStatus.EXPIRED,
        state_changed_at=now,
        resolved_at=now,
    )
    return updated


def start_linkedin_connection_auth(
    workspace,
    user,
    success_redirect_url: str | None = None,
    failure_redirect_url: str | None = None,
    notify_url: str | None = None,
) -> tuple[str, LinkedInConnectionAttempt]:
    expire_stale_connection_attempts(workspace)

    client = Unipile()
    now = datetime.now(timezone.utc)
    link_expires_str = (now + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    correlation_name = f"ws_{workspace.id}_{uuid.uuid4().hex[:12]}"

    url = client.hosted_auth_link(
        expires_on=link_expires_str,
        success_redirect_url=success_redirect_url,
        failure_redirect_url=failure_redirect_url,
        notify_url=notify_url,
        name=correlation_name,
    )

    attempt = LinkedInConnectionAttempt.objects.create(
        workspace=workspace,
        requested_by=user if getattr(user, 'is_authenticated', True) else None,
        correlation_name=correlation_name,
        status=LinkedInConnectionAttemptStatus.PENDING,
        flow=LinkedInAuthFlow.HOSTED,
        auth_state=LinkedInAuthState.MOBILE_APPROVAL_REQUIRED,
        state_changed_at=dj_timezone.now(),
        expires_at=dj_timezone.now() + timedelta(minutes=CONNECTION_ATTEMPT_EXPIRY_MINUTES),
    )
    logger.info(
        'LinkedIn hosted-auth attempt %s started (workspace=%s)',
        attempt.id, workspace.id,
    )
    return url, attempt


def resend_linkedin_connection_auth(
    workspace,
    user,
    success_redirect_url: str | None = None,
    failure_redirect_url: str | None = None,
    notify_url: str | None = None,
) -> tuple[str, LinkedInConnectionAttempt]:
    LinkedInConnectionAttempt.objects.filter(
        workspace=workspace,
        status=LinkedInConnectionAttemptStatus.PENDING,
    ).update(status=LinkedInConnectionAttemptStatus.EXPIRED)

    return start_linkedin_connection_auth(
        workspace, user,
        success_redirect_url=success_redirect_url,
        failure_redirect_url=failure_redirect_url,
        notify_url=notify_url,
    )


def get_latest_connection_attempt(workspace):
    expire_stale_connection_attempts(workspace)
    return (
        LinkedInConnectionAttempt.objects.filter(workspace=workspace)
        .order_by('-created_at')
        .first()
    )


def resolve_connection_attempt_from_callback(payload: dict) -> LinkedInConnectionAttempt | None:
    correlation_name = (
        payload.get('name') or payload.get('correlation_name') or ''
    )
    account_id = payload.get('account_id') or payload.get('id') or ''
    status_str = str(payload.get('status') or payload.get('event') or '').upper()

    if not correlation_name:
        return None

    attempt = (
        LinkedInConnectionAttempt.objects.filter(
            correlation_name=correlation_name,
            status=LinkedInConnectionAttemptStatus.PENDING,
        )
        .select_related('workspace', 'requested_by')
        .first()
    )
    if not attempt:
        return None

    is_success = status_str in (
        'CREATION_SUCCESS', 'RECONNECTED', 'SUCCESS', 'OK', 'CONNECTED',
    ) or (bool(account_id) and 'ERROR' not in status_str and 'FAIL' not in status_str)

    if is_success and account_id:
        attempt.unipile_account_id = account_id
        try:
            connection = sync_unipile_account_to_db(
                attempt.workspace, attempt.requested_by, {'account_id': account_id},
            )
        except AccountNotConnected as exc:
            if exc.state == 'checkpoint':
                attempt.auth_state = LinkedInAuthState.MOBILE_APPROVAL_REQUIRED
                attempt.save(update_fields=['unipile_account_id', 'auth_state'])
                return attempt
            if exc.state == 'pending':
                attempt.auth_state = LinkedInAuthState.VERIFYING
                attempt.save(update_fields=['unipile_account_id', 'auth_state'])
                return attempt
            _fail_hosted_attempt(attempt, exc.verification.reason)
            return attempt
        except Exception as exc:
            logger.warning(
                'LinkedIn hosted-auth callback failed for attempt %s: %s',
                attempt.id, exc,
            )
            _fail_hosted_attempt(attempt, str(exc))
            return attempt

        attempt.status = LinkedInConnectionAttemptStatus.SUCCEEDED
        attempt.auth_state = LinkedInAuthState.CONNECTED
        attempt.resulting_connection = connection
        attempt.resolved_at = dj_timezone.now()
        attempt.state_changed_at = dj_timezone.now()
        attempt.save(update_fields=[
            'status', 'auth_state', 'unipile_account_id', 'resulting_connection',
            'resolved_at', 'state_changed_at',
        ])
        logger.info('LinkedIn hosted-auth attempt %s -> CONNECTED', attempt.id)
    else:
        _fail_hosted_attempt(
            attempt,
            payload.get('error')
            or payload.get('reason')
            or f'Unipile reported: {status_str or "unknown error"}',
        )

    return attempt


def _fail_hosted_attempt(attempt, reason: str) -> None:
    attempt.status = LinkedInConnectionAttemptStatus.FAILED
    attempt.auth_state = LinkedInAuthState.CONNECTION_FAILED
    attempt.error_message = str(reason)[:2000]
    attempt.resolved_at = dj_timezone.now()
    attempt.state_changed_at = dj_timezone.now()
    attempt.save(update_fields=[
        'status', 'auth_state', 'error_message', 'resolved_at', 'state_changed_at',
    ])
    logger.info('LinkedIn hosted-auth attempt %s -> CONNECTION_FAILED', attempt.id)


def _pick(mapping, *keys: str) -> str:
    if not isinstance(mapping, dict):
        return ''
    for key in keys:
        value = mapping.get(key)
        if isinstance(value, dict):
            value = _pick(value, 'name', 'display_name', 'title', 'city')
        if isinstance(value, list) and value:
            head = value[0]
            value = head if isinstance(head, str) else _pick(head, 'name', 'title')
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ''


def _is_placeholder_name(name: str) -> bool:
    return (name or '').strip().lower() in _PLACEHOLDER_NAMES


def _normalize_profile(me: dict, detail: dict | None = None) -> dict:
    me = me if isinstance(me, dict) else {}
    detail = detail if isinstance(detail, dict) else {}
    im_params = (detail.get('connection_params') or {}).get('im') or {}

    first_name = _pick(me, 'first_name', 'firstName', 'given_name')
    last_name = _pick(me, 'last_name', 'lastName', 'family_name')
    full_name = ' '.join(part for part in (first_name, last_name) if part).strip()
    if not full_name:
        full_name = _pick(me, 'name', 'display_name', 'full_name')
    if _is_placeholder_name(full_name):
        full_name = ''

    public_identifier = (
        _pick(me, 'public_identifier', 'publicIdentifier', 'username')
        or _pick(im_params, 'username', 'public_identifier')
    )
    provider_id = (
        _pick(me, 'provider_id', 'providerId', 'member_urn')
        or _pick(im_params, 'id', 'provider_id')
    )
    profile_url = _pick(me, 'profile_url', 'public_profile_url')
    if not profile_url and public_identifier:
        profile_url = f'https://www.linkedin.com/in/{public_identifier}'

    return {
        'first_name': first_name,
        'last_name': last_name,
        'full_name': full_name,
        'headline': _pick(me, 'headline', 'occupation', 'summary'),
        'location': _pick(me, 'location', 'city', 'region'),
        'company': _pick(me, 'company', 'current_company', 'organization'),
        'public_identifier': public_identifier,
        'provider_id': provider_id,
        'profile_url': profile_url,
        'profile_picture_url': _pick(
            me,
            'profile_picture_url',
            'profile_picture_url_large',
            'picture_url',
            'avatar_url',
        ),
        'email': _pick(me, 'email', 'primary_email') or _pick(detail, 'email'),
        'premium': bool(me.get('premium') or me.get('is_premium')),
        'open_profile': bool(me.get('open_profile')),
        'connections_count': me.get('connections_count') or me.get('connection_count') or 0,
        'follower_count': me.get('follower_count') or me.get('followers_count') or 0,
    }


def fetch_linkedin_profile(
    account_id: str,
    client: Unipile | None = None,
    account_detail: dict | None = None,
    attempts: int = PROFILE_FETCH_ATTEMPTS,
) -> dict:
    client = client or Unipile()

    detail = account_detail
    if not isinstance(detail, dict) or not (detail.get('sources') or detail.get('connection_params')):
        try:
            detail = client.get_account(account_id)
        except Exception as exc:
            logger.warning('Unipile get_account failed for %s: %s', account_id, exc)
            detail = account_detail if isinstance(account_detail, dict) else {}

    last_error = ''
    for attempt in range(max(1, attempts)):
        try:
            me = client.get_own_profile(account_id)
        except Exception as exc:
            last_error = str(exc)[:500]
            logger.warning(
                'Unipile /users/me failed for %s (attempt %s/%s): %s',
                account_id, attempt + 1, attempts, exc,
            )
        else:
            profile = _normalize_profile(me, detail)
            if profile['full_name'] or profile['public_identifier']:
                profile['sync_error'] = ''
                profile['synced_at'] = dj_timezone.now().isoformat()
                return profile
            last_error = 'Unipile returned an empty LinkedIn profile'

        if attempt + 1 < attempts:
            time.sleep(PROFILE_FETCH_BACKOFF_SECONDS)

    profile = _normalize_profile({}, detail)
    profile['sync_error'] = last_error or 'LinkedIn profile unavailable'
    profile['synced_at'] = dj_timezone.now().isoformat()
    return profile


def _apply_profile_to_connection(connection: LinkedInConnection, profile: dict) -> list:
    config = dict(connection.config or {})
    for key in (
        'first_name', 'last_name', 'headline', 'location', 'company',
        'public_identifier', 'profile_picture_url', 'email',
    ):
        if profile.get(key):
            config[key] = profile[key]
    for key in ('premium', 'open_profile', 'connections_count', 'follower_count'):
        config[key] = profile.get(key)
    config['profile_synced_at'] = profile.get('synced_at') or dj_timezone.now().isoformat()
    config['profile_sync_error'] = profile.get('sync_error') or ''

    updates = {'config': config}

    name = profile.get('full_name') or ''
    if name:
        updates['linkedin_username'] = name
    elif _is_placeholder_name(connection.linkedin_username):
        updates['linkedin_username'] = profile.get('public_identifier') or ''

    label = profile.get('email') or name
    if label:
        updates['label'] = label
    elif _is_placeholder_name(connection.label):
        updates['label'] = profile.get('public_identifier') or ''

    if profile.get('profile_url'):
        updates['linkedin_profile_url'] = profile['profile_url']
    if profile.get('provider_id'):
        updates['linkedin_provider_id'] = profile['provider_id']

    changed = []
    for field, value in updates.items():
        if getattr(connection, field) != value:
            setattr(connection, field, value)
            changed.append(field)
    return changed


def profile_needs_refresh(connection: LinkedInConnection) -> bool:
    if connection.status == LinkedInConnectionStatus.DISCONNECTED:
        return False
    if not connection.unipile_account_id:
        return False

    config = connection.config if isinstance(connection.config, dict) else {}
    last_synced = _parse_synced_at(config.get('profile_synced_at'))

    incomplete = (
        not connection.linkedin_username
        or _is_placeholder_name(connection.linkedin_username)
        or not config.get('profile_picture_url')
    )
    if last_synced is None:
        return True
    if config.get('profile_sync_error'):
        return dj_timezone.now() - last_synced > PROFILE_RETRY_INTERVAL
    if incomplete:
        return dj_timezone.now() - last_synced > PROFILE_RETRY_INTERVAL
    return dj_timezone.now() - last_synced > PROFILE_REFRESH_INTERVAL


def _parse_synced_at(value):
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def refresh_connection_profile(
    connection: LinkedInConnection,
    force: bool = False,
    client: Unipile | None = None,
    attempts: int = 1,
) -> LinkedInConnection:
    if not connection.unipile_account_id:
        return connection
    if not force and not profile_needs_refresh(connection):
        return connection

    profile = fetch_linkedin_profile(
        connection.unipile_account_id, client=client, attempts=attempts,
    )
    changed = _apply_profile_to_connection(connection, profile)
    if changed:
        connection.save(update_fields=[*changed, 'updated_at'])
    return connection


def refresh_workspace_connection_profiles(workspace_id, force: bool = False) -> int:
    stale = [
        conn
        for conn in LinkedInConnection.objects.filter(workspace_id=workspace_id).exclude(
            status=LinkedInConnectionStatus.DISCONNECTED,
        )
        if force or profile_needs_refresh(conn)
    ]
    if not stale:
        return 0

    try:
        client = Unipile()
    except Exception as exc:
        logger.warning('Skipping LinkedIn profile refresh - Unipile unavailable: %s', exc)
        return 0

    refreshed = 0
    for conn in stale:
        try:
            refresh_connection_profile(conn, force=True, client=client, attempts=1)
            refreshed += 1
        except Exception as exc:
            logger.warning('LinkedIn profile refresh failed for %s: %s', conn.id, exc)
    return refreshed


class AccountNotConnected(RuntimeError):

    def __init__(self, verification: AccountVerification, connection=None):
        super().__init__(verification.reason or "LinkedIn account is not connected yet")
        self.verification = verification
        self.connection = connection

    @property
    def state(self) -> str:
        return self.verification.state

    @property
    def recoverable(self) -> bool:
        return self.verification.recoverable


def sync_unipile_account_to_db(
    workspace,
    user,
    unipile_account: dict,
    verification: AccountVerification | None = None,
    client: Unipile | None = None,
) -> LinkedInConnection:
    unipile_account_id = unipile_account.get("account_id") or unipile_account.get("id")
    if not unipile_account_id:
        raise ValueError("Invalid account structure returned from Unipile")

    client = client or Unipile()

    if verification is None:
        detail = unipile_account if unipile_account.get("sources") else None
        verification = verify_account_connected(
            unipile_account_id, client=client, detail=detail,
        )

    existing = LinkedInConnection.objects.filter(
        workspace=workspace, unipile_account_id=unipile_account_id,
    ).first()

    if not verification.is_connected:
        if existing is not None and verification.state == "failed":
            existing.status = LinkedInConnectionStatus.ERROR
            existing.last_error = verification.reason[:2000]
            existing.save(update_fields=["status", "last_error", "updated_at"])
        logger.info(
            "LinkedIn account %s not stored as connected (workspace=%s, state=%s)",
            unipile_account_id, getattr(workspace, "id", None), verification.state,
        )
        raise AccountNotConnected(verification, connection=existing)

    detail = verification.detail or unipile_account
    profile = fetch_linkedin_profile(unipile_account_id, client=client, account_detail=detail)

    connection, _created = LinkedInConnection.objects.get_or_create(
        workspace=workspace,
        unipile_account_id=unipile_account_id,
        defaults={
            "connected_by": user,
            "status": LinkedInConnectionStatus.CONNECTED,
            **get_workspace_daily_limits(workspace.id),
        },
    )
    if user is not None:
        connection.connected_by = user
    connection.status = LinkedInConnectionStatus.CONNECTED
    connection.last_error = ""
    changed = _apply_profile_to_connection(connection, profile)
    connection.save(update_fields=[
        *changed, "connected_by", "status", "last_error", "updated_at",
    ])
    logger.info(
        "LinkedIn account %s stored as CONNECTED (workspace=%s, connection=%s, new=%s)",
        unipile_account_id, getattr(workspace, "id", None), connection.id, _created,
    )

    if not LinkedInConnection.objects.filter(workspace=workspace, is_default=True).exists():
        connection.is_default = True
        connection.save(update_fields=["is_default"])

    return connection


CHECKPOINT_EXPIRY_SECONDS = 5 * 60

_CHECKPOINT_PROMPTS = {
    "OTP": (
        True,
        "LinkedIn sent a one-time code. Enter it below to finish connecting.",
    ),
    "2FA": (
        True,
        "Two-factor authentication is on for this account. Enter the 6-digit code "
        "from your authenticator app or the SMS LinkedIn just sent.",
    ),
    "IN_APP_VALIDATION": (
        False,
        "Open the LinkedIn app on your phone and approve the login request.",
    ),
    "CAPTCHA": (
        False,
        "LinkedIn is asking for a captcha. Sign in to linkedin.com in your browser, "
        "clear the challenge there, then try connecting again.",
    ),
    "PHONE_REGISTER": (
        True,
        "LinkedIn wants a phone number for this account. Enter it in international "
        "format (e.g. +14155550123).",
    ),
}

_CHECKPOINT_FALLBACK = (
    True,
    "LinkedIn asked for an extra verification step. Enter the code it sent you.",
)


def checkpoint_prompt(checkpoint_type: str) -> tuple[bool, str]:
    return _CHECKPOINT_PROMPTS.get(
        str(checkpoint_type or "").upper(), _CHECKPOINT_FALLBACK,
    )


_SOURCE_STATUS_REASONS = {
    "CREDENTIALS": (
        "LinkedIn rejected these credentials. Check the email and password and try again."
    ),
    "ERROR": "LinkedIn refused the login. Sign in at linkedin.com once, then try again.",
    "STOPPED": "This LinkedIn account was stopped by LinkedIn. Try again later.",
    "DELETED": "This LinkedIn account no longer exists at LinkedIn.",
    "DISCONNECTED": "This LinkedIn account was disconnected.",
    "PERMISSIONS": "LinkedIn did not grant the permissions needed to connect this account.",
}

VERIFY_ATTEMPTS = 3
VERIFY_BACKOFF_SECONDS = 1.5


def account_source_status(detail: dict) -> str:
    if not isinstance(detail, dict):
        return ""
    sources = detail.get("sources") or []
    if not sources or not isinstance(sources[0], dict):
        return ""
    return str(sources[0].get("status") or "").upper()


def client_safe_error(exc: UnipileError) -> str:
    body = getattr(exc, "body", None)
    message = None
    if isinstance(body, dict):
        message = body.get("message") or body.get("title") or body.get("detail")
    elif isinstance(body, str) and not body.strip().startswith("<"):
        message = body
    text = str(message or "").strip()
    if not text or len(text) > 300:
        return f"LinkedIn returned an unexpected error (HTTP {exc.status})."
    if text.lower() == "invalid credentials":
        return "Invalid credentials. Check your LinkedIn email and password and try again."
    return text


class AccountVerification:

    __slots__ = ("state", "detail", "checkpoint", "reason", "recoverable")

    def __init__(self, state, detail=None, checkpoint=None, reason="", recoverable=False):
        self.state = state
        self.detail = detail or {}
        self.checkpoint = checkpoint
        self.reason = reason
        self.recoverable = recoverable

    @property
    def is_connected(self) -> bool:
        return self.state == "connected"

    def __repr__(self):
        return f"<AccountVerification {self.state}>"


def verify_account_connected(
    account_id: str,
    client: Unipile | None = None,
    attempts: int = VERIFY_ATTEMPTS,
    detail: dict | None = None,
) -> AccountVerification:
    client = client or Unipile()

    for index in range(max(1, attempts)):
        if detail is None or not detail.get("sources"):
            try:
                detail = client.get_account(account_id)
            except CheckpointRequired as cp:
                return AccountVerification("checkpoint", checkpoint=cp)
            except UnipileError as exc:
                if exc.status == 404:
                    detail = None
                elif exc.is_transient:
                    return AccountVerification(
                        "pending",
                        reason="LinkedIn could not be reached just now.",
                        recoverable=True,
                    )
                else:
                    return AccountVerification(
                        "failed", reason=client_safe_error(exc), recoverable=False,
                    )

        source_status = account_source_status(detail or {})
        if source_status in LIVE_SOURCE_STATUSES:
            return AccountVerification("connected", detail=detail)
        if source_status in DEAD_SOURCE_STATUSES:
            return AccountVerification(
                "failed",
                detail=detail,
                reason=_SOURCE_STATUS_REASONS.get(
                    source_status,
                    f"LinkedIn rejected the login (account status: {source_status}).",
                ),
                recoverable=source_status == "CREDENTIALS",
            )

        detail = None
        if index + 1 < attempts:
            time.sleep(VERIFY_BACKOFF_SECONDS)

    return AccountVerification(
        "pending",
        reason="LinkedIn has not finished authenticating this account yet.",
        recoverable=True,
    )


def disconnect_linkedin_connection(connection: LinkedInConnection) -> None:
    client = Unipile()
    try:
        if connection.unipile_account_id:
            client.delete_account(connection.unipile_account_id)
    except Exception:
        pass

    connection.status = LinkedInConnectionStatus.DISCONNECTED
    connection.is_default = False
    connection.save(update_fields=["status", "is_default", "updated_at"])

    from apps.linkedin_campaigns.services.sender_reassignment import (
        reassign_enrollments_for_unavailable_connection,
    )
    reassign_enrollments_for_unavailable_connection(connection)


def set_default_connection(connection: LinkedInConnection) -> None:
    LinkedInConnection.objects.filter(
        workspace_id=connection.workspace_id,
        is_default=True,
    ).update(is_default=False)

    connection.is_default = True
    connection.save(update_fields=["is_default", "updated_at"])
