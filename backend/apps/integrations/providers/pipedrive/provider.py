"""Pipedrive CRM connector — Connection-only (Phase 12)."""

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
from apps.integrations.services import pipedrive_service
from apps.integrations.services.connection_service import mark_disconnected
from apps.integrations.services.credential_resolver import PipedriveOAuthAdapter

logger = logging.getLogger(__name__)


class PipedriveConnector(OAuth2Connector):
    oauth_provider_name = 'pipedrive'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('pipedrive')

    def build_authorize_url(self, redirect_uri: str, state: str, scopes: list[str] | None = None) -> str:
        auth_url = pipedrive_service.generate_auth_url(redirect_uri, state)
        if not auth_url:
            raise ValueError('Pipedrive client ID not configured')
        return auth_url

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        token_data, error = pipedrive_service.exchange_code_for_tokens(code, redirect_uri)
        if error or not token_data:
            raise ValueError(error or 'Token exchange failed')
        return token_data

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
        if not pipedrive_service.get_client_id():
            raise ValueError('Pipedrive client ID not configured')

        state = secrets.token_urlsafe(32)
        OAuthState.create_state(
            state=state,
            user_id=str(user.pk),
            redirect_uri=effective_redirect,
            provider='pipedrive',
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

        access_token = token_data.get('access_token', '')
        refresh_token = token_data.get('refresh_token', '')
        expires_in = int(token_data.get('expires_in') or 3600)
        expires_at = timezone.now() + timedelta(seconds=expires_in - 60)
        api_domain = token_data.get('api_domain') or ''

        connection, _ = Connection.objects.update_or_create(
            workspace=workspace,
            provider_key='pipedrive',
            external_account_id='',
            defaults={
                'created_by': user,
                'auth_type': AuthType.OAUTH2,
                'credentials': {
                    'access_token': access_token,
                    'refresh_token': refresh_token,
                    'webhook_secret': '',
                },
                'config': {
                    'pipedrive_company_domain': api_domain,
                    'pipedrive_api_domain': api_domain,
                },
                'status': ConnectionStatus.CONNECTED,
                'expires_at': expires_at,
                'last_error': '',
            },
        )

        payload = {
            'connected': True,
            'connection_id': str(connection.id),
            'company_domain': api_domain,
        }

        # Create the event fields pushes write to (existing ones are reused).
        # A failure here must not fail the connection itself.
        try:
            from apps.integrations.services import crm_fields, pipedrive_fields

            provision = pipedrive_fields.provision(PipedriveOAuthAdapter(connection), access_token)
            payload['fields'] = crm_fields.provision_response(provision)
        except Exception:
            logger.exception('Pipedrive field provisioning failed for workspace %s', workspace.id)

        # Register the live-update webhook so nobody has to press "Register
        # webhook". Skipped without a public API_BASE_URL; never fails connect.
        payload['webhook_registered'] = False
        try:
            from apps.integrations.services.webhook_url import build_public_webhook_url

            webhook_url = build_public_webhook_url('pipedrive', workspace.id)
            ok, webhook_err = pipedrive_service.register_webhook(PipedriveOAuthAdapter(connection), webhook_url)
            payload['webhook_registered'] = ok
            if not ok:
                logger.warning('Pipedrive webhook registration failed for workspace %s: %s', workspace.id, webhook_err)
        except ValueError as exc:
            logger.info('Pipedrive webhook not registered at connect: %s', exc)
        except Exception:
            logger.exception('Pipedrive webhook registration failed for workspace %s', workspace.id)

        return payload

    def refresh(self, connection: Connection) -> dict[str, Any]:
        adapter = PipedriveOAuthAdapter(connection)
        access_token, error = pipedrive_service.refresh_tokens(adapter)
        if error or not access_token:
            raise ValueError(error or 'Token refresh failed')
        adapter.refresh_from_db()
        return {
            'access_token': adapter.access_token,
            'expires_at': adapter.expires_at.isoformat() if adapter.expires_at else None,
        }

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        if not connection:
            return False
        adapter = PipedriveOAuthAdapter(connection)
        return pipedrive_service.verify_pipedrive_webhook_request(request, adapter)

    def handle_webhook(self, connection: Connection, payload: dict) -> dict[str, Any]:
        adapter = PipedriveOAuthAdapter(connection)
        if not adapter.access_token:
            return {'error': 'Pipedrive not connected', 'status_code': 404}

        event_object = (payload.get('meta') or {}).get('object', '')
        if event_object != 'person':
            return {'status': 'ignored'}

        return pipedrive_service.handle_person_webhook(connection.workspace, payload)

    def disconnect(self, connection: Connection) -> None:
        mark_disconnected(connection)

    def disconnect_workspace(self, workspace) -> int:
        return Connection.objects.filter(
            workspace=workspace,
            provider_key='pipedrive',
        ).update(status=ConnectionStatus.DISCONNECTED)

    def resolve_webhook_connection(self, workspace_id, payload: dict) -> Connection | None:
        return Connection.objects.filter(
            workspace_id=workspace_id,
            provider_key='pipedrive',
            status=ConnectionStatus.CONNECTED,
            external_account_id='',
        ).first()

    def build_webhook_url(self, workspace_id, request=None) -> str:
        from apps.integrations.services.webhook_url import build_scoped_webhook_url

        return build_scoped_webhook_url('pipedrive', workspace_id, request)
