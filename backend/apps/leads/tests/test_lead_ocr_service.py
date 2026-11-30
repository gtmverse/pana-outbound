from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from apps.leads.services.lead_ocr_service import LeadOcrService
from apps.leads.services.lead_vision_ocr_service import (
    normalize_vision_result,
    vision_confidence,
)


class LeadVisionNormalizeTests(SimpleTestCase):
    def test_normalizes_and_splits_name(self):
        result = normalize_vision_result({
            "display_name": "Jane Doe",
            "company": "Acme Corp",
            "card_type": "employee_id",
            "employee_id": "E-12345",
            "confidence": 0.91,
        })
        self.assertEqual(result["first_name"], "Jane")
        self.assertEqual(result["last_name"], "Doe")
        self.assertEqual(result["company"], "Acme Corp")
        self.assertEqual(result["card_type"], "employee_id")
        self.assertEqual(result["employee_id"], "E-12345")

    def test_adds_https_to_website(self):
        result = normalize_vision_result({
            "display_name": "Jane Doe",
            "website": "acme.com",
            "card_type": "business_card",
        })
        self.assertEqual(result["website"], "https://acme.com")

    def test_clears_invalid_website(self):
        result = normalize_vision_result({
            "display_name": "Jane Doe",
            "website": "https://acme.com/path with space",
            "card_type": "business_card",
        })
        self.assertEqual(result["website"], "")

    def test_strips_ocr_junk_from_website(self):
        result = normalize_vision_result({
            "display_name": "Jane Doe",
            "website": "• www.acme.com)",
            "card_type": "business_card",
        })
        self.assertEqual(result["website"], "https://www.acme.com")

    def test_dedupes_employee_id_from_phone(self):
        result = normalize_vision_result({
            "display_name": "Jane Doe",
            "employee_id": "9876543210",
            "phone": "9876543210",
            "card_type": "employee_id",
        })
        self.assertEqual(result["employee_id"], "9876543210")
        self.assertEqual(result["phone"], "")
        self.assertEqual(result.get("phones") or [], [])

    def test_invalid_card_type_defaults_to_unknown(self):
        result = normalize_vision_result({"card_type": "drivers_license"})
        self.assertEqual(result["card_type"], "unknown")

    def test_vision_confidence_prefers_model_score(self):
        extracted = {"display_name": "Jane Doe"}
        self.assertEqual(vision_confidence({"confidence": 0.88}, extracted), 0.88)


class LeadOcrRoutingTests(SimpleTestCase):
    @override_settings(OPENAI_API_KEY="", LEAD_OCR_PROVIDER="auto")
    @patch.object(LeadOcrService, "_extract_with_textract")
    def test_auto_without_openai_uses_textract(self, mock_textract):
        mock_textract.return_value = ({"display_name": "Textract Name"}, 0.8)
        service = LeadOcrService()
        extracted, confidence, method = service.extract_from_bytes(b"image")
        self.assertEqual(method, "textract")
        self.assertEqual(extracted["display_name"], "Textract Name")
        mock_textract.assert_called_once()

    @override_settings(OPENAI_API_KEY="sk-test", LEAD_OCR_PROVIDER="auto")
    @patch.object(LeadOcrService, "_extract_with_vision")
    def test_auto_with_openai_uses_vision(self, mock_vision):
        mock_vision.return_value = (
            {
                "first_name": "Jane",
                "last_name": "Doe",
                "display_name": "Jane Doe",
                "company": "Acme",
                "job_title": "",
                "email": "",
                "phone": "",
                "website": "",
                "employee_id": "",
                "card_type": "business_card",
            },
            0.9,
        )
        service = LeadOcrService()
        _, _, method = service.extract_from_bytes(b"image", content_type="image/png")
        self.assertEqual(method, "vision")
        mock_vision.assert_called_once()

    @override_settings(OPENAI_API_KEY="sk-test", LEAD_OCR_PROVIDER="auto")
    @patch.object(LeadOcrService, "_extract_with_textract")
    @patch.object(LeadOcrService, "_extract_with_vision")
    def test_auto_falls_back_when_vision_sparse(self, mock_vision, mock_textract):
        mock_vision.return_value = (
            {
                "first_name": "",
                "last_name": "",
                "display_name": "",
                "company": "",
                "job_title": "",
                "email": "",
                "phone": "",
                "website": "",
                "employee_id": "",
                "card_type": "unknown",
            },
            0.1,
        )
        mock_textract.return_value = ({"display_name": "Fallback"}, 0.7)
        service = LeadOcrService()
        extracted, _, method = service.extract_from_bytes(b"image")
        self.assertEqual(method, "textract")
        self.assertEqual(extracted["display_name"], "Fallback")

    @override_settings(OPENAI_API_KEY="sk-test", LEAD_OCR_PROVIDER="textract")
    @patch.object(LeadOcrService, "_extract_with_vision")
    @patch.object(LeadOcrService, "_extract_with_textract")
    def test_textract_provider_skips_vision(self, mock_textract, mock_vision):
        mock_textract.return_value = ({"display_name": "Only Textract"}, 0.75)
        service = LeadOcrService()
        _, _, method = service.extract_from_bytes(b"image")
        self.assertEqual(method, "textract")
        mock_vision.assert_not_called()
