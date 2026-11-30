"""Verify Google ID tokens issued by web or mobile Google Sign-In SDKs."""

from __future__ import annotations

import requests
from django.conf import settings

GOOGLE_TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo'


class GoogleTokenVerificationError(Exception):
    """Raised when the ID token fails verification."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def verify_google_id_token(id_token: str) -> dict:
    """
    Verify a Google ID token and return tokeninfo claims.

    Validates audience against GOOGLE_ALLOWED_AUDIENCES when configured,
    requires a verified email, and checks issuer.
    """
    if not id_token or not str(id_token).strip():
        raise GoogleTokenVerificationError('ID token is required', status_code=400)

    try:
        response = requests.get(
            GOOGLE_TOKENINFO_URL,
            params={'id_token': id_token.strip()},
            timeout=10,
        )
    except requests.exceptions.RequestException as exc:
        raise GoogleTokenVerificationError(
            'Failed to verify token with Google',
            status_code=500,
        ) from exc

    if response.status_code != 200:
        raise GoogleTokenVerificationError('Invalid ID token', status_code=400)

    claims = response.json()

    issuer = claims.get('iss', '')
    if issuer not in ('accounts.google.com', 'https://accounts.google.com'):
        raise GoogleTokenVerificationError('Invalid ID token issuer', status_code=400)

    allowed_audiences = getattr(settings, 'GOOGLE_ALLOWED_AUDIENCES', []) or []
    if allowed_audiences:
        aud = claims.get('aud')
        if aud not in allowed_audiences:
            raise GoogleTokenVerificationError('Invalid ID token audience', status_code=400)

    email_verified = claims.get('email_verified')
    if str(email_verified).lower() not in ('true', '1'):
        raise GoogleTokenVerificationError('Google email is not verified', status_code=400)

    email = (claims.get('email') or '').strip().lower()
    if not email:
        raise GoogleTokenVerificationError('Email not found in ID token', status_code=400)

    sub = claims.get('sub')
    if not sub:
        raise GoogleTokenVerificationError('Google subject (sub) not found in ID token', status_code=400)

    return claims
