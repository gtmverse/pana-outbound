"""Chili Piper connector — API key, Connection-only."""

from __future__ import annotations

from typing import Any

from apps.integrations.providers.mixins.api_key import ApiKeyConnector
from apps.integrations.providers.registry import ConnectorDefinition, get_registry
from apps.integrations.services import chili_piper_service
from apps.integrations.services.chili_piper_client import (
    ChiliPiperAuthError,
    ChiliPiperError,
    ChiliPiperPermissionError,
)


class ChiliPiperConnector(ApiKeyConnector):
    credential_fields = ('api_key',)

    @classmethod
    def _default_definition(cls) -> ConnectorDefinition:
        return get_registry().require('chili-piper')

    def connect(self, workspace, user, body: dict, *, webhook_url: str = '') -> dict[str, Any]:
        parsed = self.validate_connect_body(body)
        api_key = parsed['credentials']['api_key']
        try:
            connection, warnings = chili_piper_service.connect(workspace, user, api_key)
        except ChiliPiperAuthError:
            raise ValueError('Chili Piper rejected this API key. Check it and try again.')
        except ChiliPiperPermissionError:
            raise ValueError(
                'This Chili Piper API key is not allowed to call the health check (api.ping). '
                'Ask your Chili Piper admin for a key with the required permissions.'
            )
        except ChiliPiperError as exc:
            raise ValueError(f'Could not reach Chili Piper: {exc.message}')

        return {
            'message': 'Chili Piper connected',
            'connection_id': str(connection.id),
            'status': connection.status,
            'key_last4': connection.config.get('key_last4', ''),
            'routers': chili_piper_service.cached_routers(connection),
            'data_fields_count': len(connection.config.get('data_fields') or []),
            'warnings': warnings,
        }

    def disconnect(self, connection) -> None:
        chili_piper_service.disconnect(connection)
