"""Normalize public form submission attribution payloads."""

from __future__ import annotations

from django.utils import timezone

ATTRIBUTION_STRING_KEYS = frozenset(
    {
        'utm_source',
        'utm_medium',
        'utm_campaign',
        'utm_term',
        'utm_content',
        'utm_id',
        'utm_creative_format',
        'utm_marketing_tactic',
        'referrer',
        'landing_url',
        'embed_source',
        # QR → form activity attribution (appended by QR redirect)
        'qr_slug',
        'activation_id',
    }
)
MAX_ATTRIBUTION_STR = 2048


def normalize_submission_attribution(raw, *, is_embed: bool | None = None) -> dict:
    """Return a whitelisted, size-limited attribution dict."""
    if not isinstance(raw, dict):
        raw = {}

    out: dict = {}
    for key in ATTRIBUTION_STRING_KEYS:
        val = raw.get(key)
        if val in (None, ''):
            continue
        s = str(val).strip()
        if s:
            out[key] = s[:MAX_ATTRIBUTION_STR]

    embed_flag = raw.get('is_embed') if is_embed is None else is_embed
    if embed_flag is not None:
        out['is_embed'] = bool(embed_flag)

    out['captured_at'] = timezone.now().isoformat()
    return out
