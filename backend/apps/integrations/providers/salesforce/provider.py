"""Salesforce CRM connector — Connection-only (Phase 12)."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from typing import Any

from django.http import HttpResponse
from django.utils import timezone

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.oauth_callback import OAuthCallbackError, consume_oauth_state
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services import salesforce_service
from apps.integrations.services.connection_service import mark_disconnected
from apps.integrations.services.credential_resolver import SalesforceOAuthAdapter

logger = logging.getLogger(__name__)


class SalesforceConnector(OAuth2Connector):
    oauth_provider_name = 'salesforce'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('salesforce')

    def build_authorize_url(
        self,
        redirect_uri: str,
        state: str,
        scopes: list[str] | None = None,
        *,
        client_id: str | None = None,
    ) -> str:
        auth_url = salesforce_service.generate_auth_url(
            redirect_uri,
            state,
            client_id=client_id,
        )
        if not auth_url:
            raise ValueError('Salesforce Consumer Key is not configured for this workspace')
        return auth_url

    def exchange_code(
        self,
        code: str,
        redirect_uri: str,
        *,
        workspace=None,
        state: str | None = None,
    ) -> dict[str, Any]:
        client_id, client_secret = salesforce_service.resolve_oauth_app_credentials(
            workspace_id=workspace.id if workspace else None,
        )
        tokens, error = salesforce_service.exchange_code_for_tokens(
            code,
            redirect_uri,
            client_id=client_id,
            client_secret=client_secret,
            state=state,
        )
        if error or not tokens:
            raise ValueError(error or 'Token exchange failed')
        return tokens

    def start_connect(
        self,
        workspace,
        user,
        *,
        redirect_uri: str,
        app_domain: str | None = None,
        request=None,
        client_id: str | None = None,
        client_secret: str | None = None,
    ) -> dict[str, Any]:
        effective_redirect = (redirect_uri or '').strip() or salesforce_service.get_redirect_uri()
        if not effective_redirect:
            raise ValueError('redirect_uri is required')

        if (client_id or '').strip() and (client_secret or '').strip():
            salesforce_service.persist_oauth_app_credentials(
                workspace,
                user,
                client_id,
                client_secret,
            )

        resolved_client_id, _ = salesforce_service.resolve_oauth_app_credentials(
            workspace_id=workspace.id,
        )
        if not resolved_client_id:
            raise ValueError(
                'Salesforce Consumer Key is required. Enter your Connected App credentials first.'
            )

        state = secrets.token_urlsafe(32)
        OAuthState.create_state(
            state=state,
            user_id=str(user.pk),
            redirect_uri=effective_redirect,
            provider='salesforce',
            expires_in=600,
            workspace_id=str(workspace.id),
            app_domain=(app_domain or '').strip() or None,
        )
        return {
            'auth_url': self.build_authorize_url(
                effective_redirect,
                state,
                client_id=resolved_client_id,
            ),
        }

    def complete_connect(
        self,
        workspace,
        user,
        *,
        code: str,
        state: str,
        redirect_uri: str | None = None,
        webhook_base_url: str | None = None,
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

        effective_redirect = oauth_ctx.redirect_uri
        tokens = self.exchange_code(code, effective_redirect, workspace=workspace, state=state)

        access_token = tokens.get('access_token', '')
        refresh_token = tokens.get('refresh_token', '')
        instance_url = tokens.get('instance_url', '')

        identity_url = tokens.get('id', '')
        org_id = ''
        sf_user_id = ''
        if identity_url:
            parts = identity_url.rstrip('/').split('/')
            if len(parts) >= 2:
                sf_user_id = parts[-1]
                org_id = parts[-2]

        expires_at = timezone.now() + timedelta(hours=2)

        draft = salesforce_service.get_workspace_salesforce_connection(workspace.id)
        stored_creds = dict((draft.credentials or {}) if draft else {})
        oauth_client_id = (stored_creds.get(salesforce_service.OAUTH_CLIENT_ID_KEY) or '').strip()
        oauth_client_secret = (
            stored_creds.get(salesforce_service.OAUTH_CLIENT_SECRET_KEY) or ''
        ).strip()
        if not oauth_client_id or not oauth_client_secret:
            oauth_client_id, oauth_client_secret = salesforce_service.resolve_oauth_app_credentials(
                workspace_id=workspace.id,
            )

        connection, _ = Connection.objects.update_or_create(
            workspace=workspace,
            provider_key='salesforce',
            external_account_id='',
            defaults={
                'created_by': user,
                'auth_type': AuthType.OAUTH2,
                'credentials': {
                    salesforce_service.OAUTH_CLIENT_ID_KEY: oauth_client_id,
                    salesforce_service.OAUTH_CLIENT_SECRET_KEY: oauth_client_secret,
                    'access_token': access_token,
                    'refresh_token': refresh_token,
                    'instance_url': instance_url,
                },
                'config': {
                    'salesforce_org_id': org_id,
                    'salesforce_user_id': sf_user_id,
                },
                'status': ConnectionStatus.CONNECTED,
                'expires_at': expires_at,
                'last_error': '',
            },
        )

        try:
            from apps.integrations.services.webhook_url import build_salesforce_webhook_url

            webhook_url = build_salesforce_webhook_url(workspace.id)
            adapter = SalesforceOAuthAdapter(connection)
            ok, errs = salesforce_service.auto_setup_outbound_messages(adapter, webhook_url)
            if ok:
                adapter.outbound_messages_configured = True
                adapter.save(update_fields=['outbound_messages_configured', 'updated_at'])
            else:
                logger.warning('Salesforce auto-setup errors: %s', errs)
        except ValueError as exc:
            logger.warning('Salesforce webhook auto-setup skipped: %s', exc)

        payload = {
            'connected': True,
            'connection_id': str(connection.id),
            'instance_url': instance_url,
            'org_id': org_id,
            'app_domain': oauth_ctx.app_domain,
        }

        # Create the event fields pushes write to on Leads and Contacts
        # (existing ones are reused). A failure here must not fail the
        # connection itself.
        try:
            from apps.integrations.services import crm_fields, salesforce_fields

            provision = salesforce_fields.provision(SalesforceOAuthAdapter(connection), access_token)
            payload['fields'] = crm_fields.provision_response(provision)
        except Exception:
            logger.exception('Salesforce field provisioning failed for workspace %s', workspace.id)

        return payload

    def refresh(self, connection: Connection) -> dict[str, Any]:
        adapter = SalesforceOAuthAdapter(connection)
        access_token, error = salesforce_service.refresh_tokens(adapter)
        if error or not access_token:
            raise ValueError(error or 'Token refresh failed')
        adapter.refresh_from_db()
        return {
            'access_token': adapter.access_token,
            'expires_at': adapter.expires_at.isoformat() if adapter.expires_at else None,
        }

    def parse_webhook_payload(self, request) -> str:
        return request.body.decode('utf-8', errors='replace')

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        if connection is None:
            return False
        xml_body = request.body.decode('utf-8', errors='replace')
        return salesforce_service.verify_salesforce_webhook_org(connection.workspace, xml_body)

    def handle_webhook(self, connection: Connection, payload: str, *, request=None) -> HttpResponse:
        soap_ack, result = salesforce_service.handle_outbound_message(connection.workspace, payload)
        logger.info(
            'Salesforce webhook result for workspace %s: %s',
            connection.workspace_id,
            result.get('status'),
        )
        return HttpResponse(soap_ack, content_type='text/xml', status=200)

    def disconnect(self, connection: Connection) -> None:
        mark_disconnected(connection)

    def disconnect_workspace(self, workspace) -> int:
        return Connection.objects.filter(
            workspace=workspace,
            provider_key='salesforce',
        ).update(status=ConnectionStatus.DISCONNECTED)

    def resolve_webhook_connection(self, workspace_id, payload: Any) -> Connection | None:
        return Connection.objects.filter(
            workspace_id=workspace_id,
            provider_key='salesforce',
            status=ConnectionStatus.CONNECTED,
            external_account_id='',
        ).first()
