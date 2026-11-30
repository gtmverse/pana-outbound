"""Spam / deliverability risk scoring for sequence email copy."""

from __future__ import annotations

import re
from html import unescape
from typing import Any

# Higher score = more likely to land in spam / look spammy.
# Tuned stricter than a minimal checker (Instantly-style word lists + structure).

_TRIGGER_PHRASES: tuple[tuple[str, int], ...] = (
    (r'\bact\s+now\b', 8),
    (r'\bact\s+today\b', 6),
    (r'\bbuy\s+now\b', 10),
    (r'\bcall\s+now\b', 8),
    (r'\bcash\s+bonus\b', 12),
    (r'\bclick\s+below\b', 6),
    (r'\bclick\s+here\b', 10),
    (r'\bcongratulations\b', 8),
    (r'\bdear\s+friend\b', 10),
    (r'\bdouble\s+your\b', 12),
    (r'\bearn\s+(extra|money|\$)\b', 12),
    (r'\bexclusive\s+deal\b', 8),
    (r'\bfree\s+(money|gift|access|trial)\b', 10),
    (r'\bguarantee[d]?\b', 8),
    (r'\bincrease\s+your\s+sales\b', 8),
    (r'\blimited\s+time\b', 8),
    (r'\bmake\s+money\b', 12),
    (r'\bno\s+obligation\b', 6),
    (r'\bno\s+risk\b', 6),
    (r'\border\s+now\b', 10),
    (r'\brisk[\s-]?free\b', 8),
    (r'\bspecial\s+promotion\b', 8),
    (r"\bthis\s+isn'?t\s+a\s+scam\b", 15),
    (r'\burgent\b', 8),
    (r'\bwinner\b', 10),
    (r'\b100%\s+free\b', 12),
    (r'\b\$\$+\b', 12),
    (r'\bfree!!!+\b', 12),
)

_SHORTENER_RE = re.compile(
    r'https?://(?:bit\.ly|t\.co|goo\.gl|tinyurl\.com|ow\.ly|is\.gd|buff\.ly|cutt\.ly)/',
    re.I,
)
_URL_RE = re.compile(r'https?://[^\s"\'<>]+', re.I)
_HTML_TAG_RE = re.compile(r'<[^>]+>')
_WHITESPACE_RE = re.compile(r'\s+')


def _strip_html(html: str) -> str:
    text = _HTML_TAG_RE.sub(' ', html or '')
    text = unescape(text)
    return _WHITESPACE_RE.sub(' ', text).strip()


def score_email_spam_risk(
    *,
    subject: str = '',
    body_html: str = '',
) -> dict[str, Any]:
    """
    Return a spam-risk assessment for sequence step content.

    score: 0–100 (higher = riskier)
    level: low | medium | high
    """
    subject = subject or ''
    body_html = body_html or ''
    body_text = _strip_html(body_html)
    combined = f'{subject}\n{body_text}'.lower()
    issues: list[dict[str, Any]] = []
    score = 0

    def add(points: int, code: str, message: str) -> None:
        nonlocal score
        score += points
        issues.append({'code': code, 'points': points, 'message': message})

    # Subject structure
    subj = subject.strip()
    if not subj:
        add(15, 'empty_subject', 'Subject line is empty')
    else:
        letters = [c for c in subj if c.isalpha()]
        if letters:
            caps_ratio = sum(1 for c in letters if c.isupper()) / len(letters)
            if caps_ratio >= 0.7 and len(letters) >= 6:
                add(18, 'subject_all_caps', 'Subject is mostly ALL CAPS')
        bangs = subj.count('!')
        if bangs >= 2:
            add(12, 'subject_exclamations', f'Subject has {bangs} exclamation marks')
        elif bangs == 1:
            add(4, 'subject_exclamation', 'Subject contains an exclamation mark')
        if len(subj) > 78:
            add(8, 'subject_too_long', 'Subject is longer than 78 characters')
        if subj.endswith('?'):
            add(3, 'subject_question', 'Question-mark subjects can look promotional')

    # Body structure
    if not body_text:
        add(20, 'empty_body', 'Email body has little or no text')
    else:
        if len(body_text) < 40:
            add(10, 'body_too_short', 'Body text is very short')
        urls = _URL_RE.findall(body_html) or _URL_RE.findall(body_text)
        if len(urls) >= 5:
            add(14, 'too_many_links', f'Body contains {len(urls)} links')
        elif len(urls) >= 3:
            add(8, 'many_links', f'Body contains {len(urls)} links')
        shortener_hits = _SHORTENER_RE.findall(body_html) or _SHORTENER_RE.findall(body_text)
        if shortener_hits:
            add(16, 'url_shortener', 'URL shorteners often trigger spam filters')

        img_count = len(re.findall(r'<img\b', body_html, flags=re.I))
        if img_count and len(body_text) < 80:
            add(12, 'image_heavy', 'Email is image-heavy with little text')

        bangs = body_text.count('!')
        if bangs >= 4:
            add(10, 'body_exclamations', f'Body has {bangs} exclamation marks')

        letters = [c for c in body_text if c.isalpha()]
        if letters:
            caps_ratio = sum(1 for c in letters if c.isupper()) / len(letters)
            if caps_ratio >= 0.45 and len(letters) >= 40:
                add(14, 'body_all_caps', 'Body text uses excessive capital letters')

    # Phrase triggers (cap cumulative phrase points)
    phrase_points = 0
    for pattern, points in _TRIGGER_PHRASES:
        if re.search(pattern, combined, flags=re.I):
            label = pattern.replace(r'\b', '').replace(r'\s+', ' ')[:40]
            add(points, 'trigger_phrase', f'Spammy phrase detected ({label})')
            phrase_points += points
            if phrase_points >= 40:
                break

    # Soft checks that Instantly-like tools surface
    if re.search(r'\b(unsubscribe|opt[\s-]?out)\b', combined, re.I) is None:
        # Sequences inject unsubscribe at send — warn lightly so copy still mentions choice.
        add(4, 'no_unsubscribe_mention', 'Consider mentioning how to unsubscribe')

    score = max(0, min(100, score))
    if score >= 60:
        level = 'high'
    elif score >= 30:
        level = 'medium'
    else:
        level = 'low'

    return {
        'score': score,
        'level': level,
        'issues': issues,
        'summary': _summary_for_level(level, score),
    }


def _summary_for_level(level: str, score: int) -> str:
    if level == 'high':
        return f'High spam risk ({score}/100) — revise before sending'
    if level == 'medium':
        return f'Moderate spam risk ({score}/100) — review flagged phrases'
    return f'Low spam risk ({score}/100)'
