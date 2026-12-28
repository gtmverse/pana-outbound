"""Email open/click tracking helpers."""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import time
from html import unescape
from urllib.parse import quote, unquote, urlparse

from django.conf import settings
from django.utils import timezone

from apps.email_campaigns.models import EmailUnsubscribe, UnsubscribeSource

logger = logging.getLogger(__name__)

# Unsubscribe tokens expire after 2 years (long-lived links in old emails).
_UNSUB_MAX_AGE_SECONDS = 86400 * 365 * 2


def _api_base_url() -> str:
    """Absolute API origin for links embedded in outbound email."""
    base = (getattr(settings, 'API_BASE_URL', '') or '').strip().rstrip('/')
    if base:
        return base
    logger.error(
        'API_BASE_URL is unset; email tracking/unsubscribe links will be relative '
        'and will not work in email clients. Set API_BASE_URL to your public API origin.'
    )
    return ''


def _absolute_api_url(path: str) -> str:
    """Join API base + path; path must start with /."""
    base = _api_base_url()
    if not path.startswith('/'):
        path = f'/{path}'
    if base:
        return f'{base}{path}'
    return path


def generate_tracking_token() -> str:
    import secrets

    return secrets.token_urlsafe(24)


def _unsub_signing_key() -> bytes:
    raw = (
        getattr(settings, 'EMAIL_UNSUBSCRIBE_SIGNING_KEY', None)
        or getattr(settings, 'SECRET_KEY', '')
        or ''
    )
    return str(raw).encode('utf-8')


def build_unsubscribe_token(workspace_id, email: str) -> str:
    """HMAC token bound to workspace + email (and issued-at)."""
    from apps.email_campaigns.models import EmailUnsubscribe

    normalized = EmailUnsubscribe.normalize_email(email) or ''
    ts = str(int(time.time()))
    payload = f'{workspace_id}:{normalized}:{ts}'
    sig = hmac.new(
        _unsub_signing_key(),
        payload.encode('utf-8'),
        hashlib.sha256,
    ).hexdigest()
    return f'{ts}.{sig}'


def verify_unsubscribe_token(workspace_id, email: str, token: str) -> bool:
    """Return True if token is a valid HMAC for this workspace + email."""
    from apps.email_campaigns.models import EmailUnsubscribe

    if not token or '.' not in token:
        return False
    ts_str, _, sig = token.partition('.')
    if not ts_str or not sig:
        return False
    try:
        issued = int(ts_str)
    except ValueError:
        return False
    if abs(time.time() - issued) > _UNSUB_MAX_AGE_SECONDS:
        return False
    normalized = EmailUnsubscribe.normalize_email(email) or ''
    payload = f'{workspace_id}:{normalized}:{ts_str}'
    expected = hmac.new(
        _unsub_signing_key(),
        payload.encode('utf-8'),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, sig)


def build_unsubscribe_url(workspace_id, email: str, tracking_token: str = '') -> str:
    """
    Build absolute unsubscribe URL.

    The path token is always an HMAC bound to workspace + email. The send's
    ``tracking_token`` rides along as ``t`` only to say which email (segment,
    step) the person unsubscribed from; it grants nothing on its own.
    """
    token = build_unsubscribe_token(workspace_id, email)
    path = f'/api/v1/unsubscribe/{workspace_id}/{token}/'
    url = _absolute_api_url(path)
    params = []
    if email:
        params.append(f'email={quote(str(email), safe="@.+-_")}')
    if tracking_token:
        params.append(f't={quote(str(tracking_token), safe="")}')
    return f'{url}?{"&".join(params)}' if params else url


def list_unsubscribe_headers(unsubscribe_url: str) -> dict[str, str]:
    """RFC 2369 / 8058 headers for one-click unsubscribe."""
    url = (unsubscribe_url or '').strip()
    if not url:
        return {}
    return {
        'List-Unsubscribe': f'<{url}>',
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    }


def render_unsubscribe_html(*, success: bool, message: str) -> str:
    title = 'Unsubscribed' if success else 'Unsubscribe'
    tone = '#059669' if success else '#b45309'
    safe_message = (message or '').replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{title}</title>
</head>
<body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;background:#f9fafb;color:#111827;">
  <div style="max-width:480px;margin:64px auto;padding:32px;background:#fff;border:1px solid #e5e7eb;border-radius:12px;">
    <h1 style="margin:0 0 12px;font-size:22px;color:{tone};">{title}</h1>
    <p style="margin:0;line-height:1.5;color:#374151;">{safe_message}</p>
  </div>
</body>
</html>'''


def append_unsubscribe_footer(html: str, unsubscribe_url: str) -> str:
    footer = (
        '<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;'
        'font-size:12px;color:#6b7280;text-align:center;">'
        f'<a href="{unsubscribe_url}" style="color:#6b7280;">Unsubscribe</a>'
        ' from these emails.</div>'
    )
    if '</body>' in (html or '').lower():
        return html.replace('</body>', f'{footer}</body>')
    return (html or '') + footer


def append_test_unsubscribe_footer(html: str) -> str:
    """Non-clickable footer for sequence test sends (no real unsubscribe token)."""
    footer = (
        '<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;'
        'font-size:12px;color:#6b7280;text-align:center;">'
        'Test email — unsubscribe link is inactive.</div>'
    )
    if '</body>' in (html or '').lower():
        return html.replace('</body>', f'{footer}</body>')
    return (html or '') + footer


def is_unsubscribed(workspace_id, email: str) -> bool:
    normalized = EmailUnsubscribe.normalize_email(email)
    if not normalized:
        return False
    return EmailUnsubscribe.objects.filter(
        workspace_id=workspace_id,
        email=normalized,
    ).exists()


def stop_enrollments_for_unsubscribe(workspace_id, email: str) -> int:
    """Mark active sequence enrollments as unsubscribed for this email."""
    from apps.email_campaigns.models import EnrollmentStatus, SequenceEnrollment

    normalized = EmailUnsubscribe.normalize_email(email)
    if not normalized:
        return 0
    return SequenceEnrollment.objects.filter(
        sequence__workspace_id=workspace_id,
        status=EnrollmentStatus.ACTIVE,
        lead__email__iexact=normalized,
    ).update(status=EnrollmentStatus.UNSUBSCRIBED, next_send_at=None)


def _unsubscribed_from(workspace_id, email: str, tracking_token: str = ''):
    """The email this person unsubscribed from: the one whose link they
    clicked, else the last one we sent them. None when we never emailed them."""
    from apps.email_campaigns.models import EmailSendLog, SendLogStatus

    logs = EmailSendLog.objects.filter(workspace_id=workspace_id, recipient_email__iexact=email)
    if tracking_token:
        log = logs.filter(tracking_token=tracking_token).first()
        if log:
            return log
    return logs.filter(status=SendLogStatus.SENT).order_by('-sent_at', '-created_at').first()


def record_unsubscribe(
    workspace_id,
    email: str,
    source: str = UnsubscribeSource.LINK,
    *,
    tracking_token: str = '',
) -> bool:
    """Put this email on the workspace's unsubscribe list, note which email
    it came from, and stop every sequence still emailing them."""
    normalized = EmailUnsubscribe.normalize_email(email)
    if not normalized:
        return False
    log = _unsubscribed_from(workspace_id, normalized, tracking_token)
    if log and not log.unsubscribed_at:
        log.unsubscribed_at = timezone.now()
        log.save(update_fields=['unsubscribed_at'])
    obj, created = EmailUnsubscribe.objects.get_or_create(
        workspace_id=workspace_id,
        email=normalized,
        defaults={'source': source, 'send_log': log},
    )
    if not created and log and not obj.send_log_id:
        obj.send_log = log
        obj.save(update_fields=['send_log'])
    stop_enrollments_for_unsubscribe(workspace_id, normalized)
    return created


# ------------------------------------------------------------ do not contact


def email_domain(email: str) -> str:
    return (email or '').strip().lower().rpartition('@')[2].strip('.')


def domain_suffixes(domain: str) -> list[str]:
    """mail.eu.acme.com -> [mail.eu.acme.com, eu.acme.com, acme.com]: an
    excluded acme.com also covers its subdomains."""
    parts = [p for p in (domain or '').lower().strip('.').split('.') if p]
    return ['.'.join(parts[i:]) for i in range(len(parts) - 1)]


def is_excluded(workspace_id, email: str = '', *, domain: str = '') -> bool:
    """True when this email, or its company's domain, is on the workspace's
    do-not-contact list."""
    from django.db.models import Q

    from apps.email_campaigns.models import EmailExclusion, ExclusionKind

    normalized = EmailUnsubscribe.normalize_email(email)
    domains = set(domain_suffixes(email_domain(normalized))) if normalized else set()
    domains.update(domain_suffixes(domain))
    if not normalized and not domains:
        return False
    match = Q(kind=ExclusionKind.DOMAIN, value__in=domains) if domains else Q(pk__in=[])
    if normalized:
        match |= Q(kind=ExclusionKind.EMAIL, value=normalized)
    return EmailExclusion.objects.filter(match, workspace_id=workspace_id).exists()


def suppression_reason(workspace_id, email: str) -> str:
    """'unsubscribed', 'excluded' or '' when we may email this person."""
    if is_unsubscribed(workspace_id, email):
        return 'unsubscribed'
    if is_excluded(workspace_id, email):
        return 'excluded'
    return ''


def append_tracking_pixel(html: str, tracking_url: str) -> str:
    pixel = (
        f'<img src="{tracking_url}" width="1" height="1" alt="" '
        'style="display:none;width:1px;height:1px;border:0;" />'
    )
    if '</body>' in (html or '').lower():
        return html.replace('</body>', f'{pixel}</body>')
    return (html or '') + pixel


def build_tracking_pixel_url(tracking_token: str) -> str:
    path = f'/api/v1/email-tracking/open/{tracking_token}/'
    return _absolute_api_url(path)


def build_tracking_click_url(tracking_token: str, target_url: str) -> str:
    path = f'/api/v1/email-tracking/click/{tracking_token}/'
    url = _absolute_api_url(path)
    return f'{url}?url={quote(target_url, safe="")}'


_HREF_RE = re.compile(
    r'''href\s*=\s*(?P<q>["'])(?P<url>.*?)(?P=q)''',
    re.IGNORECASE | re.DOTALL,
)


def _should_wrap_url(url: str, *, unsubscribe_url: str = '') -> bool:
    raw = (url or '').strip()
    if not raw:
        return False
    lower = raw.lower()
    if lower.startswith(('#', 'mailto:', 'tel:', 'sms:', 'javascript:')):
        return False
    if 'email-tracking/click/' in lower or 'email-tracking/open/' in lower:
        return False
    if unsubscribe_url and raw.split('?')[0] == unsubscribe_url.split('?')[0]:
        return False
    if lower.startswith('http://') or lower.startswith('https://'):
        return True
    return False


def wrap_tracked_links(
    html: str,
    tracking_token: str,
    *,
    unsubscribe_url: str = '',
) -> str:
    """Rewrite http(s) hrefs to go through the click tracker."""
    if not html or not tracking_token:
        return html or ''

    def repl(match: re.Match) -> str:
        quote_char = match.group('q')
        url = unescape(match.group('url').strip())
        if not _should_wrap_url(url, unsubscribe_url=unsubscribe_url):
            return match.group(0)
        tracked = build_tracking_click_url(tracking_token, url)
        return f'href={quote_char}{tracked}{quote_char}'

    return _HREF_RE.sub(repl, html)


def sanitize_click_redirect(target: str) -> str | None:
    """Return a safe http(s) URL or None."""
    if not target:
        return None
    try:
        url = unquote(target).strip()
    except Exception:
        return None
    parsed = urlparse(url)
    if parsed.scheme not in ('http', 'https'):
        return None
    if not parsed.netloc:
        return None
    return url


def mark_opened(tracking_token: str) -> bool:
    from apps.email_campaigns.models import EmailCampaign, EmailSendLog
    from django.db.models import F

    if not tracking_token:
        return False
    log = EmailSendLog.objects.filter(
        tracking_token=tracking_token,
        opened_at__isnull=True,
    ).select_related('campaign').first()
    if not log:
        return False

    log.opened_at = timezone.now()
    log.save(update_fields=['opened_at'])
    if log.campaign_id:
        EmailCampaign.objects.filter(pk=log.campaign_id).update(
            opened_count=F('opened_count') + 1,
        )
    return True


def mark_clicked(tracking_token: str) -> bool:
    from apps.email_campaigns.models import EmailCampaign, EmailSendLog
    from django.db.models import F

    if not tracking_token:
        return False
    log = EmailSendLog.objects.filter(
        tracking_token=tracking_token,
        clicked_at__isnull=True,
    ).select_related('campaign').first()
    if not log:
        return False

    log.clicked_at = timezone.now()
    log.save(update_fields=['clicked_at'])
    if log.campaign_id:
        EmailCampaign.objects.filter(pk=log.campaign_id).update(
            clicked_count=F('clicked_count') + 1,
        )
    return True
