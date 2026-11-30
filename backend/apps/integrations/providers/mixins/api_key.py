"""API-key connector mixin for providers like Knowlarity."""

from __future__ import annotations

from typing import Any

from apps.integrations.credentials import CredentialVault
from apps.integrations.providers.base import BaseConnector


class ApiKeyConnector(BaseConnector):
    """Validate connect payload against manifest config_schema and return credentials dict."""

    credential_fields: tuple[str, ...] = ()

    def validate_connect_body(self, body: dict) -> dict[str, Any]:
        schema = self.definition.config_schema or {}
        required = schema.get('required', [])
        properties = schema.get('properties', {})

        missing = [field for field in required if not (body.get(field) or '').strip()]
        if missing:
            raise ValueError(f'Missing required fields: {", ".join(missing)}')

        credentials = {}
        for field in self.credential_fields:
            value = (body.get(field) or '').strip()
            if value:
                credentials[field] = value

        config = {}
        for key in properties:
            if key in credentials or key in required:
                continue
            if key in body and body[key] is not None:
                config[key] = body[key]

        CredentialVault.validate_size(credentials)
        return {'credentials': credentials, 'config': config}

    def authorize_url(self, connection, redirect_uri: str) -> str:
        raise NotImplementedError('API key providers do not use OAuth authorize URLs')

    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        raise NotImplementedError('API key providers do not exchange OAuth codes')
