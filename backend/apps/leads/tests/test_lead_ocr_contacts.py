"""Tests for multi-email / multi-phone OCR contact normalization."""

from django.test import SimpleTestCase

from apps.leads.services.lead_ocr_contacts import (
    apply_multi_contact_fields,
    expand_phone_slash_group,
    extras_for_lead,
    infer_phone_type,
    normalize_email_entries,
    normalize_phone_entries,
    pick_primary_phone,
)
from apps.leads.services.lead_vision_ocr_service import normalize_vision_result


class PhoneSlashExpansionTests(SimpleTestCase):
    def test_suffix_digits_expand_to_full_numbers(self):
        phones = expand_phone_slash_group("+91 98765 43210 / 11 / 12")
        values = [p["value"] for p in phones]
        digs = ["".join(c for c in v if c.isdigit()) for v in values]
        self.assertEqual(len(phones), 3)
        self.assertIn("919876543210", digs)
        self.assertIn("919876543211", digs)
        self.assertIn("919876543212", digs)

    def test_two_full_numbers_separated_by_slash(self):
        phones = expand_phone_slash_group("+91 98765 43210 / +91 90000 00002")
        self.assertEqual(len(phones), 2)
        digs = {"".join(c for c in p["value"] if c.isdigit()) for p in phones}
        self.assertEqual(digs, {"919876543210", "919000000002"})

    def test_three_full_numbers(self):
        phones = expand_phone_slash_group(
            "+91 98765 43210 / +91 90000 00002 / +91 91111 11111"
        )
        self.assertEqual(len(phones), 3)

    def test_landline_with_suffix(self):
        phones = expand_phone_slash_group("022-1234 5678 / 5679")
        self.assertEqual(len(phones), 2)
        digs = ["".join(c for c in p["value"] if c.isdigit()) for p in phones]
        self.assertEqual(digs[0], "02212345678")
        self.assertEqual(digs[1], "02212345679")
        self.assertEqual(phones[0]["type"], "landline")

    def test_whatsapp_label(self):
        phones = expand_phone_slash_group("WhatsApp: +91 98765 43210")
        self.assertEqual(len(phones), 1)
        self.assertEqual(phones[0]["type"], "whatsapp")

    def test_infer_indian_mobile(self):
        self.assertEqual(
            infer_phone_type("+91 98765 43210", value="+91 98765 43210"),
            "mobile",
        )

    def test_infer_landline_std(self):
        self.assertEqual(
            infer_phone_type("044-2345 6789", value="044-2345 6789"),
            "landline",
        )


class MultiContactNormalizeTests(SimpleTestCase):
    def test_normalize_phone_entries_from_list(self):
        phones = normalize_phone_entries(
            [
                {"value": "+91 98765 43210 / 11", "type": "mobile"},
                {"value": "022 1234 5678", "type": "landline"},
            ]
        )
        self.assertGreaterEqual(len(phones), 3)
        self.assertEqual(pick_primary_phone(phones), phones[0]["value"])
        # mobile/whatsapp preferred over landline
        primary = pick_primary_phone(phones)
        primary_type = next(p["type"] for p in phones if p["value"] == primary)
        self.assertIn(primary_type, ("mobile", "whatsapp", "unknown"))

    def test_normalize_emails(self):
        emails = normalize_email_entries(
            [
                {"value": "work@acme.com", "label": "work"},
                {"value": "me@gmail.com", "label": "personal"},
                "work@acme.com",
            ]
        )
        self.assertEqual(len(emails), 2)
        self.assertEqual(emails[0]["value"], "work@acme.com")

    def test_apply_multi_contact_sets_primaries(self):
        result = apply_multi_contact_fields(
            {
                "emails": [
                    {"value": "a@x.com", "label": "personal"},
                    {"value": "b@co.com", "label": "work"},
                ],
                "phones": [
                    {"value": "022-1111 2222", "type": "landline"},
                    {"value": "+91 90000 00001", "type": "mobile"},
                ],
                "address": {
                    "street": "12 MG Road",
                    "city": "Bengaluru",
                    "state": "KA",
                    "country": "India",
                },
            }
        )
        self.assertEqual(result["email"], "b@co.com")
        self.assertTrue(result["phone"])
        self.assertEqual(result["address"]["city"], "Bengaluru")
        extras = extras_for_lead(result)
        self.assertEqual(len(extras["additional_emails"]), 1)
        self.assertEqual(extras["city"], "Bengaluru")
        self.assertIn("12 MG Road", extras["address"])

    def test_vision_normalize_expands_slash_phones(self):
        result = normalize_vision_result(
            {
                "display_name": "Jane Doe",
                "email": "jane@acme.com",
                "phones": [
                    {
                        "value": "+91 98765 43210 / +91 90000 00002",
                        "type": "mobile",
                    }
                ],
                "card_type": "business_card",
                "confidence": 0.9,
            }
        )
        self.assertEqual(result["email"], "jane@acme.com")
        self.assertEqual(len(result["phones"]), 2)
        self.assertTrue(result["phone"])
        extras = extras_for_lead(result)
        self.assertEqual(len(extras["additional_phones"]), 1)
