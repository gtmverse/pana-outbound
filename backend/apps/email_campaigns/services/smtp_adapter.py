"""SMTP host/port validation and secure send for workspace mailboxes."""

from __future__ import annotations

import ipaddress
import logging
import re
import smtplib
import socket
from dataclasses import dataclass
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr
from typing import Any

logger = logging.getLogger(__name__)

ALLOWED_SMTP_PORTS = frozenset({25, 465, 587, 2525})
SMTP_CONNECT_TIMEOUT = 15

SMTP_PRESETS: dict[str, dict[str, Any]] = {
    'zoho': {
        'label': 'Zoho Mail',
        'host': 'smtp.zoho.com',
        'port': 587,
        'encryption': 'starttls',
        'imap_host': 'imap.zoho.com',
        'imap_port': 993,
        'imap_encryption': 'ssl',
    },
    'zoho_eu': {
        'label': 'Zoho Mail (EU)',
        'host': 'smtp.zoho.eu',
        'port': 587,
        'encryption': 'starttls',
        'imap_host': 'imap.zoho.eu',
        'imap_port': 993,
        'imap_encryption': 'ssl',
    },
    'custom': {
        'label': 'Other SMTP',
        'host': '',
        'port': 587,
        'encryption': 'starttls',
        'imap_host': '',
        'imap_port': 993,
        'imap_encryption': 'ssl',
    },
}

_EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')


@dataclass
class SmtpSettings:
    host: str
    port: int
    encryption: str  # starttls | ssl | none
    username: str
    password: str
    from_email: str
    display_name: str = ''


class SmtpValidationError(ValueError):
    """Raised when SMTP configuration is unsafe or invalid."""


def _is_blocked_ip(ip: ipaddress._BaseAddress) -> bool:
    return bool(
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_reserved
        or ip.is_multicast
        or ip.is_unspecified
    )


_LOCAL_HOSTS = {'localhost', '127.0.0.1', '::1'}


def _local_dev_host_allowed(normalized: str) -> bool:
    """Local dev only: let mailboxes point at the dev mail server on this machine."""
    from django.conf import settings as dj_settings

    return bool(
        dj_settings.DEBUG
        and getattr(dj_settings, 'SMTP_ALLOW_LOCAL_HOSTS', False)
        and normalized in _LOCAL_HOSTS
    )


def validate_smtp_host(host: str) -> str:
    """Reject empty, localhost, and private/link-local destinations (SSRF guard)."""
    normalized = (host or '').strip().lower().rstrip('.')
    if not normalized:
        raise SmtpValidationError('SMTP host is required')
    if _local_dev_host_allowed(normalized):
        return normalized
    if normalized in {'localhost', '127.0.0.1', '0.0.0.0', '::1'} or normalized.endswith(
        '.localhost'
    ):
        raise SmtpValidationError('SMTP host must not target loopback addresses')

    try:
        ip = ipaddress.ip_address(normalized)
        if _is_blocked_ip(ip):
            raise SmtpValidationError('SMTP host must not target private or reserved addresses')
        return normalized
    except ValueError:
        pass

    try:
        addr_infos = socket.getaddrinfo(normalized, None, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise SmtpValidationError(f'Could not resolve SMTP host: {normalized}') from exc

    if not addr_infos:
        raise SmtpValidationError(f'Could not resolve SMTP host: {normalized}')

    for info in addr_infos:
        raw_ip = info[4][0]
        try:
            ip = ipaddress.ip_address(raw_ip)
        except ValueError:
            continue
        if _is_blocked_ip(ip):
            raise SmtpValidationError(
                'SMTP host resolves to a private or reserved address and is not allowed'
            )
    return normalized


def trust_configured_host(host: str) -> str:
    """
    Light validation for hosts already saved on a mailbox connection.
    Skips DNS (used on send/reply paths so transient DNS issues don't break delivery).
    """
    normalized = (host or '').strip().lower().rstrip('.')
    if not normalized:
        raise SmtpValidationError('Host is required')
    if _local_dev_host_allowed(normalized):
        return normalized
    if normalized in {'localhost', '127.0.0.1', '0.0.0.0', '::1'} or normalized.endswith(
        '.localhost'
    ):
        raise SmtpValidationError('Host must not target loopback addresses')
    try:
        ip = ipaddress.ip_address(normalized)
        if _is_blocked_ip(ip):
            raise SmtpValidationError('Host must not target private or reserved addresses')
    except ValueError:
        pass
    return normalized


def validate_smtp_port(port: Any) -> int:
    try:
        value = int(port)
    except (TypeError, ValueError) as exc:
        raise SmtpValidationError('SMTP port must be an integer') from exc
    if value not in ALLOWED_SMTP_PORTS:
        raise SmtpValidationError(
            f'SMTP port must be one of: {", ".join(str(p) for p in sorted(ALLOWED_SMTP_PORTS))}'
        )
    return value


def validate_smtp_encryption(encryption: str) -> str:
    value = (encryption or 'starttls').strip().lower()
    if value not in {'starttls', 'ssl', 'none'}:
        raise SmtpValidationError('encryption must be starttls, ssl, or none')
    return value


def validate_sender_email(email: str) -> str:
    value = (email or '').strip().lower()
    if not value or not _EMAIL_RE.match(value):
        raise SmtpValidationError('A valid sender email address is required')
    return value


def apply_smtp_preset(preset: str, config: dict[str, Any] | None = None) -> dict[str, Any]:
    key = (preset or 'custom').strip().lower()
    base = dict(SMTP_PRESETS.get(key) or SMTP_PRESETS['custom'])
    incoming = {k: v for k, v in (config or {}).items() if v not in (None, '')}
    merged = {**base, **incoming}
    if key != 'custom':
        if not incoming.get('host'):
            merged['host'] = base['host']
        if not incoming.get('port'):
            merged['port'] = base['port']
        if not incoming.get('encryption'):
            merged['encryption'] = base['encryption']
    merged['preset'] = key if key in SMTP_PRESETS else 'custom'
    return merged


def parse_smtp_payload(
    data: dict[str, Any],
    *,
    require_password: bool = True,
) -> tuple[dict[str, Any], str, str, str]:
    """
    Validate SMTP create/update payload.

    Returns (safe_config_dict, password, display_name, imap_password).
    Passwords are never stored in config. imap_password may be empty (reuse SMTP password).
    """
    from apps.email_campaigns.services.imap_adapter import parse_imap_fields

    preset = (data.get('preset') or data.get('provider_preset') or 'custom').strip().lower()
    merged = apply_smtp_preset(preset, {
        'host': data.get('host'),
        'port': data.get('port'),
        'encryption': data.get('encryption'),
        'username': data.get('username'),
        'from_email': data.get('from_email') or data.get('email_address'),
        'display_name': data.get('display_name') or '',
    })

    host = validate_smtp_host(merged.get('host') or '')
    port = validate_smtp_port(merged.get('port') or 587)
    encryption = validate_smtp_encryption(merged.get('encryption') or 'starttls')
    from_email = validate_sender_email(merged.get('from_email') or '')
    username = (merged.get('username') or from_email).strip()
    if not username:
        raise SmtpValidationError('SMTP username is required')

    password = data.get('password') or data.get('app_password') or ''
    if require_password and not str(password).strip():
        raise SmtpValidationError('App password is required')

    config = {
        'preset': merged.get('preset') or 'custom',
        'host': host,
        'port': port,
        'encryption': encryption,
        'username': username,
        'from_email': from_email,
    }
    imap_config = parse_imap_fields(
        data,
        preset=config['preset'],
        smtp_username=username,
    )
    if imap_config:
        config.update(imap_config)
    else:
        config['imap_enabled'] = False

    display_name = (merged.get('display_name') or '').strip()
    imap_password = str(data.get('imap_password') or '').strip()
    return config, str(password).strip(), display_name, imap_password


def settings_from_connection(connection) -> SmtpSettings:
    config = connection.config or {}
    creds = connection.credentials or {}
    password = creds.get('password') or creds.get('app_password') or ''
    host = trust_configured_host(config.get('host') or '')
    port = validate_smtp_port(config.get('port') or 587)
    encryption = validate_smtp_encryption(config.get('encryption') or 'starttls')
    from_email = validate_sender_email(
        config.get('from_email') or connection.email_address or ''
    )
    username = (config.get('username') or from_email).strip()
    if not password:
        raise SmtpValidationError('SMTP password is not configured')
    return SmtpSettings(
        host=host,
        port=port,
        encryption=encryption,
        username=username,
        password=password,
        from_email=from_email,
        display_name=(connection.display_name or '').strip(),
    )


def build_smtp_message(
    *,
    from_email: str,
    from_name: str,
    to_email: str,
    subject: str,
    html: str,
    text: str | None = None,
    extra_headers: dict | None = None,
) -> MIMEMultipart:
    msg = MIMEMultipart('alternative')
    msg['Subject'] = subject
    msg['From'] = formataddr((from_name, from_email)) if from_name else from_email
    msg['To'] = to_email
    for key, value in (extra_headers or {}).items():
        if key and value and key not in msg:
            msg[key] = value
    if text:
        msg.attach(MIMEText(text, 'plain', 'utf-8'))
    msg.attach(MIMEText(html or text or '', 'html', 'utf-8'))
    return msg


def send_smtp_message(settings: SmtpSettings, message: MIMEMultipart) -> str:
    """Send via per-connection SMTP settings (not Django EMAIL_*)."""
    recipients = [message['To']]
    raw = message.as_string()

    if settings.encryption == 'ssl':
        with smtplib.SMTP_SSL(
            settings.host,
            settings.port,
            timeout=SMTP_CONNECT_TIMEOUT,
        ) as server:
            server.login(settings.username, settings.password)
            server.sendmail(settings.from_email, recipients, raw)
    else:
        with smtplib.SMTP(
            settings.host,
            settings.port,
            timeout=SMTP_CONNECT_TIMEOUT,
        ) as server:
            server.ehlo()
            if settings.encryption == 'starttls':
                server.starttls()
                server.ehlo()
            server.login(settings.username, settings.password)
            server.sendmail(settings.from_email, recipients, raw)

    return f'smtp:{settings.host}:{settings.port}'


def test_smtp_connection(settings: SmtpSettings) -> None:
    """Authenticate against the SMTP server without sending mail."""
    if settings.encryption == 'ssl':
        with smtplib.SMTP_SSL(
            settings.host,
            settings.port,
            timeout=SMTP_CONNECT_TIMEOUT,
        ) as server:
            server.login(settings.username, settings.password)
    else:
        with smtplib.SMTP(
            settings.host,
            settings.port,
            timeout=SMTP_CONNECT_TIMEOUT,
        ) as server:
            server.ehlo()
            if settings.encryption == 'starttls':
                server.starttls()
                server.ehlo()
            server.login(settings.username, settings.password)
