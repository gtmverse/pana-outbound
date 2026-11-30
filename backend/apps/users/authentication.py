"""JWT authentication that accepts more than one HS256 signing key.

Local `.env` files often copy Railway secrets and then grow a second key
(`JWT_SIGNING_KEY` vs `DJANGO_SECRET_KEY`). NextAuth keeps the Django access
token until its `exp` claim, so flipping the signing key 401s `/api/users/`
in a loop even though the user still looks logged in.
"""

from django.conf import settings
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.backends import TokenBackend
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import AccessToken


def jwt_verification_keys():
    keys = []
    for raw in (
        getattr(settings, "JWT_SIGNING_KEY", None),
        getattr(settings, "SECRET_KEY", None),
        api_settings.SIGNING_KEY,
    ):
        key = (raw or "").strip()
        if key and key not in keys:
            keys.append(key)
    return keys


def token_backend_for_key(signing_key):
    return TokenBackend(
        api_settings.ALGORITHM,
        signing_key,
        api_settings.VERIFYING_KEY,
        api_settings.AUDIENCE,
        api_settings.ISSUER,
        api_settings.JWK_URL,
        api_settings.LEEWAY,
        api_settings.JSON_ENCODER,
    )


class KeyedAccessToken(AccessToken):
    """Access token verified against an explicit HS256 key."""

    def __init__(self, token, signing_key, verify=True):
        self._token_backend = token_backend_for_key(signing_key)
        super().__init__(token, verify=verify)


class PatSkippingJWTAuthentication(JWTAuthentication):
    """Skip personal access tokens so the next authenticator can accept them.

    SimpleJWT raises on every non-JWT Bearer value, which stops DRF before
    WorkspaceAccessTokenAuthentication sees a pat_ token.
    """

    def authenticate(self, request):
        header = self.get_header(request)
        if header is None:
            return None
        raw_token = self.get_raw_token(header)
        if raw_token is None:
            return None
        if isinstance(raw_token, bytes):
            token_text = raw_token.decode("utf-8", errors="replace")
        else:
            token_text = str(raw_token)
        # pat_ is a workspace access token. svc_ is a platform service token.
        # Both must fall through so a later authenticator can accept them.
        if token_text.strip().startswith(("pat_", "svc_")):
            return None
        return super().authenticate(request)


class MultiKeyJWTAuthentication(PatSkippingJWTAuthentication):
    """Same as JWTAuthentication, but tries JWT_SIGNING_KEY then SECRET_KEY."""

    def get_validated_token(self, raw_token):
        messages = []
        for key in jwt_verification_keys():
            try:
                return KeyedAccessToken(raw_token, signing_key=key)
            except TokenError as exc:
                messages.append(
                    {
                        "token_class": "AccessToken",
                        "token_type": "access",
                        "message": exc.args[0] if exc.args else str(exc),
                    }
                )

        raise InvalidToken(
            {
                "detail": "Given token not valid for any token type",
                "code": "token_not_valid",
                "messages": messages,
            }
        )
