"""Base connector contract — implemented once per provider plugin."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Iterable

from apps.integrations.models.connection import Connection
from apps.integrations.providers.registry import ConnectorDefinition


class BaseConnector(ABC):
    """Abstract integration connector. Subclass per provider in providers/{key}/."""

    definition: ConnectorDefinition

    def __init__(self, definition: ConnectorDefinition | None = None) -> None:
        self.definition = definition or self._default_definition()

    @classmethod
    @abstractmethod
    def _default_definition(cls) -> ConnectorDefinition:
        raise NotImplementedError

    @abstractmethod
    def authorize_url(self, connection: Connection | None, redirect_uri: str) -> str:
        raise NotImplementedError

    @abstractmethod
    def exchange_code(self, code: str, redirect_uri: str) -> dict[str, Any]:
        """Return credentials dict to store on Connection."""
        raise NotImplementedError

    def refresh(self, connection: Connection) -> dict[str, Any]:
        raise NotImplementedError(f'{self.definition.key} does not support token refresh')

    def disconnect(self, connection: Connection) -> None:
        """Revoke remote tokens if applicable; caller sets status=disconnected."""
        return None

    def verify_webhook(self, request, connection: Connection | None) -> bool:
        return False

    def handle_webhook(self, connection: Connection, payload: Any) -> None:
        raise NotImplementedError(f'{self.definition.key} does not handle webhooks')

    def fetch(self, connection: Connection, since=None) -> Iterable[dict]:
        return []

    def push(self, connection: Connection, record: dict) -> None:
        raise NotImplementedError(f'{self.definition.key} does not support push')

    def normalize(self, raw: dict) -> dict:
        """Map provider record to canonical lead fields."""
        return raw
