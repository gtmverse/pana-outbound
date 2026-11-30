"""
Deterministic post-OCR validation for contact field mapping.

Runs after the vision/Textract extract and person/company swap heuristics.
Corrects obvious mis-mappings and returns auditable issues so confidence can
reflect mapping quality, not just image clarity.
"""

from __future__ import annotations

import copy
import re
from dataclasses import dataclass, field
from typing import Any

from apps.leads.services.lead_ocr_identity import (
    _display_name,
    _normalize_space,
    _primary_email,
    company_from_email_or_website,
    correct_person_company_fields,
    looks_like_company,
    looks_like_person_name,
)

# Single-token place names often misfiled as company on Indian/event cards.
_CITY_LIKE = frozenset(
    {
        "chennai",
        "mumbai",
        "delhi",
        "bengaluru",
        "bangalore",
        "hyderabad",
        "kolkata",
        "pune",
        "ahmedabad",
        "jaipur",
        "coimbatore",
        "kancheepuram",
        "kanchipuram",
        "madurai",
        "trichy",
        "tiruchirappalli",
        "london",
        "singapore",
        "dubai",
        "sydney",
        "toronto",
        "new york",
        "san francisco",
        "los angeles",
    }
)

_TITLE_KEYWORDS = frozenset(
    {
        "manager",
        "director",
        "ceo",
        "cto",
        "cfo",
        "coo",
        "vp",
        "president",
        "founder",
        "engineer",
        "developer",
        "designer",
        "analyst",
        "consultant",
        "partner",
        "proprietor",
        "head",
        "chief",
        "officer",
        "lead",
        "specialist",
        "coordinator",
        "associate",
        "executive",
        "sales",
        "marketing",
    }
)

_SEVERITY_PENALTY = {
    "error": 0.35,
    "warning": 0.12,
    "info": 0.04,
}


@dataclass
class OcrValidationResult:
    extracted: dict[str, Any]
    issues: list[dict[str, str]] = field(default_factory=list)
    needs_review: bool = False
    confidence_penalty: float = 0.0


def _issue(
    issues: list[dict[str, str]],
    *,
    code: str,
    field: str,
    message: str,
    severity: str = "warning",
    action: str = "flag",
) -> None:
    issues.append(
        {
            "code": code,
            "field": field,
            "message": message,
            "severity": severity,
            "action": action,
        }
    )


def _looks_like_email(value: str) -> bool:
    text = (value or "").strip()
    return bool(text) and "@" in text and "." in text.split("@")[-1]


def _looks_like_phone(value: str) -> bool:
    text = _normalize_space(value)
    if not text or "@" in text:
        return False
    digits = re.sub(r"\D", "", text)
    if len(digits) < 7:
        return False
    # Mostly digits / phone punctuation
    alpha = re.sub(r"[^\w]", "", text)
    digit_ratio = len(digits) / max(len(alpha), 1)
    return digit_ratio >= 0.7


def _looks_like_url(value: str) -> bool:
    text = (value or "").strip().lower()
    if not text or "@" in text:
        return False
    return bool(
        re.match(r"^(https?://|www\.)", text)
        or re.search(r"\.[a-z]{2,}(/|$)", text)
    )


def _looks_like_city(value: str) -> bool:
    text = _normalize_space(value).lower()
    if not text:
        return False
    if text in _CITY_LIKE:
        return True
    # "Chennai, India" style
    first = text.split(",")[0].strip()
    return first in _CITY_LIKE and len(text.split()) <= 4


def _looks_like_job_title(value: str) -> bool:
    text = _normalize_space(value).lower()
    if not text or looks_like_company(text):
        return False
    words = set(re.findall(r"[a-z]+", text))
    return bool(words & _TITLE_KEYWORDS)


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value or "")


def _append_address_city(result: dict, city: str) -> None:
    address = result.get("address")
    if not isinstance(address, dict):
        address = {
            "street": "",
            "city": "",
            "state": "",
            "postal": "",
            "country": "",
            "raw": str(address or ""),
        }
        result["address"] = address
    if not (address.get("city") or "").strip():
        address["city"] = city[:100]
    raw = (address.get("raw") or "").strip()
    if city.lower() not in raw.lower():
        address["raw"] = f"{raw}, {city}".strip(", ") if raw else city


def validate_and_correct_extraction(
    extracted: dict[str, Any] | None,
    *,
    apply_identity: bool = True,
) -> OcrValidationResult:
    """
    Correct obvious field mis-mappings and collect validation issues.

    Always returns a deep-copied dict; never raises on bad input.
    """
    result = copy.deepcopy(extracted or {})
    issues: list[dict[str, str]] = []

    if apply_identity:
        before_display = _display_name(result)
        before_company = _normalize_space(result.get("company") or "")
        result = correct_person_company_fields(result)
        after_display = _display_name(result)
        after_company = _normalize_space(result.get("company") or "")
        if (before_display, before_company) != (after_display, after_company):
            _issue(
                issues,
                code="person_company_corrected",
                field="display_name",
                message="Corrected person/company field swap or empty company fill",
                severity="info",
                action="replace",
            )

    display = _display_name(result)
    company = _normalize_space(result.get("company") or "")
    job_title = _normalize_space(result.get("job_title") or "")
    website = (result.get("website") or "").strip()
    email = _primary_email(result)
    employee_id = _normalize_space(result.get("employee_id") or "")
    phone = _normalize_space(result.get("phone") or "")

    # --- company field sanity ---
    if company and _looks_like_email(company):
        if not email:
            result["email"] = company[:254]
            email = result["email"]
        result["company"] = ""
        company = ""
        _issue(
            issues,
            code="company_was_email",
            field="company",
            message="Company looked like an email address; cleared",
            severity="error",
            action="clear",
        )

    if company and _looks_like_phone(company):
        if not phone:
            result["phone"] = company[:50]
            phone = result["phone"]
        result["company"] = ""
        company = ""
        _issue(
            issues,
            code="company_was_phone",
            field="company",
            message="Company looked like a phone number; cleared",
            severity="error",
            action="clear",
        )

    if company and _looks_like_url(company) and not looks_like_company(company):
        if not website:
            result["website"] = company[:500]
            website = result["website"]
        result["company"] = ""
        company = ""
        _issue(
            issues,
            code="company_was_website",
            field="company",
            message="Company looked like a website; moved to website",
            severity="warning",
            action="replace",
        )

    if company and _looks_like_city(company) and not looks_like_company(company):
        _append_address_city(result, company)
        result["company"] = ""
        company = ""
        _issue(
            issues,
            code="company_was_city",
            field="company",
            message="Company looked like a city/location; moved to address",
            severity="warning",
            action="replace",
        )

    if company and looks_like_person_name(company) and not looks_like_company(company):
        # Still suspicious after identity correction — do not auto-swap again
        _issue(
            issues,
            code="company_looks_like_person",
            field="company",
            message="Company still looks like a person's name",
            severity="error",
            action="flag",
        )

    # --- display / person sanity ---
    if display and looks_like_company(display) and not looks_like_person_name(display):
        _issue(
            issues,
            code="display_looks_like_company",
            field="display_name",
            message="Display name still looks like an organization",
            severity="error",
            action="flag",
        )

    if display and _looks_like_city(display):
        _issue(
            issues,
            code="display_looks_like_city",
            field="display_name",
            message="Display name looks like a location",
            severity="error",
            action="flag",
        )

    # --- job title ---
    if job_title and looks_like_company(job_title) and not _looks_like_job_title(job_title):
        if not company or len(job_title) > len(company) + 2:
            result["company"] = job_title[:150]
            company = result["company"]
            action = "replace"
            message = "Job title looked like a company; remapped to company"
        else:
            action = "clear"
            message = "Job title looked like a company; cleared"
        result["job_title"] = ""
        job_title = ""
        _issue(
            issues,
            code="job_title_was_company",
            field="job_title",
            message=message,
            severity="warning",
            action=action,
        )

    if job_title and _looks_like_city(job_title):
        _append_address_city(result, job_title)
        result["job_title"] = ""
        job_title = ""
        _issue(
            issues,
            code="job_title_was_city",
            field="job_title",
            message="Job title looked like a city; moved to address",
            severity="warning",
            action="replace",
        )

    # --- website / email mixups ---
    if website and _looks_like_email(website):
        if not email:
            result["email"] = website[:254]
            email = result["email"]
        result["website"] = ""
        website = ""
        _issue(
            issues,
            code="website_was_email",
            field="website",
            message="Website looked like an email; remapped",
            severity="warning",
            action="replace",
        )

    if email and _looks_like_url(email) and not _looks_like_email(email):
        if not website:
            result["website"] = email[:500]
            website = result["website"]
        result["email"] = ""
        email = ""
        _issue(
            issues,
            code="email_was_website",
            field="email",
            message="Email looked like a website; remapped",
            severity="warning",
            action="replace",
        )

    # --- employee id vs phone ---
    if employee_id and phone:
        emp_d = _digits(employee_id)
        phone_d = _digits(phone)
        if emp_d and emp_d == phone_d:
            result["phone"] = ""
            phone = ""
            result["phones"] = [
                p
                for p in (result.get("phones") or [])
                if _digits(p.get("value") or "") != emp_d
            ]
            _issue(
                issues,
                code="phone_matched_employee_id",
                field="phone",
                message="Phone duplicated employee ID; cleared phone",
                severity="info",
                action="clear",
            )

    if employee_id and _looks_like_phone(employee_id) and len(_digits(employee_id)) >= 10:
        card_type = str(result.get("card_type") or "").strip().lower()
        # On employee ID cards, a long digit string is usually the ID — keep it.
        # On business cards, a lone phone-like "employee_id" is almost always a misfile.
        if card_type != "employee_id" and not phone:
            result["phone"] = employee_id[:50]
            phone = result["phone"]
            result["employee_id"] = ""
            employee_id = ""
            _issue(
                issues,
                code="employee_id_was_phone",
                field="employee_id",
                message="Employee ID looked like a phone; remapped",
                severity="warning",
                action="replace",
            )
        elif card_type == "employee_id":
            _issue(
                issues,
                code="employee_id_looks_like_phone",
                field="employee_id",
                message="Employee ID is phone-like; left as ID for employee_id cards",
                severity="info",
                action="flag",
            )

    # --- fill empty company from domain when safe ---
    if not company and (email or website):
        guess = company_from_email_or_website(email=email, website=website)
        if guess and guess.lower() != display.lower():
            result["company"] = guess
            company = guess
            _issue(
                issues,
                code="company_filled_from_domain",
                field="company",
                message="Filled company from email/website domain",
                severity="info",
                action="replace",
            )

    # --- residual contradictions ---
    if (
        company
        and display
        and company.lower() == display.lower()
        and not looks_like_company(company)
    ):
        _issue(
            issues,
            code="person_company_identical",
            field="company",
            message="Person name and company are identical",
            severity="warning",
            action="flag",
        )

    display = _display_name(result)
    company = _normalize_space(result.get("company") or "")
    email = _primary_email(result)
    if not display and not email and not company and not result.get("employee_id"):
        _issue(
            issues,
            code="no_usable_identity",
            field="display_name",
            message="No usable person, company, email, or employee ID",
            severity="error",
            action="flag",
        )

    penalty = 0.0
    needs_review = False
    for row in issues:
        sev = row.get("severity") or "warning"
        penalty += _SEVERITY_PENALTY.get(sev, 0.1)
        if sev == "error" or row.get("action") == "flag":
            needs_review = True

    penalty = min(0.55, round(penalty, 2))

    # Attach audit trail on the extracted payload (ignored by lead field mapper).
    result["validation_issues"] = issues
    result["needs_review"] = needs_review

    return OcrValidationResult(
        extracted=result,
        issues=issues,
        needs_review=needs_review,
        confidence_penalty=penalty,
    )


def apply_mapping_confidence(
    model_confidence: float,
    validation: OcrValidationResult,
) -> float:
    """Blend model confidence with deterministic mapping penalties."""
    try:
        base = float(model_confidence)
    except (TypeError, ValueError):
        base = 0.0
    if base < 0:
        base = 0.0
    if base > 1:
        base = 1.0
    return round(max(0.0, base - validation.confidence_penalty), 2)


def should_run_second_pass(
    validation: OcrValidationResult,
    *,
    confidence: float,
    threshold: float = 0.75,
) -> bool:
    """Whether a vision validator pass is warranted."""
    if validation.needs_review:
        return True
    if confidence < threshold:
        return True
    codes = {i.get("code") for i in validation.issues}
    return bool(
        codes
        & {
            "company_looks_like_person",
            "display_looks_like_company",
            "person_company_identical",
            "no_usable_identity",
        }
    )
