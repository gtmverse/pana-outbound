"""
Post-OCR person vs company disambiguation for business cards.

Fixes common swaps (brand or UI chrome in display_name, person in company)
and fills company from work-email / website domains when the model left it empty.
"""

from __future__ import annotations

import re
from urllib.parse import urlparse

from common.email_domain import extract_domain, is_consumer_or_disposable_domain

# Multi-part public suffixes we strip when turning a host into a brand slug.
_MULTI_TLDS = frozenset(
    {
        'co.in',
        'com.au',
        'co.uk',
        'org.uk',
        'ac.in',
        'gov.in',
        'net.in',
        'co.nz',
        'com.br',
        'co.za',
        'com.sg',
        'com.hk',
        'co.jp',
    }
)

# Tokens that strongly indicate an organization / brand line (not a person).
_ORG_TOKENS = frozenset(
    {
        'inc',
        'ltd',
        'llc',
        'llp',
        'corp',
        'corporation',
        'company',
        'co',
        'gmbh',
        'ag',
        'pty',
        'pvt',
        'private',
        'limited',
        'bank',
        'group',
        'holdings',
        'industries',
        'industry',
        'solutions',
        'technologies',
        'technology',
        'tech',
        'systems',
        'services',
        'service',
        'associates',
        'enterprises',
        'enterprise',
        'partners',
        'partner',
        'consulting',
        'consultancy',
        'international',
        'global',
        'motors',
        'hospital',
        'hospitals',
        'university',
        'college',
        'institute',
        'foundation',
        'ministry',
        'department',
        'govt',
        'government',
        'plc',
        'sa',
        'sas',
        'bv',
        'nv',
        'oy',
        'ab',
    }
)

_ORG_PHRASE_RE = re.compile(
    r'\b('
    r'pvt\.?\s*ltd\.?|private\s+limited|limited\s+liability|'
    r'co\.?\s*ltd\.?|inc\.?|llc\.?|llp\.?'
    r')\b',
    re.IGNORECASE,
)

# Digital-card CTA labels OCR often mistakes for a person name (2–4 words, no org tokens).
_UI_CHROME_PHRASES = frozenset(
    {
        'save contact',
        'save contacts',
        'add contact',
        'add contacts',
        'add to contact',
        'add to contacts',
        'save to contact',
        'save to contacts',
        'download vcard',
        'download vcf',
        'save vcard',
        'tap to save',
        'click to save',
        'scan qr',
        'scan me',
        'connect',
        'share',
        'follow',
    }
)

_UI_CHROME_RE = re.compile(
    r'^(?:'
    r'save(?:\s+to)?\s+(?:contact|contacts|vcard|vcf)|'
    r'add(?:\s+to)?\s+(?:contact|contacts)|'
    r'download(?:\s+(?:vcard|vcf|contact|contacts))?|'
    r'tap\s+to\s+save|'
    r'click\s+to\s+save|'
    r'scan(?:\s+(?:qr|me|code))?'
    r')$',
    re.IGNORECASE,
)


def _normalize_space(value: str) -> str:
    return re.sub(r'\s+', ' ', (value or '').strip())


def _tokens(value: str) -> list[str]:
    cleaned = re.sub(r"[^\w\s\-&.']", ' ', value or '', flags=re.UNICODE)
    return [t for t in cleaned.lower().replace('&', ' ').split() if t]


def looks_like_ui_chrome(value: str) -> bool:
    """True for card UI CTAs such as 'Save Contact' — not a person or company."""
    text = _normalize_space(value)
    if not text:
        return False
    collapsed = _normalize_space(re.sub(r'[^\w\s]', ' ', text)).lower()
    if collapsed in _UI_CHROME_PHRASES:
        return True
    return bool(_UI_CHROME_RE.fullmatch(collapsed))


def looks_like_company(value: str) -> bool:
    """True when text is more likely a brand/org than a personal name."""
    text = _normalize_space(value)
    if not text or '@' in text or re.search(r'\d{5,}', text):
        return False
    if looks_like_ui_chrome(text):
        return False
    if _ORG_PHRASE_RE.search(text):
        return True
    words = _tokens(text)
    if not words:
        return False
    return any(w.rstrip('.') in _ORG_TOKENS for w in words)


def looks_like_person_name(value: str) -> bool:
    """True when text is plausibly a person's name (not a company line)."""
    text = _normalize_space(value)
    if not text or '@' in text or re.search(r'\d{5,}', text):
        return False
    if looks_like_ui_chrome(text):
        return False
    if looks_like_company(text):
        return False
    words = text.split()
    if not (1 <= len(words) <= 5):
        return False
    letters_only = re.sub(r"[.\-'’]", '', text)
    # Unicode letters (not ASCII-only) so names like "José" still count.
    if not re.fullmatch(r'[^\W\d_]+(?:\s+[^\W\d_]+)*', letters_only, re.UNICODE):
        return False
    return True


def recoverable_person_name(value: str) -> bool:
    """
    True when a company-slot value should be recovered as the person.

    Looser than looks_like_person_name: punctuation, credentials, unicode,
    and longer lines are allowed. Used when the name slot is CTA chrome.
    """
    text = _normalize_space(value)
    if not text or '@' in text:
        return False
    if looks_like_ui_chrome(text):
        return False
    if looks_like_company(text):
        return False
    if re.search(r'https?://|www\.', text, re.IGNORECASE):
        return False
    return bool(re.search(r'[^\W\d_]', text, re.UNICODE))


def _host_from_website(website: str) -> str:
    raw = (website or '').strip()
    if not raw:
        return ''
    if '://' not in raw:
        raw = 'https://' + raw
    try:
        host = (urlparse(raw).hostname or '').lower().strip('.')
    except Exception:
        return ''
    if host.startswith('www.'):
        host = host[4:]
    return host


def _registrable_label(host: str) -> str:
    """indianbank.co.in → indianbank; mail.shyam-group.com → shyam-group."""
    host = (host or '').lower().strip('.')
    if not host or is_consumer_or_disposable_domain(host):
        return ''
    for suffix in sorted(_MULTI_TLDS, key=len, reverse=True):
        if host.endswith('.' + suffix):
            remainder = host[: -(len(suffix) + 1)]
            return remainder.split('.')[-1] if remainder else ''
    parts = host.split('.')
    if len(parts) >= 2:
        return parts[-2]
    return parts[0] if parts else ''


def company_guess_from_host(host: str) -> str:
    label = _registrable_label(host)
    if not label:
        return ''
    words = re.split(r'[-_]+', label)
    guess = ' '.join(w.capitalize() for w in words if w)
    return guess[:150]


def company_from_email_or_website(*, email: str = '', website: str = '') -> str:
    email_host = extract_domain(email)
    if email_host and not is_consumer_or_disposable_domain(email_host):
        guess = company_guess_from_host(email_host)
        if guess:
            return guess
    website_host = _host_from_website(website)
    if website_host and not is_consumer_or_disposable_domain(website_host):
        return company_guess_from_host(website_host)
    return ''


def _primary_email(result: dict) -> str:
    email = (result.get('email') or '').strip()
    if email:
        return email
    for row in result.get('emails') or []:
        if isinstance(row, dict) and row.get('value'):
            return str(row['value']).strip()
    return ''


def _display_name(result: dict) -> str:
    return _normalize_space(
        result.get('display_name')
        or f"{result.get('first_name') or ''} {result.get('last_name') or ''}"
    )


def _set_person_from_display(result: dict, display_name: str) -> None:
    display_name = _normalize_space(display_name)[:300]
    result['display_name'] = display_name
    if not display_name:
        result['first_name'] = ''
        result['last_name'] = ''
        return
    parts = display_name.split(None, 1)
    result['first_name'] = parts[0][:150]
    result['last_name'] = parts[1][:150] if len(parts) > 1 else ''


def _clear_person(result: dict) -> None:
    result['display_name'] = ''
    result['first_name'] = ''
    result['last_name'] = ''


def correct_person_company_fields(result: dict) -> dict:
    """
    Mutate-and-return extracted OCR fields to fix person/company swaps.

    Safe no-op when fields already look consistent.
    """
    display = _display_name(result)
    company = _normalize_space(result.get('company') or '')
    email = _primary_email(result)
    website = (result.get('website') or '').strip()

    if looks_like_ui_chrome(result.get('job_title') or ''):
        result['job_title'] = ''

    # CTA chrome (e.g. "Save Contact") is neither a person nor a company.
    if company and looks_like_ui_chrome(company):
        result['company'] = ''
        company = ''

    if looks_like_ui_chrome(display):
        if company and recoverable_person_name(company):
            _set_person_from_display(result, company)
            result['company'] = ''
            display = result['display_name']
            company = ''
        else:
            _clear_person(result)
            display = ''

    display_is_org = looks_like_company(display)
    company_is_person = bool(company) and looks_like_person_name(company)

    # Classic swap: brand in name slot, person in company slot
    if display and company and display_is_org and company_is_person:
        _set_person_from_display(result, company)
        result['company'] = display[:150]
        display = result['display_name']
        company = result['company']
        display_is_org = looks_like_company(display)

    # Brand captured as person with empty company
    if display and not company and display_is_org:
        result['company'] = display[:150]
        _clear_person(result)
        display = ''
        company = result['company']

    # Fill missing company from work email / website domain
    if not _normalize_space(result.get('company') or ''):
        guess = company_from_email_or_website(email=email, website=website)
        if guess:
            current_display = _display_name(result)
            if not current_display or guess.lower() != current_display.lower():
                result['company'] = guess

    # If company still equals person name, prefer email-derived company
    company = _normalize_space(result.get('company') or '')
    display = _display_name(result)
    if company and display and company.lower() == display.lower():
        guess = company_from_email_or_website(email=email, website=website)
        if guess and guess.lower() != display.lower():
            result['company'] = guess
        elif looks_like_company(company):
            _clear_person(result)
        else:
            result['company'] = ''

    # Re-sync name parts after mutations
    if not result.get('display_name') and (
        result.get('first_name') or result.get('last_name')
    ):
        result['display_name'] = (
            f"{result.get('first_name') or ''} {result.get('last_name') or ''}".strip()[
                :300
            ]
        )
    elif result.get('display_name') and not result.get('first_name'):
        _set_person_from_display(result, result['display_name'])

    for key, limit in (
        ('first_name', 150),
        ('last_name', 150),
        ('display_name', 300),
        ('company', 150),
    ):
        if result.get(key):
            result[key] = str(result[key])[:limit]

    return result
