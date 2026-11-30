"""Attio CRM connector."""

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
from apps.integrations.services import attio_attributes, attio_service
from apps.integrations.services.connection_service import mark_disconnected
from apps.integrations.services.credential_resolver import AttioOAuthAdapter

logger = logging.getLogger(__name__)


class AttioConnector(OAuth2Connector):
    oauth_provider_name = 'attio'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('attio')

    def build_authorize_url(self, redirect_uri: str, state: str, scopes: list[str] | None = None) -> str:
        auth_url = attio_service.generate_auth_url(redirect_uri, state)
        if not auth_url:
            raise ValueError('Attio client ID not configured')
        return auth_url

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        data, error = attio_service.exchange_code_for_tokens(code, redirect_uri)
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
        if not attio_service.get_client_id():
            raise ValueError('Attio client ID not configured')

        state = secrets.token_urlsafe(32)
        OAuthState.create_state(
            state=state,
            user_id=str(user.pk),
            redirect_uri=effective_redirect,
            provider='attio',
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
        expires_in = int(data.get('expires_in', 3600))
        expires_at = timezone.now() + timedelta(seconds=expires_in)

        connection, _ = Connection.objects.update_or_create(
            workspace=workspace,
            provider_key='attio',
            external_account_id='',
            defaults={
                'created_by': user,
                'auth_type': AuthType.OAUTH2,
                'credentials': {
                    'access_token': access_token,
                    'refresh_token': refresh_token,
                },
                'config': {},
                'status': ConnectionStatus.CONNECTED,
                'expires_at': expires_at,
                'last_error': '',
            },
        )

        payload = {
            'connected': True,
            'connection_id': str(connection.id),
            'message': 'Attio connected successfully',
            'app_domain': oauth_ctx.app_domain,
        }

        # Provision the custom People attributes this product writes to, so the
        # customer never has to create them by hand, and archive the ones an
        # earlier version of this integration created. Idempotent on reconnect.
        # A failure here must not fail the connection itself.
        try:
            provision = attio_attributes.provision_for_connection(connection, access_token)
            payload['attributes'] = {
                'created': provision['created'],
                'reused': provision['reused'],
                'archived': provision['archived'],
                'errors': provision['errors'],
            }
            if provision['errors']:
                logger.warning(
                    'Attio attribute provisioning finished with errors for workspace %s: %s',
                    workspace.id,
                    provision['errors'],
                )
        except Exception:
            logger.exception('Attio attribute provisioning failed for workspace %s', workspace.id)

        # Register the live-update webhook so nobody has to press "Register
        # webhook". Skipped without a public API_BASE_URL; never fails connect.
        payload['webhook_registered'] = False
        try:
            from apps.integrations.services.webhook_url import build_public_webhook_url

            webhook_url = build_public_webhook_url('attio', workspace.id)
            ok, webhook_err = attio_service.register_webhook(AttioOAuthAdapter(connection), webhook_url)
            payload['webhook_registered'] = ok
            if not ok:
                logger.warning('Attio webhook registration failed for workspace %s: %s', workspace.id, webhook_err)
        except ValueError as exc:
            logger.info('Attio webhook not registered at connect: %s', exc)
        except Exception:
            logger.exception('Attio webhook registration failed for workspace %s', workspace.id)

        return payload

    def refresh(self, connection: Connection) -> dict[str, Any]:
        adapter = AttioOAuthAdapter(connection)
        access_token, error = attio_service.refresh_tokens(adapter)
        if error or not access_token:
            raise ValueError(error or 'Token refresh failed')
        adapter.refresh_from_db()
        return {
            'access_token': adapter.access_token,
            'expires_at': adapter.expires_at.isoformat() if adapter.expires_at else None,
        }

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        if connection is None:
            return False
        adapter = AttioOAuthAdapter(connection)
        secret = adapter.webhook_secret
        if not secret:
            if settings.DEBUG:
                return True
            return False
        sig = request.headers.get("Attio-Signature") or request.headers.get("X-Attio-Signature")
        if not sig:
            return False
        import hmac
        import hashlib
        expected = hmac.new(secret.encode(), request.body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, sig)

    def handle_webhook(self, connection: Connection, payload: Any) -> dict[str, Any]:
        events = payload.get('events') or []
        return attio_service.handle_webhook_events(connection, events)

    def disconnect(self, connection: Connection) -> None:
        mark_disconnected(connection)

    def disconnect_workspace(self, workspace) -> int:
        return Connection.objects.filter(
            workspace=workspace,
            provider_key='attio',
        ).update(status=ConnectionStatus.DISCONNECTED)

    def resolve_webhook_connection(self, workspace_id, payload: Any) -> Connection | None:
        return Connection.objects.filter(
            workspace_id=workspace_id,
            provider_key='attio',
            status=ConnectionStatus.CONNECTED,
            external_account_id='',
        ).first()

    def build_webhook_url(self, workspace_id, request=None) -> str:
        api_base = getattr(settings, 'API_BASE_URL', '').rstrip('/')
        path = f'/api/v1/integrations/webhooks/attio/{workspace_id}/'
        if api_base:
            return f'{api_base}{path}'
        if request is not None:
            return request.build_absolute_uri(path)
        return path
