"""
Vision AI extraction for business cards, event badges, and employee ID cards.
Uses OpenAI vision models via common.openai_vision.
"""

from __future__ import annotations

import json
import logging
import re

from django.conf import settings

from apps.leads.services.lead_ocr_contacts import apply_multi_contact_fields
from apps.leads.services.lead_ocr_validate import (
    apply_mapping_confidence,
    should_run_second_pass,
    validate_and_correct_extraction,
)
from apps.leads.validators import normalize_lead_website
from common.openai_vision import openai_vision_json

logger = logging.getLogger(__name__)

_CARD_TYPES = frozenset({
    "business_card",
    "employee_id",
    "event_badge",
    "unknown",
})

_EMPTY_EXTRACTED = {
    "first_name": "",
    "last_name": "",
    "display_name": "",
    "company": "",
    "job_title": "",
    "email": "",
    "phone": "",
    "emails": [],
    "phones": [],
    "address": {
        "street": "",
        "city": "",
        "state": "",
        "postal": "",
        "country": "",
        "raw": "",
    },
    "website": "",
    "employee_id": "",
    "card_type": "unknown",
}

_SYSTEM_PROMPT = """You are a high-accuracy contact extraction engine for photos of business cards, event badges, and employee ID cards.

ACCURACY IS MORE IMPORTANT THAN COMPLETENESS.
Never invent, autocomplete, or guess email, phone, website, or names that are not clearly visible.
If a field is ambiguous, return an empty string / empty array instead of guessing.
Return JSON only — no markdown, no explanations, no extra keys.

Before assigning fields, internally classify each visible text as PERSON, COMPANY, JOB TITLE, ADDRESS, PHONE, EMAIL, WEBSITE, or ID. Cross-check related fields. Do not output that reasoning.

Evidence hierarchy (strongest → weakest):
1. Explicit labels (Name, Company, Designation, Mobile, Email, Address).
2. Semantic relationships (a line next to a job title is usually the person).
3. Logo / brand mark proximity (usually the employer).
4. Work email domain or website supporting the employer.
5. Layout and typography.
6. Font size alone — WEAKEST. Never map a field using size or centering alone.
Do NOT assume "largest centered text = person". Company names are often larger than the person.

Person vs company (critical — never swap):
- display_name / first_name / last_name = the individual only (e.g. "S P A. Varadhan", "BALAJI BHAGAWAN").
- company = employer / brand / institution only (e.g. "Indian Bank", "SHYAM GROUP").
- Job title under a line strongly supports that line as the person.
- Corporate suffixes (Ltd, Pvt Ltd, Inc, LLC, LLP, Corp, Bank, Group, Industries, Technologies, Solutions, University, Hospital, Foundation) indicate organization, not a person.
- Initials in a person name are still the person, not the company.
- Ignore UI buttons and CTAs. "Save Contact", "Connect", "Add to Contacts", "Share", and similar pills are not the person name and not the company.
- Prefer work email / website domain as supporting evidence for company when the brand is logo-only (indianbank.co.in → Indian Bank).
- Do not invent a company solely from an email domain when no brand is visible.
- When multiple orgs appear (partners, dual brands, certifications), pick the person's employer using role, email domain, website, and logo relationship — not the first or largest logo.

Event badges / IDs:
- Ignore QR codes, barcodes, booth numbers, Wi-Fi text, and role chrome like ATTENDEE / EXHIBITOR / SPEAKER / VISITOR unless clearly an employee/staff ID.
- Prefer the large person name + organization; full postal address is often absent on badges.

Phones and emails:
- Capture EVERY distinct email into emails[] as {value, label} with label work|personal|other.
- Capture EVERY distinct phone into phones[] as {value, type, label}.
- type: mobile|landline|whatsapp|fax|unknown.
- Prefer landline for office/STD/area-code numbers; mobile for cell; whatsapp when labeled WA/WhatsApp.
- Slash-grouped numbers (e.g. "+91 98765 43210 / 11 / 12") must keep the FULL raw line in phones[].value.
- Flat email / phone = best primary (work email; mobile/whatsapp over landline).

Address:
- address.{street,city,state,postal,country} when readable; always set address.raw when any address is visible.
- Never put a city-only line, phone, or person name into company.

employee_id: badge / staff / employee codes only — never phone, postal, GST, or tax IDs.
card_type: business_card | employee_id | event_badge | unknown.
confidence: 0.0–1.0 for FINAL FIELD MAPPING certainty (not just image clarity). Lower confidence when person/company mapping is ambiguous even if the photo is sharp."""

_USER_PROMPT = """Analyze this card image. Classify visible text by meaning first (person, company, job title, address, phone, email, website, ID), then map fields.

Do not map text based only on font size, position, or visual prominence.
Cross-check person name against job title, branding, email domain, website, and layout.
If ambiguous, leave the field empty rather than guessing.

Return JSON with exactly these keys:
first_name, last_name, display_name, company, job_title,
email, phone, emails, phones, address, website, employee_id, card_type, confidence

emails: array of {value, label} where label is work|personal|other
phones: array of {value, type, label} where type is mobile|landline|whatsapp|fax|unknown
address: {street, city, state, postal, country, raw}"""

_VALIDATOR_SYSTEM_PROMPT = """You validate and correct contact fields extracted from a business card, event badge, or employee ID photo.

You receive the original image plus a candidate JSON. Correct ONLY fields that are clearly wrong based on visible evidence.
Never invent missing data. Prefer empty strings over guesses.
Focus especially on: person↔company swaps, company↔address/city swaps, job_title↔company, website↔email, phone↔employee_id.
Return JSON only with the same schema as the candidate, plus optional "corrections" (array of short strings describing changes)."""


def empty_extracted() -> dict:
    base = dict(_EMPTY_EXTRACTED)
    base["emails"] = []
    base["phones"] = []
    base["address"] = dict(_EMPTY_EXTRACTED["address"])
    return base


def _strip_meta(extracted: dict) -> dict:
    """Fields used only for audit — kept on scan items, not required for model I/O."""
    return {
        k: v
        for k, v in (extracted or {}).items()
        if k not in ("validation_issues", "needs_review", "corrections")
    }


def normalize_vision_result(raw: dict, *, apply_validation: bool = True) -> dict:
    """Map and sanitize model output into the lead OCR field shape."""
    result = empty_extracted()

    scalar_keys = (
        "first_name",
        "last_name",
        "display_name",
        "company",
        "job_title",
        "email",
        "phone",
        "website",
        "employee_id",
    )
    for key in scalar_keys:
        value = raw.get(key)
        if value is None:
            continue
        result[key] = str(value).strip()

    if isinstance(raw.get("emails"), list):
        result["emails"] = raw["emails"]
    if isinstance(raw.get("phones"), list):
        result["phones"] = raw["phones"]
    if isinstance(raw.get("address"), (dict, str)):
        result["address"] = raw["address"]

    card_type = str(raw.get("card_type") or "unknown").strip().lower()
    result["card_type"] = card_type if card_type in _CARD_TYPES else "unknown"

    max_lengths = {
        "first_name": 150,
        "last_name": 150,
        "display_name": 300,
        "company": 150,
        "job_title": 150,
        "email": 254,
        "phone": 50,
        "website": 500,
        "employee_id": 100,
    }
    for key, limit in max_lengths.items():
        if result[key]:
            result[key] = result[key][:limit]

    if not result["display_name"] and (result["first_name"] or result["last_name"]):
        result["display_name"] = f"{result['first_name']} {result['last_name']}".strip()[:300]

    if not result["first_name"] and result["display_name"]:
        parts = result["display_name"].split(None, 1)
        result["first_name"] = parts[0][:150]
        if len(parts) > 1:
            result["last_name"] = parts[1][:150]

    result["website"] = normalize_lead_website(result.get("website"))

    result = apply_multi_contact_fields(result)

    # Prefer shared validation module (includes identity correction + conflict rules).
    if apply_validation:
        validated = validate_and_correct_extraction(result, apply_identity=True)
        return validated.extracted

    # Legacy path: employee ID / phone dedupe only
    if result["employee_id"] and result["phone"]:
        emp_digits = re.sub(r"\D", "", result["employee_id"])
        phone_digits = re.sub(r"\D", "", result["phone"])
        if emp_digits and emp_digits == phone_digits:
            result["phone"] = ""
            result["phones"] = [
                p
                for p in (result.get("phones") or [])
                if re.sub(r"\D", "", p.get("value") or "") != emp_digits
            ]

    return result


def vision_confidence(raw: dict, extracted: dict) -> float:
    """Prefer model-reported confidence; fall back to field coverage."""
    try:
        model_conf = float(raw.get("confidence", 0))
        if 0 <= model_conf <= 1:
            return round(model_conf, 2)
    except (TypeError, ValueError):
        pass

    key_fields = (
        "display_name",
        "company",
        "email",
        "phone",
        "employee_id",
    )
    filled = sum(1 for key in key_fields if extracted.get(key))
    return round(filled / len(key_fields), 2)


def _second_pass_enabled() -> bool:
    return bool(getattr(settings, "LEAD_OCR_SECOND_PASS", False))


def _run_second_pass_validator(
    *,
    document_bytes: bytes,
    content_type: str,
    candidate: dict,
) -> dict | None:
    """Ask vision to correct only clearly wrong mappings. Returns raw JSON or None."""
    payload = _strip_meta(candidate)
    user_text = (
        "Validate this candidate extraction against the card image. "
        "Correct only clearly wrong field mappings. Return the full corrected JSON.\n\n"
        f"Candidate JSON:\n{json.dumps(payload, ensure_ascii=False)}"
    )
    try:
        return openai_vision_json(
            system=_VALIDATOR_SYSTEM_PROMPT,
            user_text=user_text,
            image_bytes=document_bytes,
            content_type=content_type,
            model=getattr(settings, "LEAD_OCR_VISION_MODEL", None),
        )
    except Exception:
        logger.exception("Lead OCR second-pass validator failed")
        return None


def extract_from_bytes(
    document_bytes: bytes, *, content_type: str = "image/jpeg"
) -> tuple[dict, float]:
    """
    Extract lead fields using OpenAI vision.
    Returns (extracted_dict, confidence) where confidence reflects mapping quality.
    """
    raw = openai_vision_json(
        system=_SYSTEM_PROMPT,
        user_text=_USER_PROMPT,
        image_bytes=document_bytes,
        content_type=content_type,
        model=getattr(settings, "LEAD_OCR_VISION_MODEL", None),
    )
    if not isinstance(raw, dict):
        raw = {}

    # Normalize without final validation first so we can score, then optionally re-validate.
    normalized = normalize_vision_result(raw, apply_validation=False)
    validation = validate_and_correct_extraction(normalized, apply_identity=True)
    extracted = validation.extracted
    model_conf = vision_confidence(raw, extracted)
    confidence = apply_mapping_confidence(model_conf, validation)

    if _second_pass_enabled() and should_run_second_pass(
        validation, confidence=confidence
    ):
        corrected_raw = _run_second_pass_validator(
            document_bytes=document_bytes,
            content_type=content_type,
            candidate=extracted,
        )
        if isinstance(corrected_raw, dict) and corrected_raw:
            normalized2 = normalize_vision_result(corrected_raw, apply_validation=False)
            validation2 = validate_and_correct_extraction(
                normalized2, apply_identity=True
            )
            # Keep second-pass issues plus a note that validator ran
            issues = list(validation2.issues)
            issues.append(
                {
                    "code": "second_pass_applied",
                    "field": "confidence",
                    "message": "Vision validator pass applied",
                    "severity": "info",
                    "action": "flag",
                }
            )
            extracted = validation2.extracted
            extracted["validation_issues"] = issues
            extracted["needs_review"] = validation2.needs_review
            model_conf2 = vision_confidence(corrected_raw, extracted)
            confidence = apply_mapping_confidence(model_conf2, validation2)

    return extracted, confidence
