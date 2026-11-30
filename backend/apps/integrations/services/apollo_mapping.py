"""Normalize Apollo person/org payloads into app field shapes."""

from __future__ import annotations

from typing import Any
from urllib.parse import urlparse

# Lead.company_size buckets (see leads.models.Lead)
COMPANY_SIZE_STARTUP_MAX = 10
COMPANY_SIZE_SMB_MAX = 50
COMPANY_SIZE_MID_MARKET_MAX = 500

# Lead.annual_revenue buckets (USD)
REVENUE_UNDER_1M = 1_000_000
REVENUE_10M = 10_000_000
REVENUE_50M = 50_000_000

# Skip generic email domains when inferring company from work email
GENERIC_EMAIL_DOMAINS = frozenset(
    {
        "gmail.com",
        "googlemail.com",
        "yahoo.com",
        "hotmail.com",
        "outlook.com",
        "live.com",
        "icloud.com",
        "me.com",
        "aol.com",
        "protonmail.com",
        "proton.me",
    }
)


def parse_employee_count(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        count = int(value)
    except (TypeError, ValueError):
        return None
    return count if count > 0 else None


def employee_count_to_company_size(count: int | None) -> str | None:
    if count is None:
        return None
    if count <= COMPANY_SIZE_STARTUP_MAX:
        return "startup"
    if count <= COMPANY_SIZE_SMB_MAX:
        return "smb"
    if count <= COMPANY_SIZE_MID_MARKET_MAX:
        return "mid_market"
    return "enterprise"


def annual_revenue_to_bucket(amount: Any) -> str | None:
    if amount is None or amount == "":
        return None
    try:
        revenue = int(float(amount))
    except (TypeError, ValueError):
        return None
    if revenue < REVENUE_UNDER_1M:
        return "under_1m"
    if revenue < REVENUE_10M:
        return "1m_10m"
    if revenue < REVENUE_50M:
        return "10m_50m"
    return "50m_plus"


def extract_domain_from_url(url: str | None) -> str | None:
    raw = (url or "").strip()
    if not raw:
        return None
    if "://" not in raw:
        raw = f"https://{raw}"
    try:
        host = urlparse(raw).netloc or urlparse(raw).path.split("/")[0]
    except Exception:
        return None
    host = host.lower().removeprefix("www.")
    return host or None


def pick_apollo_phone(phone_numbers: list | None) -> str:
    """Prefer mobile, then work_direct, then first sanitized/raw number."""
    if not phone_numbers:
        return ""
    dicts = [p for p in phone_numbers if isinstance(p, dict)]
    strings = [
        p.strip()
        for p in phone_numbers
        if isinstance(p, str) and p.strip()
    ]
    ordered = sorted(
        dicts,
        key=lambda p: {
            "mobile": 0,
            "work_direct": 1,
            "work_hq": 2,
            "other": 3,
        }.get((p.get("type_cd") or "other"), 9),
    )
    for entry in ordered:
        number = (
            entry.get("sanitized_number")
            or entry.get("raw_number")
            or entry.get("number")
            or ""
        ).strip()
        if number:
            return number
    return strings[0] if strings else ""


def extract_domain_from_email(email: str | None) -> str | None:
    raw = (email or "").strip().lower()
    if "@" not in raw:
        return None
    domain = raw.rsplit("@", 1)[-1]
    if domain in GENERIC_EMAIL_DOMAINS:
        return None
    return domain or None


def resolve_company_domain(
    *,
    primary_domain: str | None = None,
    website_url: str | None = None,
    email: str | None = None,
) -> str | None:
    for candidate in (
        primary_domain,
        extract_domain_from_url(website_url),
        extract_domain_from_email(email),
    ):
        domain = (candidate or "").strip().lower().removeprefix("www.")
        if domain:
            return domain
    return None


def firmographics_from_org(org: dict[str, Any] | None) -> dict[str, Any]:
    org = org or {}
    employee_count = parse_employee_count(org.get("estimated_num_employees"))
    annual_revenue_raw = org.get("annual_revenue")
    total_funding = org.get("total_funding")
    return {
        "company": (org.get("name") or "").strip(),
        "website": (org.get("website_url") or "").strip(),
        "company_domain": resolve_company_domain(
            primary_domain=org.get("primary_domain"),
            website_url=org.get("website_url"),
        ),
        "industry": (org.get("industry") or "").strip(),
        "employee_count": employee_count,
        "company_size": employee_count_to_company_size(employee_count),
        "annual_revenue_raw": annual_revenue_raw,
        "annual_revenue": annual_revenue_to_bucket(annual_revenue_raw),
        "annual_revenue_printed": (org.get("annual_revenue_printed") or "").strip(),
        "funding_stage": (org.get("latest_funding_stage") or "").strip(),
        "total_funding": total_funding,
        "total_funding_printed": (org.get("total_funding_printed") or "").strip(),
    }


def _first_personal_email(person_data: dict[str, Any]) -> str:
    """Fallback when reveal_personal_emails returns personal_emails[] only."""
    raw = person_data.get("personal_emails")
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, str) and item.strip():
                return item.strip()
            if isinstance(item, dict):
                value = (item.get("email") or item.get("address") or "").strip()
                if value:
                    return value
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    return ""


def build_person_enrichment_fields(person_data: dict[str, Any]) -> dict[str, Any]:
    """Map Apollo person + nested organization to normalized enrichment fields."""
    org = person_data.get("organization") or {}
    firmographics = firmographics_from_org(org)
    email = (person_data.get("email") or "").strip() or _first_personal_email(person_data)
    if not firmographics.get("company_domain"):
        firmographics["company_domain"] = extract_domain_from_email(email)

    phones = person_data.get("phone_numbers")
    phone = pick_apollo_phone(phones if isinstance(phones, list) else [])
    if not phone:
        phone = (person_data.get("phone_number") or "").strip()

    return {
        "email": email,
        "phone": phone,
        "job_title": (person_data.get("title") or "").strip(),
        "linkedin_url": (person_data.get("linkedin_url") or "").strip(),
        "twitter_url": (person_data.get("twitter_url") or "").strip(),
        "photo_url": (person_data.get("photo_url") or "").strip(),
        "city": (person_data.get("city") or "").strip(),
        "country": (person_data.get("country") or "").strip(),
        **firmographics,
    }


def merge_firmographics(
    base: dict[str, Any],
    supplemental: dict[str, Any],
) -> dict[str, Any]:
    """Fill missing firmographic fields in base from supplemental org data."""
    merged = dict(base)
    for key, value in supplemental.items():
        if value in (None, "", []):
            continue
        if merged.get(key) in (None, "", []):
            merged[key] = value
    if merged.get("employee_count") and not merged.get("company_size"):
        merged["company_size"] = employee_count_to_company_size(
            parse_employee_count(merged.get("employee_count"))
        )
    if merged.get("annual_revenue_raw") and not merged.get("annual_revenue"):
        merged["annual_revenue"] = annual_revenue_to_bucket(
            merged.get("annual_revenue_raw")
        )
    if not merged.get("company_domain"):
        merged["company_domain"] = resolve_company_domain(
            primary_domain=merged.get("company_domain"),
            website_url=merged.get("website"),
            email=merged.get("email"),
        )
    return merged
