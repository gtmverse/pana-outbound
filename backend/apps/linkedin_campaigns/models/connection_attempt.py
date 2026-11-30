import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.workspaces.models import Workspace


class LinkedInConnectionAttemptStatus(models.TextChoices):
    PENDING = 'pending', 'Waiting for approval'
    SUCCEEDED = 'succeeded', 'Succeeded'
    EXPIRED = 'expired', 'Expired'
    FAILED = 'failed', 'Failed'


class LinkedInAuthState(models.TextChoices):
    """Where a single "connect this LinkedIn account" attempt actually stands.

    This is the source of truth the UI renders. `CONNECTED` is written in exactly
    one place — after Unipile confirms the account itself reports a live source —
    never on the strength of an HTTP 2xx, a created account id, or a challenge
    being raised.
    """

    NOT_CONNECTED = 'not_connected', 'Not connected'
    AUTHENTICATING = 'authenticating', 'Authenticating'
    TWO_FA_REQUIRED = '2fa_required', 'Verification code required'
    MOBILE_APPROVAL_REQUIRED = 'mobile_approval_required', 'Waiting for mobile approval'
    VERIFYING = 'verifying', 'Verifying'
    CONNECTED = 'connected', 'Connected'
    AUTH_FAILED = 'auth_failed', 'Authentication failed'
    TWO_FA_FAILED = '2fa_failed', 'Verification failed'
    TWO_FA_EXPIRED = '2fa_expired', 'Verification expired'
    CONNECTION_FAILED = 'connection_failed', 'Connection failed'


class LinkedInAuthFlow(models.TextChoices):
    HOSTED = 'hosted', 'Unipile hosted auth'
    CREDENTIALS = 'credentials', 'Email and password'
    COOKIE = 'cookie', 'Session cookie'


# States where the login is still moving and the attempt owns the user's screen.
ACTIVE_AUTH_STATES = frozenset({
    LinkedInAuthState.AUTHENTICATING,
    LinkedInAuthState.TWO_FA_REQUIRED,
    LinkedInAuthState.MOBILE_APPROVAL_REQUIRED,
    LinkedInAuthState.VERIFYING,
})

# States that still have a live LinkedIn challenge behind them, so a code (or an
# approval) can still be submitted against the same attempt.
CHALLENGE_AUTH_STATES = frozenset({
    LinkedInAuthState.TWO_FA_REQUIRED,
    LinkedInAuthState.MOBILE_APPROVAL_REQUIRED,
    LinkedInAuthState.VERIFYING,
    # A rejected code does not kill the checkpoint — LinkedIn lets the user try
    # again until the window closes.
    LinkedInAuthState.TWO_FA_FAILED,
})

# The user may start over from these without anything to clean up.
RETRYABLE_AUTH_STATES = frozenset({
    LinkedInAuthState.NOT_CONNECTED,
    LinkedInAuthState.AUTH_FAILED,
    LinkedInAuthState.TWO_FA_FAILED,
    LinkedInAuthState.TWO_FA_EXPIRED,
    LinkedInAuthState.CONNECTION_FAILED,
})

# How many wrong codes we accept on one checkpoint before forcing a restart.
MAX_VERIFICATION_ATTEMPTS = 5


class LinkedInConnectionAttempt(models.Model):
    """One "Connect LinkedIn" attempt — hosted auth, email/password, or cookie —
    from the first submission until the account is genuinely connected (or the
    attempt fails or times out).

    This row, not the frontend, is the source of truth for what the user sees
    while connecting. A LinkedInConnection is only written once Unipile confirms
    the account itself reports a live source: never at link generation, never on
    a 2xx from the credentials call, and never merely because LinkedIn raised a
    checkpoint. Passwords and verification codes are never stored here — only the
    challenge type and its deadline.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_connection_attempts',
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='linkedin_connection_attempts',
    )
    # Echoed back by Unipile on the notify_url callback as `name` — how we map
    # the callback back to the workspace/attempt that started it.
    correlation_name = models.CharField(max_length=255, db_index=True)
    status = models.CharField(
        max_length=16,
        choices=LinkedInConnectionAttemptStatus.choices,
        default=LinkedInConnectionAttemptStatus.PENDING,
        db_index=True,
    )
    unipile_account_id = models.CharField(max_length=255, blank=True, default='')
    resulting_connection = models.ForeignKey(
        'linkedin_campaigns.LinkedInConnection',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='connection_attempts',
    )
    error_message = models.TextField(blank=True, default='')

    # --- authentication state machine -------------------------------------
    # `status` above stays as the coarse lifecycle used by the hosted-auth
    # callback; `auth_state` is the precise state the UI renders.
    auth_state = models.CharField(
        max_length=32,
        choices=LinkedInAuthState.choices,
        default=LinkedInAuthState.NOT_CONNECTED,
        db_index=True,
    )
    flow = models.CharField(
        max_length=16,
        choices=LinkedInAuthFlow.choices,
        default=LinkedInAuthFlow.HOSTED,
    )
    # The LinkedIn challenge currently outstanding, e.g. OTP / 2FA /
    # IN_APP_VALIDATION. Blank when there is none.
    checkpoint_type = models.CharField(max_length=64, blank=True, default='')
    # False for challenges the user answers out-of-band (phone approval, captcha),
    # where the UI polls instead of collecting input.
    requires_code = models.BooleanField(default=False)
    checkpoint_expires_at = models.DateTimeField(null=True, blank=True)
    verification_attempts = models.PositiveSmallIntegerField(default=0)
    # sha256 of workspace + lowercased login, used only to recognise a duplicate
    # submission of the same login. The login itself is never stored.
    account_fingerprint = models.CharField(max_length=64, blank=True, default='', db_index=True)
    # Redacted form of the login purely so the UI can say which account is being
    # verified, e.g. "mo•••@ex•••.com".
    masked_identifier = models.CharField(max_length=255, blank=True, default='')
    state_changed_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'linkedin_connection_attempts'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['workspace', 'status'], name='li_conn_att_ws_status_idx'),
            models.Index(fields=['correlation_name', 'status'], name='li_conn_att_corr_status_idx'),
            models.Index(fields=['workspace', 'auth_state'], name='li_conn_att_ws_auth_idx'),
        ]

    def __str__(self):
        return f'{self.correlation_name} — {self.auth_state}'

    @property
    def is_active(self) -> bool:
        return self.auth_state in ACTIVE_AUTH_STATES

    @property
    def has_live_challenge(self) -> bool:
        """A checkpoint is outstanding and its window has not closed."""
        if self.auth_state not in CHALLENGE_AUTH_STATES:
            return False
        if self.checkpoint_expires_at is None:
            return False
        return self.checkpoint_expires_at > timezone.now()

    @property
    def can_retry(self) -> bool:
        return self.auth_state in RETRYABLE_AUTH_STATES
