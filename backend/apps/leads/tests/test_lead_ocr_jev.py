"""Gated Jev identity adjudication for lead OCR."""

from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from apps.leads.services.lead_ocr_jev import (
    adjudicate_identity_fields,
    should_run_jev_identity,
)
from apps.leads.services.lead_ocr_validate import (
    OcrValidationResult,
    validate_and_correct_extraction,
)


class ShouldRunJevIdentityTests(SimpleTestCase):
    @override_settings(LEAD_OCR_JEV_VALIDATE=False, TYPESAFE_API_KEY="")
    def test_disabled_when_flag_off(self):
        validation = validate_and_correct_extraction(
            {
                "display_name": "HDFC Bank",
                "company": "Ravi Kumar",
                "email": "ravi@gmail.com",
            }
        )
        self.assertFalse(should_run_jev_identity(validation, confidence=0.9))

    @override_settings(LEAD_OCR_JEV_VALIDATE=True, TYPESAFE_API_KEY="test-key")
    def test_runs_on_identity_trigger_codes(self):
        validation = OcrValidationResult(
            extracted={"display_name": "HDFC Bank", "company": "Ravi Kumar"},
            issues=[
                {
                    "code": "company_looks_like_person",
                    "field": "company",
                    "message": "x",
                    "severity": "warning",
                    "action": "flag",
                }
            ],
            needs_review=True,
        )
        self.assertTrue(should_run_jev_identity(validation, confidence=0.9))

    @override_settings(LEAD_OCR_JEV_VALIDATE=True, TYPESAFE_API_KEY="test-key")
    def test_skips_clean_high_confidence(self):
        validation = OcrValidationResult(
            extracted={
                "display_name": "Jane Doe",
                "company": "Acme Corp",
                "email": "jane@acme.com",
            },
            issues=[],
            needs_review=False,
        )
        self.assertFalse(should_run_jev_identity(validation, confidence=0.92))


class AdjudicateIdentityFieldsTests(SimpleTestCase):
    @override_settings(
        LEAD_OCR_JEV_VALIDATE=True,
        TYPESAFE_API_KEY="test-key",
        LEAD_OCR_JEV_MIN_CONFIDENCE=0.70,
    )
    @patch("apps.leads.services.lead_ocr_jev.jev_system_one")
    def test_swaps_person_and_company(self, mock_jev):
        mock_jev.return_value = {
            "model": "jev-1.13.0",
            "answers": {
                "display_role": {"choice": "company", "confidence": 0.91},
                "company_role": {"choice": "person", "confidence": 0.88},
                "job_title_role": {"choice": "empty", "confidence": 0.95},
            },
        }
        extracted = {
            "display_name": "HDFC Bank",
            "first_name": "HDFC",
            "last_name": "Bank",
            "company": "Ravi Kumar",
            "job_title": "",
            "email": "ravi@gmail.com",
        }
        result = adjudicate_identity_fields(extracted)
        self.assertTrue(result["applied"])
        self.assertEqual(extracted["display_name"], "Ravi Kumar")
        self.assertEqual(extracted["company"], "HDFC Bank")
        codes = {i["code"] for i in extracted["validation_issues"]}
        self.assertIn("jev_swapped_person_company", codes)
        self.assertIn("jev_identity_checked", codes)

    @override_settings(
        LEAD_OCR_JEV_VALIDATE=True,
        TYPESAFE_API_KEY="test-key",
        LEAD_OCR_JEV_MIN_CONFIDENCE=0.70,
    )
    @patch("apps.leads.services.lead_ocr_jev.jev_system_one")
    def test_moves_job_title_out_of_company(self, mock_jev):
        mock_jev.return_value = {
            "model": "jev-1.13.0",
            "answers": {
                "display_role": {"choice": "person", "confidence": 0.9},
                "company_role": {"choice": "job_title", "confidence": 0.85},
                "job_title_role": {"choice": "empty", "confidence": 0.9},
            },
        }
        extracted = {
            "display_name": "Priya Shah",
            "company": "Managing Partner",
            "job_title": "",
        }
        result = adjudicate_identity_fields(extracted)
        self.assertTrue(result["applied"])
        self.assertEqual(extracted["job_title"], "Managing Partner")
        self.assertEqual(extracted["company"], "")
        codes = {i["code"] for i in extracted["validation_issues"]}
        self.assertIn("jev_company_was_job_title", codes)

    @override_settings(
        LEAD_OCR_JEV_VALIDATE=True,
        TYPESAFE_API_KEY="test-key",
        LEAD_OCR_JEV_MIN_CONFIDENCE=0.90,
    )
    @patch("apps.leads.services.lead_ocr_jev.jev_system_one")
    def test_low_confidence_does_not_remap(self, mock_jev):
        mock_jev.return_value = {
            "model": "jev-1.13.0",
            "answers": {
                "display_role": {"choice": "company", "confidence": 0.55},
                "company_role": {"choice": "person", "confidence": 0.50},
                "job_title_role": {"choice": "empty", "confidence": 0.80},
            },
        }
        extracted = {
            "display_name": "HDFC Bank",
            "company": "Ravi Kumar",
            "job_title": "",
        }
        result = adjudicate_identity_fields(extracted)
        self.assertFalse(result["applied"])
        self.assertEqual(extracted["display_name"], "HDFC Bank")
        self.assertEqual(extracted["company"], "Ravi Kumar")
        self.assertTrue(extracted.get("needs_review"))
        codes = {i["code"] for i in extracted["validation_issues"]}
        self.assertIn("jev_identity_low_confidence", codes)

    @override_settings(LEAD_OCR_JEV_VALIDATE=True, TYPESAFE_API_KEY="test-key")
    @patch("apps.leads.services.lead_ocr_jev.jev_system_one")
    def test_api_failure_is_soft(self, mock_jev):
        mock_jev.side_effect = RuntimeError("Jev API 503: unavailable")
        extracted = {
            "display_name": "HDFC Bank",
            "company": "Ravi Kumar",
        }
        result = adjudicate_identity_fields(extracted)
        self.assertFalse(result["applied"])
        self.assertIn("503", result["error"] or "")
        codes = {i["code"] for i in extracted["validation_issues"]}
        self.assertIn("jev_identity_failed", codes)
