from django.conf import settings
from django.test import SimpleTestCase, override_settings
from rest_framework_simplejwt.backends import TokenBackend
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import AccessToken

from apps.users.authentication import MultiKeyJWTAuthentication
from rest_framework_simplejwt.authentication import JWTAuthentication


def _access_token_for_key(signing_key, user_id="123"):
    token = AccessToken()
    token[api_settings.USER_ID_CLAIM] = str(user_id)
    token._token_backend = TokenBackend(
        api_settings.ALGORITHM,
        signing_key,
        api_settings.VERIFYING_KEY,
        api_settings.AUDIENCE,
        api_settings.ISSUER,
        api_settings.JWK_URL,
        api_settings.LEEWAY,
        api_settings.JSON_ENCODER,
    )
    return str(token).encode()


class MultiKeyJWTAuthenticationTests(SimpleTestCase):
    def test_accepts_token_signed_with_secret_key_when_jwt_key_differs(self):
        jwt_key = "local-jwt-signing-key-at-least-32b!!"
        secret_key = settings.SECRET_KEY
        self.assertNotEqual(jwt_key, secret_key)
        raw = _access_token_for_key(secret_key)

        with override_settings(
            JWT_SIGNING_KEY=jwt_key,
            SIMPLE_JWT={**settings.SIMPLE_JWT, "SIGNING_KEY": jwt_key},
        ):
            validated = MultiKeyJWTAuthentication().get_validated_token(raw)
            self.assertEqual(validated[api_settings.USER_ID_CLAIM], "123")
            with self.assertRaises(InvalidToken):
                JWTAuthentication().get_validated_token(raw)

    def test_accepts_token_signed_with_jwt_signing_key(self):
        jwt_key = "local-jwt-signing-key-at-least-32b!!"
        raw = _access_token_for_key(jwt_key)

        with override_settings(
            JWT_SIGNING_KEY=jwt_key,
            SIMPLE_JWT={**settings.SIMPLE_JWT, "SIGNING_KEY": jwt_key},
        ):
            validated = MultiKeyJWTAuthentication().get_validated_token(raw)
            self.assertEqual(validated[api_settings.USER_ID_CLAIM], "123")
