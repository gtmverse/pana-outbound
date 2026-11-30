"""HubSpot CRM connector — Connection-only (Phase 12)."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.utils import timezone

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.oauth_callback import OAuthCallbackError, consume_oauth_state
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services import hubspot_properties, hubspot_service
from apps.integrations.services.connection_service import mark_disconnected
from apps.integrations.services.credential_resolver import HubSpotOAuthAdapter

logger = logging.getLogger(__name__)


class HubSpotConnector(OAuth2Connector):
    oauth_provider_name = 'hubspot'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('hubspot')

    def build_authorize_url(self, redirect_uri: str, state: str, scopes: list[str] | None = None) -> str:
        auth_url = hubspot_service.generate_auth_url(redirect_uri, state)
        if not auth_url:
            raise ValueError('HubSpot client ID not configured')
        return auth_url

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        data, error = hubspot_service.exchange_code_for_tokens(code, redirect_uri)
        if error or not data:
            raise ValueError(error or 'Token exchange failed')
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
        if not hubspot_service.get_client_id():
            raise ValueError('HubSpot client ID not configured')

        state = secrets.token_urlsafe(32)
        OAuthState.create_state(
            state=state,
            user_id=str(user.pk),
            redirect_uri=effective_redirect,
            provider='hubspot',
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

        data = self.exchange_code(code, oauth_ctx.redirect_uri)

        access_token = data.get('access_token')
        refresh_token = data.get('refresh_token') or ''
        expires_in = int(data.get('expires_in', 21600))
        expires_at = timezone.now() + timedelta(seconds=expires_in)
        portal_id = str(data.get('hub_id') or data.get('hubId') or '')
        scopes = hubspot_service.parse_hubspot_granted_scopes(data)

        connection, _ = Connection.objects.update_or_create(
            workspace=workspace,
            provider_key='hubspot',
            external_account_id='',
            defaults={
                'created_by': user,
                'auth_type': AuthType.OAUTH2,
                'credentials': {
                    'access_token': access_token,
                    'refresh_token': refresh_token,
                },
                'config': {
                    'hubspot_portal_id': portal_id,
                },
                'scopes': scopes,
                'status': ConnectionStatus.CONNECTED,
                'expires_at': expires_at,
                'last_error': '',
            },
        )

        payload = {
            'connected': True,
            'connection_id': str(connection.id),
            'message': 'HubSpot connected successfully',
            'app_domain': oauth_ctx.app_domain,
        }

        # Provision the custom contact properties this product writes to, so
        # the customer never has to create them by hand. Existing properties
        # are checked first and reused, so reconnecting never duplicates one.
        # A failure here must not fail the connection itself.
        try:
            provision = hubspot_properties.provision_for_connection(connection, access_token)
            payload['properties'] = {
                'created': provision['created'],
                'reused': provision['reused'],
                'errors': provision['errors'],
            }
            if provision['errors']:
                logger.warning(
                    'HubSpot property provisioning finished with errors for workspace %s: %s',
                    workspace.id,
                    provision['errors'],
                )
        except Exception:
            logger.exception('HubSpot property provisioning failed for workspace %s', workspace.id)

        return payload

    def refresh(self, connection: Connection) -> dict[str, Any]:
        adapter = HubSpotOAuthAdapter(connection)
        access_token, error = hubspot_service.refresh_tokens(adapter)
        if error or not access_token:
            raise ValueError(error or 'Token refresh failed')
        adapter.refresh_from_db()
        return {
            'access_token': adapter.access_token,
            'expires_at': adapter.expires_at.isoformat() if adapter.expires_at else None,
        }

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        return hubspot_service.verify_hubspot_webhook_request(request)

    def handle_webhook(self, connection: Connection, payload: Any) -> dict[str, Any]:
        events = payload if isinstance(payload, list) else [payload]
        return hubspot_service.handle_contact_webhook(connection.workspace, events, connection=connection)

    def disconnect(self, connection: Connection) -> None:
        mark_disconnected(connection)

    def disconnect_workspace(self, workspace) -> int:
        return Connection.objects.filter(
            workspace=workspace,
            provider_key='hubspot',
        ).update(status=ConnectionStatus.DISCONNECTED)

    def resolve_webhook_connection(self, workspace_id, payload: Any) -> Connection | None:
        return Connection.objects.filter(
            workspace_id=workspace_id,
            provider_key='hubspot',
            status=ConnectionStatus.CONNECTED,
            external_account_id='',
        ).first()

    def build_webhook_url(self, workspace_id, request=None) -> str:
        from apps.integrations.services.webhook_url import build_scoped_webhook_url

        return build_scoped_webhook_url('hubspot', workspace_id, request)
