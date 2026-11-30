"""Single Fernet encrypt/decrypt path for integration credentials."""

from __future__ import annotations

import json
import logging

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


MAX_CREDENTIALS_JSON_BYTES = 16 * 1024
logger = logging.getLogger(__name__)


class CredentialDecryptError(Exception):
    """Raised when Fernet cannot decrypt a credentials blob (wrong/rotated key)."""


class CredentialVault:
    """Encrypt and decrypt integration credential dicts as one Fernet blob."""

    @classmethod
    def _fernet(cls) -> Fernet | MultiFernet:
        primary = settings.FERNET_KEY
        if isinstance(primary, str):
            primary = primary.encode()
        fernets = [Fernet(primary)]

        # Optional previous key(s) for rotation — decrypt tries all, encrypt uses primary.
        previous = getattr(settings, 'FERNET_KEY_PREVIOUS', '') or ''
        if isinstance(previous, bytes):
            previous = previous.decode()
        for part in str(previous).split(','):
            key = part.strip()
            if not key:
                continue
            fernets.append(Fernet(key.encode() if isinstance(key, str) else key))

        if len(fernets) == 1:
            return fernets[0]
        return MultiFernet(fernets)

    @classmethod
    def validate_size(cls, data: dict) -> None:
        raw = json.dumps(data, separators=(',', ':')).encode('utf-8')
        if len(raw) > MAX_CREDENTIALS_JSON_BYTES:
            raise ValidationError(
                f'Credentials payload exceeds {MAX_CREDENTIALS_JSON_BYTES} bytes'
            )

    @classmethod
    def encrypt_json(cls, data: dict) -> str:
        if not isinstance(data, dict):
            raise TypeError('Credentials must be a dict')
        cls.validate_size(data)
        raw = json.dumps(data, separators=(',', ':')).encode('utf-8')
        return cls._fernet().encrypt(raw).decode()

    @classmethod
    def decrypt_json(cls, encrypted: str, *, raise_on_error: bool = True) -> dict:
        if not encrypted:
            return {}
        try:
            raw = cls._fernet().decrypt(encrypted.encode()).decode('utf-8')
            return json.loads(raw)
        except InvalidToken as exc:
            logger.error(
                'Credential decrypt failed (InvalidToken). '
                'FERNET_KEY may have been rotated without FERNET_KEY_PREVIOUS. '
                'Affected secrets must be reconnected if the old key is unavailable.'
            )
            if raise_on_error:
                raise CredentialDecryptError(
                    'Stored credentials could not be decrypted. '
                    'Restore the original FERNET_KEY, set FERNET_KEY_PREVIOUS, '
                    'or reconnect this integration.'
                ) from exc
            return {}


class EncryptedJSONField(models.TextField):
    """Stores a JSON dict as a single Fernet-encrypted text blob."""

    def __init__(self, *args, **kwargs):
        kwargs.setdefault('default', dict)
        super().__init__(*args, **kwargs)

    def deconstruct(self):
        name, path, args, kwargs = super().deconstruct()
        if kwargs.get('default') == dict:
            del kwargs['default']
        return name, path, args, kwargs

    def from_db_value(self, value, expression, connection):
        if value in (None, ''):
            return {}
        # Never crash queryset evaluation (e.g. mailbox list) on a bad key.
        return CredentialVault.decrypt_json(value, raise_on_error=False)

    def to_python(self, value):
        if value in (None, ''):
            return {}
        if isinstance(value, dict):
            return value
        return CredentialVault.decrypt_json(value, raise_on_error=False)

    def get_prep_value(self, value):
        if value is None:
            value = {}
        if not isinstance(value, dict):
            raise TypeError('EncryptedJSONField requires a dict value')
        return CredentialVault.encrypt_json(value)

    def value_to_string(self, obj):
        value = self.value_from_object(obj)
        return self.get_prep_value(value)
