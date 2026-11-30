"""Slack connector — scaffolded via manage.py scaffold_connector."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.utils import timezone
from apps.integrations.services import slack_service

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.oauth_callback import OAuthCallbackError, consume_oauth_state
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services.connection_service import (
    mark_disconnected,
    upsert_connection,
)
logger = logging.getLogger(__name__)


class SlackConnector(OAuth2Connector):
    oauth_provider_name = 'slack'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('slack')

    def build_authorize_url(
            self,
            redirect_uri: str,
            state: str,
            scopes: list[str] | None = None,
    ) -> str:
        auth_url = slack_service.generate_auth_url(
            redirect_uri=redirect_uri,
            state=state,
            scopes=scopes,
        )

        if not auth_url:
            raise ValueError("Slack client ID not configured")

        return auth_url

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        data, error = slack_service.exchange_code_for_tokens(
            code,
            redirect_uri,
        )

        if error or not data:
            raise ValueError(error or "Token exchange failed")

        return data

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
            provider='slack',
            expires_in=600,
            workspace_id=str(workspace.id),
            app_domain=(app_domain or '').strip() or None,
        )
        return {'auth_url': self.build_authorize_url(effective_redirect, state)}

    def complete_connect(self,workspace,user,*,code: str,state: str,redirect_uri: str | None = None,) -> dict[str, Any]:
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
            "access_token": access_token,
            "refresh_token": token_data.get("refresh_token") or "",
            "bot_user_id": token_data.get("bot_user_id"),
        }

        # Slack oauth.v2.access returns incoming_webhook when the
        # incoming-webhook scope is granted. Use channel_id as the
        # default destination for workspace-level notifications.
        incoming_webhook = token_data.get("incoming_webhook") or {}
        config = {}
        if incoming_webhook.get("channel_id"):
            config["default_channel"] = incoming_webhook["channel_id"]
            config["default_channel_name"] = incoming_webhook.get("channel", "")
            logger.info(
                "Slack OAuth: storing default_channel=%s (%s) for workspace %s",
                incoming_webhook["channel_id"],
                incoming_webhook.get("channel", ""),
                workspace.id,
            )
        else:
            logger.warning(
                "Slack OAuth: incoming_webhook not present in token response for workspace %s. "
                "default_channel will not be set automatically. "
                "Ensure the incoming-webhook scope is granted.",
                workspace.id,
            )

        conn = upsert_connection(
            workspace_id=workspace.id,
            provider_key='slack',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(token_data.get('account_id') or ''),
            created_by=user,
            credentials=credentials,
            config=config,
            expires_at=expires_at,
        )

        return {
            "connected": True,
            "connection_id": str(conn.id),
            "message": "Slack connected successfully",
            "app_domain": oauth_ctx.app_domain,
        }

    def disconnect(self, connection: Connection) -> None:
        mark_disconnected(connection)

    def resolve_webhook_connection(self, workspace_id, payload: Any) -> Connection | None:
        return Connection.objects.filter(
            workspace_id=workspace_id,
            provider_key='slack',
            status=ConnectionStatus.CONNECTED,
        ).first()

    def build_webhook_url(self, workspace_id, request=None) -> str:
        api_base = getattr(settings, 'API_BASE_URL', '').rstrip('/')
        path = f'/api/v1/integrations/webhooks/slack/{workspace_id}/'
        if api_base:
            return f'{api_base}{path}'
        if request is not None:
            return request.build_absolute_uri(path)
        return path

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        return slack_service.verify_slack_signature(request)

    def handle_webhook(self, connection: Connection, payload: Any) -> dict[str, Any]:
        return slack_service.handle_event(connection, payload)
