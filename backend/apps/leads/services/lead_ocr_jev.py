"""
Gated Jev adjudication for person / company / job-title misalignment.

Runs after deterministic ``lead_ocr_validate`` when risk signals remain.
Jev is text-only: it never sees the card image. Prefer OCR witness text when
available; otherwise it judges the extracted strings + validation codes alone.
"""

from __future__ import annotations

import logging
from typing import Any

from django.conf import settings

from apps.leads.services.lead_ocr_identity import (
    _display_name,
    _normalize_space,
    _primary_email,
)
from apps.leads.services.lead_ocr_validate import OcrValidationResult
from common.jev_client import is_jev_available, jev_system_one

logger = logging.getLogger(__name__)

# Issue codes that suggest identity-field confusion after heuristics.
JEV_IDENTITY_TRIGGER_CODES = frozenset(
    {
        "company_looks_like_person",
        "display_looks_like_company",
        "person_company_identical",
        "company_was_job_title",
        "job_title_was_company",
        "job_title_was_person",
        "job_title_invalid",
        "person_company_corrected",
    }
)

_ROLE_CRITERIA = {
    "person": "An individual's personal name (contact), not an employer or title.",
    "company": "An organization, brand, bank, or employer name.",
    "job_title": "A role or title (Manager, Partner, Director, Engineer, …).",
    "other": "Something else (address fragment, slogan, department only, noise).",
    "empty": "Field is blank or not usable.",
}


def jev_identity_enabled() -> bool:
    return bool(getattr(settings, "LEAD_OCR_JEV_VALIDATE", False)) and is_jev_available()


def should_run_jev_identity(
    validation: OcrValidationResult,
    *,
    confidence: float,
    confidence_threshold: float = 0.75,
) -> bool:
    """Gate: only call Jev when mapping still looks risky."""
    if not jev_identity_enabled():
        return False
    codes = {i.get("code") for i in validation.issues}
    if codes & JEV_IDENTITY_TRIGGER_CODES:
        return True
    if validation.needs_review and confidence < confidence_threshold:
        return True
    # Ambiguous: both slots filled with name-like strings and no strong org signal
    # already partially covered by company_looks_like_person / display_looks_like_company.
    return False


def _min_confidence() -> float:
    try:
        return float(getattr(settings, "LEAD_OCR_JEV_MIN_CONFIDENCE", 0.70) or 0.70)
    except (TypeError, ValueError):
        return 0.70


def _choice_conf(answer: dict[str, Any] | None) -> float | None:
    if not answer:
        return None
    try:
        return float(answer.get("confidence"))
    except (TypeError, ValueError):
        return None


def _apply_role_remap(
    extracted: dict[str, Any],
    *,
    display_role: str,
    company_role: str,
    title_role: str,
) -> list[dict[str, str]]:
    """
    Remap fields from Jev role labels. Returns new validation issue rows.
    """
    issues: list[dict[str, str]] = []
    display = _display_name(extracted)
    company = _normalize_space(extracted.get("company") or "")
    title = _normalize_space(extracted.get("job_title") or "")

    def _set_person(name: str) -> None:
        name = _normalize_space(name)[:300]
        if not name:
            return
        extracted["display_name"] = name
        parts = name.split(None, 1)
        extracted["first_name"] = parts[0][:150]
        extracted["last_name"] = (parts[1][:150] if len(parts) > 1 else "")

    # Classic swap: person/company reversed
    if (
        display
        and company
        and display_role == "company"
        and company_role == "person"
    ):
        _set_person(company)
        extracted["company"] = display[:150]
        issues.append(
            {
                "code": "jev_swapped_person_company",
                "field": "display_name",
                "message": "Jev swapped person and company",
                "severity": "info",
                "action": "correct",
            }
        )
        display = _display_name(extracted)
        company = _normalize_space(extracted.get("company") or "")

    # Company slot holds a job title
    if company and company_role == "job_title":
        if not title or title_role in {"empty", "other", "person", "company"}:
            extracted["job_title"] = company[:150]
            title = extracted["job_title"]
            extracted["company"] = ""
            company = ""
            issues.append(
                {
                    "code": "jev_company_was_job_title",
                    "field": "job_title",
                    "message": "Jev moved company value into job_title",
                    "severity": "info",
                    "action": "correct",
                }
            )

    # Job title slot holds a company
    if title and title_role == "company":
        if not company or company_role in {"empty", "other", "person", "job_title"}:
            extracted["company"] = title[:150]
            company = extracted["company"]
            extracted["job_title"] = ""
            title = ""
            issues.append(
                {
                    "code": "jev_job_title_was_company",
                    "field": "company",
                    "message": "Jev moved job_title value into company",
                    "severity": "info",
                    "action": "correct",
                }
            )

    # Job title is a person name — clear
    if title and title_role == "person":
        extracted["job_title"] = ""
        issues.append(
            {
                "code": "jev_cleared_job_title_person",
                "field": "job_title",
                "message": "Jev cleared job_title (looked like a person name)",
                "severity": "info",
                "action": "correct",
            }
        )

    # Display is company and company empty — move
    if display and display_role == "company" and not company:
        extracted["company"] = display[:150]
        extracted["display_name"] = ""
        extracted["first_name"] = ""
        extracted["last_name"] = ""
        issues.append(
            {
                "code": "jev_display_was_company",
                "field": "company",
                "message": "Jev moved display_name into company",
                "severity": "info",
                "action": "correct",
            }
        )

    # Company is person and display empty — move
    if company and company_role == "person" and not _display_name(extracted):
        _set_person(company)
        extracted["company"] = ""
        issues.append(
            {
                "code": "jev_company_was_person",
                "field": "display_name",
                "message": "Jev moved company value into person name",
                "severity": "info",
                "action": "correct",
            }
        )

    return issues


def adjudicate_identity_fields(
    extracted: dict[str, Any],
    *,
    issues: list[dict[str, Any]] | None = None,
    witness_text: str = "",
) -> dict[str, Any]:
    """
    Ask Jev what each identity field *is*, then remap when confidence is high enough.

    Mutates ``extracted`` in place. Returns a small result dict for logging/tests:
    ``{applied, provider, model, answers, new_issues, error}``.
    """
    issues = list(issues or extracted.get("validation_issues") or [])
    display = _display_name(extracted)
    company = _normalize_space(extracted.get("company") or "")
    title = _normalize_space(extracted.get("job_title") or "")
    email = _primary_email(extracted)

    state = {
        "task": (
            "Classify business-card identity fields. "
            "Decide whether each string is a person name, company/org, job title, "
            "other, or empty. Prefer consistency with email domain when present."
        ),
        "fields": {
            "display_name": display or "",
            "company": company or "",
            "job_title": title or "",
            "email": email or "",
        },
        "validation_issue_codes": [i.get("code") for i in issues if i.get("code")],
        "ocr_witness_text": (witness_text or "")[:6000] or "(none)",
        "rules": [
            "person = individual contact name only",
            "company = employer/brand (Ltd, Bank, Group, hotel brand, …)",
            "job_title = role (Manager, Partner, Director, …) — not an org",
            "Do not invent new strings; only classify the given values",
        ],
    }

    questions = {
        "display_role": {
            "type": "choice",
            "instructions": (
                f'What is display_name="{display}"? '
                "Pick person, company, job_title, other, or empty."
            ),
            "criteria": dict(_ROLE_CRITERIA),
        },
        "company_role": {
            "type": "choice",
            "instructions": (
                f'What is company="{company}"? '
                "Pick person, company, job_title, other, or empty."
            ),
            "criteria": dict(_ROLE_CRITERIA),
        },
        "job_title_role": {
            "type": "choice",
            "instructions": (
                f'What is job_title="{title}"? '
                "Pick person, company, job_title, other, or empty."
            ),
            "criteria": dict(_ROLE_CRITERIA),
        },
    }

    try:
        data = jev_system_one(state=state, questions=questions)
    except Exception as exc:
        logger.warning("Lead OCR Jev identity failed: %s", exc)
        issues.append(
            {
                "code": "jev_identity_failed",
                "field": "confidence",
                "message": f"Jev identity check failed: {str(exc)[:160]}",
                "severity": "info",
                "action": "flag",
            }
        )
        extracted["validation_issues"] = issues
        return {
            "applied": False,
            "provider": "jev",
            "model": "",
            "answers": {},
            "new_issues": [],
            "error": str(exc)[:240],
        }

    answers = data.get("answers") or {}
    display_ans = answers.get("display_role") or {}
    company_ans = answers.get("company_role") or {}
    title_ans = answers.get("job_title_role") or {}

    display_role = str(display_ans.get("choice") or "other").strip()
    company_role = str(company_ans.get("choice") or "other").strip()
    title_role = str(title_ans.get("choice") or "other").strip()

    confs = [
        c
        for c in (
            _choice_conf(display_ans),
            _choice_conf(company_ans),
            _choice_conf(title_ans),
        )
        if c is not None
    ]
    min_conf = min(confs) if confs else 0.0
    threshold = _min_confidence()

    meta_issue = {
        "code": "jev_identity_checked",
        "field": "confidence",
        "message": (
            f"Jev identity roles display={display_role} company={company_role} "
            f"title={title_role} (min_conf={min_conf:.2f})"
        ),
        "severity": "info",
        "action": "flag",
    }
    issues.append(meta_issue)

    new_issues: list[dict[str, str]] = []
    applied = False
    if min_conf >= threshold:
        new_issues = _apply_role_remap(
            extracted,
            display_role=display_role,
            company_role=company_role,
            title_role=title_role,
        )
        applied = bool(new_issues)
        issues.extend(new_issues)
    else:
        issues.append(
            {
                "code": "jev_identity_low_confidence",
                "field": "confidence",
                "message": (
                    f"Jev identity confidence {min_conf:.2f} below "
                    f"{threshold:.2f}; left fields unchanged"
                ),
                "severity": "warning",
                "action": "flag",
            }
        )
        extracted["needs_review"] = True

    extracted["validation_issues"] = issues
    if any(i.get("action") == "flag" and i.get("severity") == "error" for i in issues):
        extracted["needs_review"] = True

    return {
        "applied": applied,
        "provider": "jev",
        "model": str(data.get("model") or ""),
        "answers": {
            "display_role": display_role,
            "company_role": company_role,
            "job_title_role": title_role,
            "min_confidence": min_conf,
        },
        "new_issues": new_issues,
        "error": None,
    }


def maybe_adjudicate_identity(
    validation: OcrValidationResult,
    *,
    confidence: float,
    witness_text: str = "",
) -> tuple[dict[str, Any], float]:
    """
    Conditionally run Jev and return (extracted, confidence).

    Confidence is slightly reduced when Jev flags low confidence; unchanged when
    it applies a correction (rules already penalized).
    """
    extracted = validation.extracted
    if not should_run_jev_identity(validation, confidence=confidence):
        return extracted, confidence

    result = adjudicate_identity_fields(
        extracted,
        issues=validation.issues,
        witness_text=witness_text,
    )
    if result.get("error") or (
        (result.get("answers") or {}).get("min_confidence", 1.0) < _min_confidence()
        and not result.get("applied")
    ):
        # Keep needs_review; nudge confidence down a bit.
        confidence = round(max(0.0, float(confidence) - 0.08), 2)
    return extracted, confidence
