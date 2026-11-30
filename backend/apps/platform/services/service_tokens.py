"""Hashed svc_ tokens for the research agent. The raw value is shown once."""

from __future__ import annotations

import ipaddress
import secrets
from datetime import datetime, timedelta, timezone as dt_timezone

from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from apps.developers.services.tokens import hash_access_token
from apps.platform.models.agent import ServiceToken

ALLOWED_SCOPES = ("directory:ingest", "directory:read")


class ServicePrincipal:
    """Authenticated machine identity. Not a user and not a platform admin."""

    is_authenticated = True
    is_anonymous = False
    is_service = True
    is_active = True
    is_staff = False
    is_superuser = False
    pk = None
    id = None

    def __init__(self, token: ServiceToken):
        self.token = token
        self.username = f"service:{token.token_prefix}"

    def __str__(self):
        return self.username


def generate_service_token() -> str:
    return f"svc_{secrets.token_hex(24)}"


def create_service_token(
    *,
    name: str,
    scopes: list[str],
    created_by,
    allowed_ips: list[str] | None = None,
    expires_at: datetime | None = None,
) -> tuple[ServiceToken, str]:
    cleaned_scopes = []
    for scope in scopes or []:
        code = (scope or "").strip()
        if code in ALLOWED_SCOPES and code not in cleaned_scopes:
            cleaned_scopes.append(code)
    if not cleaned_scopes:
        raise ValueError("At least one scope is required.")
    cleaned_ips = []
    for raw_ip in allowed_ips or []:
        text = str(raw_ip or "").strip()
        if not text:
            continue
        try:
            if "/" in text:
                ipaddress.ip_network(text, strict=False)
            else:
                ipaddress.ip_address(text)
        except ValueError as exc:
            raise ValueError(f"Invalid IP or CIDR: {text}") from exc
        cleaned_ips.append(text)
    if expires_at is None:
        days = int(getattr(settings, "SERVICE_TOKEN_EXPIRY_DAYS", 90) or 90)
        expires_at = timezone.now() + timedelta(days=days)
    raw = generate_service_token()
    record = ServiceToken.objects.create(
        name=(name or "").strip()[:120] or "Service token",
        token_prefix=raw[:12],
        token_hash=hash_access_token(raw),
        scopes=cleaned_scopes,
        allowed_ips=cleaned_ips[:20],
        expires_at=expires_at,
        created_by=created_by if getattr(created_by, "is_authenticated", False) and not getattr(created_by, "is_service", False) else None,
    )
    return record, raw


def ip_allowed(address: str, allowed: list[str]) -> bool:
    if not allowed:
        return True
    try:
        parsed = ipaddress.ip_address(address)
    except ValueError:
        return False
    for item in allowed:
        try:
            if "/" in item:
                if parsed in ipaddress.ip_network(item, strict=False):
                    return True
            elif parsed == ipaddress.ip_address(item):
                return True
        except ValueError:
            continue
    return False


def lookup_service_token(raw_token: str) -> ServiceToken | None:
    if not raw_token or not raw_token.startswith("svc_"):
        return None
    token = ServiceToken.objects.filter(token_hash=hash_access_token(raw_token), revoked=False).first()
    if token is None:
        return None
    if token.expires_at and token.expires_at <= timezone.now():
        return None
    return token


def parse_expires_at(value) -> datetime | None:
    """Accept a date or datetime. A bare date expires at 23:59:59 UTC that day."""
    if not value:
        return None
    if isinstance(value, datetime):
        parsed = value
    else:
        text = str(value).strip()
        parsed = None
        if "T" not in text and " " not in text:
            day = parse_date(text)
            if day is None:
                raise ValueError("expires_at must be a future date.")
            parsed = datetime(day.year, day.month, day.day, 23, 59, 59, tzinfo=dt_timezone.utc)
        else:
            parsed = parse_datetime(text)
            if parsed is None:
                raise ValueError("expires_at must be a future date.")
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, dt_timezone.utc)
    if parsed <= timezone.now():
        raise ValueError("expires_at must be a future date.")
    return parsed


def token_public_dict(token: ServiceToken, *, raw: str | None = None) -> dict:
    payload = {
        "id": str(token.id),
        "name": token.name,
        "token_prefix": token.token_prefix,
        "scopes": token.scopes or [],
        "allowed_ips": token.allowed_ips or [],
        "expires_at": token.expires_at.isoformat() if token.expires_at else None,
        "last_used_at": token.last_used_at.isoformat() if token.last_used_at else None,
        "revoked": token.revoked,
        "created_at": token.created_at.isoformat() if token.created_at else None,
    }
    if raw:
        payload["token"] = raw
    return payload
