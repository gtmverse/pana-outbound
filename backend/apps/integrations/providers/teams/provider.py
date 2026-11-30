"""Teams connector — scaffolded via manage.py scaffold_connector."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from typing import Any
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.utils import timezone

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.oauth_callback import OAuthCallbackError, consume_oauth_state
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services import connection_service

logger = logging.getLogger(__name__)

TEAMS_TENANT = "common"
AUTHORIZE_URL = f"https://login.microsoftonline.com/{TEAMS_TENANT}/oauth2/v2.0/authorize"
TOKEN_URL = f"https://login.microsoftonline.com/{TEAMS_TENANT}/oauth2/v2.0/token"


class TeamsConnector(OAuth2Connector):
    oauth_provider_name = 'teams'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('teams')

    def build_authorize_url(self, redirect_uri: str, state: str, scopes: list[str] | None = None) -> str:
        scope_str = " ".join(scopes) if scopes else settings.TEAMS_SCOPES
        params = {
            "client_id": settings.TEAMS_CLIENT_ID,
            "response_type": "code",
            "redirect_uri": redirect_uri,
            "response_mode": "query",
            "scope": scope_str,
            "state": state,
            "prompt": "select_account",
        }
        return f"{AUTHORIZE_URL}?{urlencode(params)}"

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        response = requests.post(
            TOKEN_URL,
            data={
                "client_id": settings.TEAMS_CLIENT_ID,
                "client_secret": settings.TEAMS_CLIENT_SECRET,
                "code": code,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
                "scope": settings.TEAMS_SCOPES,
            },
            timeout=10,
        )
        response.raise_for_status()
        return response.json()

    def start_connect(
        self,
        workspace,
        user,
        *,
        redirect_uri: str,
        app_domain: str | None = None,
        request=None,
    ) -> dict[str, Any]:
        effective_redirect = (redirect_uri or '').strip()
        if not effective_redirect:
            raise ValueError('redirect_uri is required')

        state = secrets.token_urlsafe(32)
        OAuthState.create_state(
            state=state,
            user_id=str(user.pk),
            redirect_uri=effective_redirect,
            provider='teams',
            expires_in=600,
            workspace_id=str(workspace.id),
            app_domain=(app_domain or '').strip() or None,
        )
        return {'auth_url': self.build_authorize_url(effective_redirect, state)}

    def complete_connect(
        self,
        workspace,
        user,
        *,
        code: str,
        state: str,
        redirect_uri: str | None = None,
    ) -> dict[str, Any]:
        code = (code or '').strip()
        if not code:
            raise ValueError('code is required')

        try:
            oauth_ctx = consume_oauth_state(
                state,
                user,
                workspace_id=workspace.id,
                redirect_uri=redirect_uri or None,
            )
        except OAuthCallbackError as exc:
            raise ValueError(exc.message) from exc

        token_data = self.exchange_code(code, oauth_ctx.redirect_uri)
        access_token = token_data.get('access_token')
        if not access_token:
            raise ValueError('Token exchange did not return access_token')

        expires_in = int(token_data.get('expires_in', 3600))
        expires_at = timezone.now() + timedelta(seconds=expires_in)
        credentials = {
            'access_token': access_token,
            'refresh_token': token_data.get('refresh_token') or '',
        }

        conn = connection_service.upsert_connection(
            workspace_id=workspace.id,
            provider_key='teams',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(token_data.get('account_id') or ''),
            created_by=user,
            credentials=credentials,
            expires_at=expires_at,
        )
        return {'connection_id': str(conn.id), 'status': ConnectionStatus.CONNECTED}

    def disconnect(self, connection: Connection) -> None:
        # Microsoft Graph doesn't provide a simple token-revoke endpoint like Slack's auth.revoke.
        # Disconnecting just deactivates the Connection row; the refresh_token becomes unused.
        return None

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        # Not used yet — Teams integration only sends notifications, doesn't receive webhooks.
        return False

    def handle_webhook(self, connection: Connection, payload: Any) -> dict[str, Any]:
        logger.info('teams webhook received for connection %s', connection.id)
        return {'status': 'ok'}