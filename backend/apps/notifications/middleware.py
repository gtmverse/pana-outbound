"""JWT authentication middleware for Django Channels WebSocket connections."""
import logging
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.middleware import BaseMiddleware
from django.contrib.auth.models import AnonymousUser

logger = logging.getLogger(__name__)

WS_TOKEN_SUBPROTOCOL_PREFIX = 'access_token.'


def extract_ws_token(scope) -> str | None:
    """Prefer Sec-WebSocket-Protocol subprotocol; fall back to deprecated query param."""
    for proto in scope.get('subprotocols') or []:
        if proto.startswith(WS_TOKEN_SUBPROTOCOL_PREFIX):
            return proto[len(WS_TOKEN_SUBPROTOCOL_PREFIX):]

    query_string = scope.get('query_string', b'').decode('utf-8')
    params = parse_qs(query_string)
    token_list = params.get('token', [])
    if token_list:
        logger.warning(
            'WebSocket auth via query string is deprecated; use Sec-WebSocket-Protocol'
        )
        return token_list[0]
    return None


@database_sync_to_async
def get_user_from_token(token_str):
    """Validate a JWT access token and return the user."""
    try:
        from rest_framework_simplejwt.tokens import AccessToken
        from django.contrib.auth import get_user_model
        User = get_user_model()

        access_token = AccessToken(token_str)
        user_id = access_token['user_id']
        return User.objects.get(id=user_id)
    except Exception:
        return AnonymousUser()


class JWTAuthMiddleware(BaseMiddleware):
    """
    Authenticate WebSocket connections via Sec-WebSocket-Protocol:
    subprotocol ``access_token.<jwt>``.

    Deprecated: ``?token=<jwt>`` query parameter (logs a warning).
    """

    async def __call__(self, scope, receive, send):
        token = extract_ws_token(scope)
        if token:
            scope['user'] = await get_user_from_token(token)
        else:
            scope['user'] = AnonymousUser()

        return await super().__call__(scope, receive, send)
