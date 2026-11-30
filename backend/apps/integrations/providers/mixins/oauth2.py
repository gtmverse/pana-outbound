"""OAuth2 connector mixin for standard authorization-code providers."""

from __future__ import annotations

import secrets
from typing import Any

from apps.integrations.models import Connection, OAuthState
from apps.integrations.providers.base import BaseConnector


class OAuth2Connector(BaseConnector):
    """Mixin-style base for OAuth2 integration providers."""

    oauth_provider_name: str = ''

    def build_authorize_url(self, redirect_uri: str, state: str, scopes: list[str] | None = None) -> str:
        raise NotImplementedError

    def authorize_url(self, connection: Connection | None, redirect_uri: str) -> str:
        state = secrets.token_urlsafe(32)
        workspace_id = str(connection.workspace_id) if connection else None
        user_id = str(connection.created_by_id) if connection and connection.created_by_id else None
        if not user_id:
            raise ValueError('OAuth connect requires created_by on connection or explicit user context')

        OAuthState.create_state(
            state=state,
            user_id=user_id,
            redirect_uri=redirect_uri,
            provider=self.oauth_provider_name or self.definition.key,
            workspace_id=workspace_id,
        )
        scopes = list(self.definition.oauth.get('scopes', [])) if self.definition.oauth else None
        return self.build_authorize_url(redirect_uri, state, scopes)

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        raise NotImplementedError

    def refresh(self, connection: Connection) -> dict[str, Any]:
        raise NotImplementedError
