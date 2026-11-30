"""
Classify email domains as consumer/free/disposable vs business.

Business domains are everything not in the blocklists below (best-effort).
"""


def extract_domain(email: str) -> str:
    if not email or "@" not in email:
        return ""
    return email.rsplit("@", 1)[-1].strip().lower()


# Lowercase domains only (no leading @).
_CONSUMER_DOMAIN_SUFFIXES = (
    "gmail.com",
    "googlemail.com",
    "outlook.com",
    "hotmail.com",
    "live.com",
    "msn.com",
    "yahoo.com",
    "yahoo.co.uk",
    "yahoo.co.in",
    "ymail.com",
    "icloud.com",
    "me.com",
    "mac.com",
    "aol.com",
    "proton.me",
    "protonmail.com",
    "pm.me",
    "zoho.com",
    "yandex.com",
    "yandex.ru",
    "mail.com",
    "gmx.com",
    "gmx.net",
    "hey.com",
    "fastmail.com",
)

_DISPOSABLE_DOMAIN_FRAGMENTS = (
    "temp-mail",
    "tempmail",
    "throwaway",
    "guerrillamail",
    "mailinator",
    "10minutemail",
    "trashmail",
    "fakeinbox",
    "dispostable",
    "getnada",
    "yopmail",
    "sharklasers",
)


def is_consumer_or_disposable_domain(domain: str) -> bool:
    """
    True if domain looks like a free mailbox provider or temporary email host.

    Unknown/custom domains are treated as business (False).
    """
    if not domain:
        return True
    d = domain.strip().lower()
    if d in _CONSUMER_DOMAIN_SUFFIXES:
        return True
    # Outlook regional: *.onmicrosoft.com often tenant — treat as business
    if d.endswith(".onmicrosoft.com"):
        return False
    for frag in _DISPOSABLE_DOMAIN_FRAGMENTS:
        if frag in d:
            return True
    return False


def is_business_email(email: str) -> bool:
    dom = extract_domain(email)
    return bool(dom) and not is_consumer_or_disposable_domain(dom)


def suggest_company_name_from_email(email: str) -> str | None:
    """
    Derive a display company name from a business email domain.

    Returns None for consumer/disposable mailboxes (gmail, outlook, etc.).
    """
    if not is_business_email(email):
        return None
    domain = extract_domain(email)
    if not domain:
        return None
    label = domain.split(".")[0]
    if not label:
        return None
    return label.replace("-", " ").replace("_", " ").title()
