import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from apps.developers.models import WorkspaceAccessToken


def _pepper() -> str:
    return getattr(settings, 'SECRET_KEY', 'dev-pepper')


def hash_access_token(raw_token: str) -> str:
    material = f'{_pepper()}:{raw_token}'.encode('utf-8')
    return hashlib.sha256(material).hexdigest()


def generate_access_token() -> str:
    return f'pat_{secrets.token_hex(24)}'


def create_workspace_access_token(*, workspace, created_by, name: str):
    raw_token = generate_access_token()
    prefix = raw_token[:12]
    expires_at = timezone.now() + timedelta(
        days=getattr(settings, 'WORKSPACE_PAT_EXPIRY_DAYS', 90)
    )
    record = WorkspaceAccessToken.objects.create(
        workspace=workspace,
        created_by=created_by,
        name=name.strip(),
        token_prefix=prefix,
        token_hash=hash_access_token(raw_token),
        expires_at=expires_at,
    )
    return record, raw_token


def lookup_access_token(raw_token: str):
    if not raw_token or not raw_token.startswith('pat_'):
        return None
    token_hash = hash_access_token(raw_token)
    token = (
        WorkspaceAccessToken.objects.filter(
            token_hash=token_hash,
            is_active=True,
        )
        .select_related('workspace', 'created_by')
        .first()
    )
    if not token:
        return None
    if token.expires_at and token.expires_at <= timezone.now():
        return None
    return token


def touch_access_token(token: WorkspaceAccessToken):
    WorkspaceAccessToken.objects.filter(pk=token.pk).update(
        last_used_at=timezone.now(),
    )
