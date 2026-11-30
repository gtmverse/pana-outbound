"""File templates for the scaffold_connector management command."""

from __future__ import annotations

import json
from typing import Any


def key_to_folder(key: str) -> str:
    return key.replace('-', '_')


def key_to_class_name(key: str) -> str:
    parts = key.replace('-', '_').split('_')
    return ''.join(part.capitalize() for part in parts if part) + 'Connector'


def key_to_env_prefix(key: str) -> str:
    return key.replace('-', '_').upper()


def display_name(key: str) -> str:
    return key.replace('-', ' ').title()


def build_manifest(
    *,
    key: str,
    name: str,
    category: str,
    auth_type: str,
    capabilities: list[str],
) -> dict[str, Any]:
    manifest: dict[str, Any] = {
        'key': key,
        'name': name,
        'category': category,
        'logo_url': f'/integrations/{key}.svg',
        'auth_type': auth_type,
        'tier': 2,
        'cardinality': 'one_per_workspace',
        'capabilities': capabilities,
        'config_schema': {'type': 'object', 'properties': {}},
    }
    if auth_type == 'oauth2':
        manifest['oauth'] = {'scopes': []}
    elif auth_type == 'api_key':
        manifest['config_schema'] = {
            'type': 'object',
            'required': ['api_key'],
            'properties': {
                'api_key': {'type': 'string', 'format': 'password', 'title': 'API key'},
            },
        }
    return manifest


def manifest_json(manifest: dict[str, Any]) -> str:
    return json.dumps(manifest, indent=2) + '\n'


def provider_oauth2(key: str, class_name: str) -> str:
    folder = key_to_folder(key)
    title = display_name(key)
    return f'''"""{title} connector — scaffolded via manage.py scaffold_connector."""

from __future__ import annotations

import logging
import secrets
from datetime import timedelta
from typing import Any

from django.utils import timezone

from apps.integrations.models import AuthType, Connection, ConnectionStatus, OAuthState
from apps.integrations.oauth_callback import OAuthCallbackError, consume_oauth_state
from apps.integrations.providers.mixins.oauth2 import OAuth2Connector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services import connection_service

logger = logging.getLogger(__name__)


class {class_name}(OAuth2Connector):
    oauth_provider_name = '{key}'

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('{key}')

    def build_authorize_url(self, redirect_uri: str, state: str, scopes: list[str] | None = None) -> str:
        # TODO: build provider authorization URL (client_id, redirect_uri, state, scopes)
        raise NotImplementedError('Implement build_authorize_url for {key}')

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        # TODO: POST to token endpoint; return dict with access_token, refresh_token, expires_in
        raise NotImplementedError('Implement exchange_code for {key}')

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
            provider='{key}',
            expires_in=600,
            workspace_id=str(workspace.id),
            app_domain=(app_domain or '').strip() or None,
        )
        return {{'auth_url': self.build_authorize_url(effective_redirect, state)}}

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
        credentials = {{
            'access_token': access_token,
            'refresh_token': token_data.get('refresh_token') or '',
        }}

        conn = connection_service.upsert_connection(
            workspace_id=workspace.id,
            provider_key='{key}',
            auth_type=AuthType.OAUTH2,
            external_account_id=str(token_data.get('account_id') or ''),
            created_by=user,
            credentials=credentials,
            expires_at=expires_at,
        )
        return {{'connection_id': str(conn.id), 'status': ConnectionStatus.CONNECTED}}

    def disconnect(self, connection: Connection) -> None:
        # TODO: revoke remote tokens if the provider supports it
        return None

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        # TODO: validate signature or shared secret
        return False

    def handle_webhook(self, connection: Connection, payload: Any) -> dict[str, Any]:
        # TODO: process inbound webhook payload
        logger.info('{key} webhook received for connection %s', connection.id)
        return {{'status': 'ok'}}
'''


def provider_api_key(key: str, class_name: str) -> str:
    title = display_name(key)
    header = title.replace(' ', '-')
    return f'''"""{title} connector — scaffolded via manage.py scaffold_connector."""

from __future__ import annotations

import secrets
from typing import Any

from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.providers.mixins.api_key import ApiKeyConnector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services import connection_service

WEBHOOK_HEADER = 'X-{header}-Webhook-Secret'


class {class_name}(ApiKeyConnector):
    credential_fields = ('api_key',)

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('{key}')

    def build_webhook_url(self, workspace_id, request) -> str:
        from django.urls import reverse

        path = reverse(
            'integration_scoped_webhook',
            kwargs={{'provider_key': '{key}', 'workspace_id': workspace_id}},
        )
        return request.build_absolute_uri(path)

    def connect(
        self,
        workspace,
        user,
        body: dict,
        *,
        webhook_url: str,
    ) -> dict[str, Any]:
        parsed = self.validate_connect_body(body)
        webhook_secret = secrets.token_urlsafe(32)

        conn = connection_service.upsert_connection(
            workspace_id=workspace.id,
            provider_key='{key}',
            auth_type=AuthType.API_KEY,
            external_account_id='',
            created_by=user,
            credentials={{
                **parsed['credentials'],
                'webhook_secret': webhook_secret,
            }},
            config=parsed['config'],
        )

        # TODO: register webhook_url with provider if required
        return {{
            'connection_id': str(conn.id),
            'webhook_url': webhook_url,
            'webhook_secret': webhook_secret,
            'status': ConnectionStatus.CONNECTED,
        }}

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        if connection is None:
            return False
        expected = (connection.credentials or {{}}).get('webhook_secret') or ''
        if not expected:
            return False
        provided = request.headers.get(WEBHOOK_HEADER) or ''
        return secrets.compare_digest(provided, expected)

    def handle_webhook(self, connection: Connection, payload: Any) -> dict[str, Any]:
        # TODO: process inbound webhook payload
        return {{'status': 'ok'}}
'''


def test_module(key: str, class_name: str, auth_type: str) -> str:
    folder = key_to_folder(key)
    test_class = class_name.replace('Connector', 'ConnectorTests')
    return f'''"""Tests for {key} connector scaffold."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.integrations.providers.{folder}.provider import {class_name}
from apps.integrations.providers.registry import get_registry
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class {test_class}(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='{folder}@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='{class_name} WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True, role='admin'
        )
        self.connector = {class_name}()

    def test_manifest_registered(self):
        definition = get_registry().require('{key}')
        self.assertEqual(definition.key, '{key}')
        self.assertEqual(definition.auth_type, '{auth_type}')
'''


def next_steps(key: str, class_name: str, auth_type: str, env_prefix: str, folder: str) -> str:
    env_lines = (
        [
            f'  4. Add settings to backend/.env.example if needed',
            f'     # {env_prefix}_API_KEY=  (platform key, if any)',
        ]
        if auth_type == 'api_key'
        else [
            f'  4. Add settings to backend/.env.example:',
            f'     {env_prefix}_CLIENT_ID=',
            f'     {env_prefix}_CLIENT_SECRET=',
            f'     {env_prefix}_REDIRECT_URI=',
        ]
    )
    lines = [
        f'Provider "{key}" scaffold created.',
        '',
        'Next steps:',
        f'  1. Implement apps/integrations/providers/{folder}/provider.py',
        f'  2. Add logo at frontend/public/integrations/{key}.svg (or update manifest logo_url)',
        f'  3. Register connector in providers/loader.py (or re-run with --register):',
        f"     '{key}': 'apps.integrations.providers.{folder}.provider.{class_name}',",
        *env_lines,
        '  5. Optional: add sync handler in services/sync_engine.py',
        '  6. Run tests:',
        f'     python manage.py test apps.integrations.providers.{folder}.tests',
        '',
        'Platform endpoints (auto-wired when registered in loader.py):',
        f'  POST /api/v1/{{workspace_id}}/integrations/{key}/connect/',
        f'  POST /api/v1/{{workspace_id}}/integrations/{key}/callback/',
        f'  DELETE /api/v1/integrations/connections/{{connection_id}}/',
        f'  POST /api/v1/integrations/webhooks/{key}/{{workspace_id}}/',
    ]
    return '\n'.join(lines)
