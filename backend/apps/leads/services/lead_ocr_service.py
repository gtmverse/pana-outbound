"""
Lead OCR service for business card / badge / employee ID extraction.

Routing (LEAD_OCR_PROVIDER):
  • auto   — OpenAI vision when OPENAI_API_KEY is set, else AWS Textract; vision failures fall back to Textract
  • vision — OpenAI vision only
  • textract — AWS Textract DetectDocumentText + regex parsing (legacy)
"""

from __future__ import annotations

import logging
import os
import re
from typing import List, Tuple

from botocore.config import Config
from django.conf import settings

from apps.leads.services.lead_vision_ocr_service import empty_extracted
from apps.leads.services.lead_ocr_contacts import apply_multi_contact_fields
from apps.leads.services.lead_ocr_identity import (
    correct_person_company_fields,
    looks_like_company,
    looks_like_ui_chrome,
    recoverable_person_name,
)
from apps.leads.services.lead_ocr_validate import (
    apply_mapping_confidence,
    validate_and_correct_extraction,
)
from apps.leads.validators import normalize_lead_website

logger = logging.getLogger(__name__)

# Regex patterns for Textract parsing
EMAIL_RE = re.compile(
    r'[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}',
    re.IGNORECASE,
)
# Single phones OR slash-grouped lines (kept intact for expand_phone_slash_group)
PHONE_CLUSTER_RE = re.compile(
    r'(?:\+?\d[\d\s\-\.\(\)]{5,}\d)'
    r'(?:\s*/\s*(?:\+?\d[\d\s\-\.\(\)]{1,}\d))+|'
    r'\+?[\d\s\-\.\(\)]{7,22}\d',
)
URL_RE = re.compile(
    r'https?://[^\s]+|www\.[^\s]+',
    re.IGNORECASE,
)

TITLE_KEYWORDS = [
    'manager', 'director', 'ceo', 'cto', 'cfo', 'vp', 'president',
    'engineer', 'developer', 'designer', 'analyst', 'consultant',
    'lead', 'head', 'chief', 'coordinator', 'specialist', 'associate',
]

_VISION_MIN_CONFIDENCE = 0.25


class LeadOcrService:
    """Extracts contact data from card images using vision AI and/or Textract."""

    def __init__(self):
        self.aws_region = os.getenv('AWS_REGION', 'us-east-1')
        self.aws_bucket = os.getenv('AWS_S3_BUCKET_NAME', 'mathiverse')
        self.provider = (
            getattr(settings, 'LEAD_OCR_PROVIDER', 'auto') or 'auto'
        ).strip().lower()

    def _vision_available(self) -> bool:
        return bool((getattr(settings, 'OPENAI_API_KEY', '') or '').strip())

    def _should_use_vision(self) -> bool:
        if self.provider == 'textract':
            return False
        if self.provider == 'vision':
            return True
        return self._vision_available()

    def _get_boto3_client(self):
        import boto3
        return boto3.client(
            'textract',
            region_name=self.aws_region,
            config=Config(signature_version='s3v4'),
        )

    def _download_from_s3(self, s3_key: str) -> bytes:
        import boto3
        s3 = boto3.client(
            's3',
            region_name=self.aws_region,
            config=Config(signature_version='s3v4'),
        )
        obj = s3.get_object(Bucket=self.aws_bucket, Key=s3_key)
        return obj['Body'].read()

    def _get_lines_from_textract(self, document_bytes: bytes) -> list[tuple[str, float]]:
        client = self._get_boto3_client()
        response = client.detect_document_text(Document={'Bytes': document_bytes})

        lines = []
        for block in response.get('Blocks', []):
            if block.get('BlockType') == 'LINE':
                text = (block.get('Text') or '').strip()
                conf = block.get('Confidence', 0) / 100.0
                if text:
                    lines.append((text, conf))
        return lines

    def _parse_textract_lines(self, lines: List[Tuple[str, float]]) -> dict:
        result = empty_extracted()
        result['card_type'] = 'unknown'
        full_text = ' '.join(t[0] for t in lines)
        # Also scan each line so slash-groups that span a single LINE are preserved
        line_texts = [t[0] for t in lines]

        emails = EMAIL_RE.findall(full_text)
        if emails:
            result['emails'] = [{'value': e, 'label': 'other'} for e in emails]
            result['email'] = emails[0]

        phone_clusters: list[str] = []
        for text in line_texts:
            phone_clusters.extend(PHONE_CLUSTER_RE.findall(text))
        if not phone_clusters:
            phone_clusters = PHONE_CLUSTER_RE.findall(full_text)
        # Prefer clusters that contain '/', then longer matches
        uniq_clusters: list[str] = []
        seen_c = set()
        for match in sorted(
            phone_clusters,
            key=lambda m: ('/' not in m, -len(m)),
        ):
            clean = re.sub(r'\s+', ' ', match.strip())
            if '@' in clean or len(clean) < 7:
                continue
            key = re.sub(r'\D', '', clean)
            if not key or key in seen_c:
                continue
            # Skip if this is a substring digits-only of an already kept longer cluster
            if any(key != k and key in k for k in seen_c):
                continue
            seen_c.add(key)
            uniq_clusters.append(clean)
        if uniq_clusters:
            result['phones'] = [{'value': c, 'type': 'unknown', 'label': ''} for c in uniq_clusters]
            result['phone'] = uniq_clusters[0]

        url_match = URL_RE.search(full_text)
        if url_match:
            result['website'] = normalize_lead_website(url_match.group(0))

        used_patterns = [result['email'], result['phone'], result['website']]
        remaining = []
        for text, _ in lines:
            skip = False
            for used in used_patterns:
                if used and used in text:
                    skip = True
                    break
            if not skip and text and len(text) > 1:
                if looks_like_ui_chrome(text):
                    continue
                remaining.append(text)

        name_line = None
        for text in remaining:
            words = text.split()
            if 2 <= len(words) <= 4 and '@' not in text and not re.search(r'\d{5,}', text):
                if looks_like_company(text) or looks_like_ui_chrome(text):
                    continue
                if any(kw in text.lower() for kw in TITLE_KEYWORDS):
                    continue
                name_line = text
                break

        # After skipping CTA chrome, the person line may be 1 word or 5+ words.
        if not name_line:
            for text in remaining:
                if looks_like_company(text) or looks_like_ui_chrome(text):
                    continue
                if any(kw in text.lower() for kw in TITLE_KEYWORDS):
                    continue
                if '@' in text or re.search(r'\d{5,}', text):
                    continue
                if recoverable_person_name(text):
                    name_line = text
                    break

        if name_line:
            parts = name_line.split(None, 1)
            result['first_name'] = parts[0][:150]
            result['last_name'] = (parts[1][:150] if len(parts) > 1 else '')
            result['display_name'] = name_line[:300]

        for text in remaining:
            if text == name_line:
                continue
            if looks_like_company(text):
                result['company'] = text[:150]
                break
        if not result['company'] and len(remaining) >= 2:
            idx = 1 if remaining[0] == name_line else 0
            if idx < len(remaining) and remaining[idx] != name_line:
                candidate = remaining[idx]
                if (
                    len(candidate) > 2
                    and '@' not in candidate
                    and not looks_like_ui_chrome(candidate)
                    and not any(kw in candidate.lower() for kw in TITLE_KEYWORDS)
                ):
                    result['company'] = candidate[:150]

        for text in remaining:
            if text in (name_line, result['company']):
                continue
            if any(kw in text.lower() for kw in TITLE_KEYWORDS):
                result['job_title'] = text[:150]
                break

        result = apply_multi_contact_fields(result)
        return correct_person_company_fields(result)

    def _extract_with_textract(self, document_bytes: bytes) -> tuple[dict, float]:
        lines = self._get_lines_from_textract(document_bytes)
        if not lines:
            return empty_extracted(), 0.0

        extracted = self._parse_textract_lines(lines)
        avg_conf = sum(conf for _, conf in lines) / len(lines)
        validation = validate_and_correct_extraction(extracted, apply_identity=True)
        confidence = apply_mapping_confidence(avg_conf, validation)
        return validation.extracted, confidence

    def _vision_result_usable(self, extracted: dict, confidence: float) -> bool:
        if confidence < _VISION_MIN_CONFIDENCE:
            return False
        identity_fields = (
            extracted.get('display_name'),
            extracted.get('first_name'),
            extracted.get('company'),
            extracted.get('email'),
            extracted.get('employee_id'),
        )
        return any(identity_fields)

    def _extract_with_vision(
        self,
        document_bytes: bytes,
        *,
        content_type: str,
    ) -> tuple[dict, float]:
        from apps.leads.services import lead_vision_ocr_service

        return lead_vision_ocr_service.extract_from_bytes(
            document_bytes,
            content_type=content_type,
        )

    def extract_from_bytes(
        self,
        document_bytes: bytes,
        *,
        content_type: str = 'image/jpeg',
    ) -> tuple[dict, float, str]:
        """
        Extract lead fields from document bytes (JPEG/PNG).
        Returns (extracted_dict, confidence, method) where method is 'vision' or 'textract'.
        """
        if self._should_use_vision():
            try:
                extracted, confidence = self._extract_with_vision(
                    document_bytes,
                    content_type=content_type,
                )
                if self._vision_result_usable(extracted, confidence):
                    return extracted, confidence, 'vision'
                logger.info(
                    'Vision OCR returned low confidence or sparse fields; falling back to Textract'
                )
            except Exception as exc:
                if self.provider == 'vision':
                    raise
                logger.warning('Vision OCR failed, falling back to Textract: %s', exc)

        extracted, confidence = self._extract_with_textract(document_bytes)
        return extracted, confidence, 'textract'

    def extract_from_s3(self, s3_key: str) -> tuple[dict, float, str]:
        file_bytes = self._download_from_s3(s3_key)
        return self.extract_from_bytes(file_bytes)
