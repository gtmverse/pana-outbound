"""Connector registry — loads provider manifests at startup (lazy singleton)."""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass, field, replace
from functools import lru_cache
from pathlib import Path
from typing import Any

from django.conf import settings

logger = logging.getLogger(__name__)

PROVIDERS_DIR = Path(__file__).resolve().parent


@dataclass(frozen=True)
class ConnectorDefinition:
    key: str
    name: str
    category: str
    logo_url: str
    auth_type: str
    tier: int
    cardinality: str
    capabilities: tuple[str, ...]
    config_schema: dict[str, Any]
    oauth: dict[str, Any] | None = None
    enabled: bool = True
    coming_soon: bool = False
    manifest_path: str = field(default='', compare=False, repr=False)

    def to_catalog_dict(self) -> dict[str, Any]:
        return {
            'key': self.key,
            'name': self.name,
            'category': self.category,
            'logo_url': self.logo_url,
            'auth_type': self.auth_type,
            'tier': self.tier,
            'cardinality': self.cardinality,
            'capabilities': list(self.capabilities),
            'config_schema': self.config_schema,
            'oauth': self.oauth,
            'enabled': self.enabled,
            'coming_soon': self.coming_soon,
        }


def _parse_manifest(path: Path) -> ConnectorDefinition:
    data = json.loads(path.read_text(encoding='utf-8'))
    return ConnectorDefinition(
        key=data['key'],
        name=data['name'],
        category=data['category'],
        logo_url=data.get('logo_url', ''),
        auth_type=data['auth_type'],
        tier=int(data.get('tier', 1)),
        cardinality=data.get('cardinality', 'one_per_workspace'),
        capabilities=tuple(data.get('capabilities', [])),
        config_schema=data.get('config_schema', {'type': 'object', 'properties': {}}),
        oauth=data.get('oauth'),
        enabled=bool(data.get('enabled', True)),
        coming_soon=bool(data.get('coming_soon', False)),
        manifest_path=str(path),
    )


def _enabled_integration_keys() -> set[str] | None:
    raw = getattr(settings, 'ENABLED_INTEGRATIONS', '') or ''
    if not raw:
        return None
    return {part.strip() for part in raw.split(',') if part.strip()}


class ConnectorRegistry:
    """In-memory catalog of integration providers discovered from manifest files."""

    def __init__(self) -> None:
        self._definitions: dict[str, ConnectorDefinition] = {}
        self._version: str = ''
        self._load()

    def _load(self) -> None:
        definitions: dict[str, ConnectorDefinition] = {}
        manifest_hashes: list[str] = []
        allowed = _enabled_integration_keys()

        for manifest_path in sorted(PROVIDERS_DIR.glob('*/manifest.json')):
            try:
                definition = _parse_manifest(manifest_path)
            except (json.JSONDecodeError, KeyError, TypeError) as exc:
                logger.error('Invalid integration manifest %s: %s', manifest_path, exc)
                continue

            if allowed is not None and definition.key not in allowed:
                definition = replace(definition, enabled=False)

            if definition.key in definitions:
                logger.warning('Duplicate integration key %s — skipping %s', definition.key, manifest_path)
                continue

            definitions[definition.key] = definition
            manifest_hashes.append(f'{definition.key}:{manifest_path.stat().st_mtime_ns}')

        self._definitions = definitions
        self._version = hashlib.sha256('|'.join(manifest_hashes).encode()).hexdigest()[:16]

    @property
    def version(self) -> str:
        return self._version

    def get(self, key: str) -> ConnectorDefinition | None:
        return self._definitions.get(key)

    def require(self, key: str) -> ConnectorDefinition:
        definition = self.get(key)
        if definition is None:
            raise KeyError(f'Unknown integration provider: {key}')
        return definition

    def list_all(self, *, include_disabled: bool = True) -> list[ConnectorDefinition]:
        items = list(self._definitions.values())
        if not include_disabled:
            items = [d for d in items if d.enabled]
        return sorted(items, key=lambda d: d.name.lower())

    def catalog(self) -> dict[str, Any]:
        return {
            'version': self._version,
            'providers': [d.to_catalog_dict() for d in self.list_all()],
        }


@lru_cache(maxsize=1)
def get_registry() -> ConnectorRegistry:
    return ConnectorRegistry()
