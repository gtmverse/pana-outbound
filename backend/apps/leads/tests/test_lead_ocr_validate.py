"""Tests for deterministic OCR field validation."""

from django.test import SimpleTestCase

from apps.leads.services.lead_ocr_validate import (
    apply_mapping_confidence,
    should_run_second_pass,
    validate_and_correct_extraction,
)
from apps.leads.services.lead_vision_ocr_service import normalize_vision_result


class LeadOcrValidateTests(SimpleTestCase):
    def test_clears_company_that_is_a_phone(self):
        result = validate_and_correct_extraction(
            {
                "display_name": "Jane Doe",
                "company": "+91 98765 43210",
                "email": "jane@acme.com",
                "phone": "",
            }
        )
        # Phone cleared from company; work email domain may refill company.
        self.assertEqual(result.extracted["phone"], "+91 98765 43210")
        self.assertNotEqual(result.extracted["company"], "+91 98765 43210")
        codes = {i["code"] for i in result.issues}
        self.assertIn("company_was_phone", codes)

    def test_clears_company_that_is_email(self):
        result = validate_and_correct_extraction(
            {
                "display_name": "Jane Doe",
                "company": "jane@acme.com",
                "email": "",
            }
        )
        self.assertEqual(result.extracted["email"], "jane@acme.com")
        self.assertNotEqual(result.extracted["company"], "jane@acme.com")
        codes = {i["code"] for i in result.issues}
        self.assertIn("company_was_email", codes)

    def test_moves_city_out_of_company(self):
        result = validate_and_correct_extraction(
            {
                "display_name": "Balaji Bhagawan",
                "company": "Chennai",
                # Consumer email — no domain-based company refill
                "email": "balaji@gmail.com",
            }
        )
        self.assertEqual(result.extracted["company"], "")
        address = result.extracted.get("address") or {}
        self.assertEqual(address.get("city"), "Chennai")
        codes = {i["code"] for i in result.issues}
        self.assertIn("company_was_city", codes)

    def test_website_that_is_email_remapped(self):
        result = validate_and_correct_extraction(
            {
                "display_name": "Jane Doe",
                "company": "Acme",
                "website": "jane@acme.com",
                "email": "",
            }
        )
        self.assertEqual(result.extracted["website"], "")
        self.assertEqual(result.extracted["email"], "jane@acme.com")

    def test_job_title_that_is_company_remapped(self):
        result = validate_and_correct_extraction(
            {
                "display_name": "Jane Doe",
                "company": "",
                "job_title": "Acme Pvt Ltd",
                "email": "jane@gmail.com",
            }
        )
        self.assertEqual(result.extracted["job_title"], "")
        self.assertEqual(result.extracted["company"], "Acme Pvt Ltd")

    def test_job_title_org_preferred_over_short_domain_guess(self):
        result = validate_and_correct_extraction(
            {
                "display_name": "Jane Doe",
                "company": "",
                "job_title": "Acme Technologies Pvt Ltd",
                "email": "jane@acme.com",
            }
        )
        self.assertEqual(result.extracted["job_title"], "")
        self.assertIn("Acme Technologies", result.extracted["company"])

    def test_swaps_person_company_and_records_issue(self):
        result = validate_and_correct_extraction(
            {
                "display_name": "SHYAM GROUP",
                "company": "BALAJI BHAGAWAN",
                "email": "balaji.kb@shyam-group.com",
            }
        )
        self.assertEqual(result.extracted["display_name"], "BALAJI BHAGAWAN")
        self.assertEqual(result.extracted["company"], "SHYAM GROUP")
        codes = {i["code"] for i in result.issues}
        self.assertIn("person_company_corrected", codes)

    def test_flags_residual_company_as_person(self):
        result = validate_and_correct_extraction(
            {
                "display_name": "Jane Doe",
                # Looks like person, no org tokens — identity won't auto-swap
                "company": "John Smith",
                "email": "jane@gmail.com",
            }
        )
        codes = {i["code"] for i in result.issues}
        self.assertIn("company_looks_like_person", codes)
        self.assertTrue(result.needs_review)

    def test_mapping_confidence_applies_penalty(self):
        validation = validate_and_correct_extraction(
            {
                "display_name": "Jane Doe",
                "company": "9876543210",
                "email": "jane@acme.com",
            }
        )
        score = apply_mapping_confidence(0.95, validation)
        self.assertLess(score, 0.95)

    def test_should_run_second_pass_on_errors(self):
        validation = validate_and_correct_extraction(
            {
                "display_name": "Jane Doe",
                "company": "John Smith",
                "email": "jane@gmail.com",
            }
        )
        self.assertTrue(should_run_second_pass(validation, confidence=0.9))

    def test_normalize_vision_attaches_validation_meta(self):
        result = normalize_vision_result(
            {
                "display_name": "Jane Doe",
                "company": "Chennai",
                "email": "jane@gmail.com",
                "card_type": "business_card",
            }
        )
        self.assertEqual(result["company"], "")
        self.assertTrue(result.get("validation_issues"))
        self.assertIn("needs_review", result)
