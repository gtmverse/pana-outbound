from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError

from apps.workspaces.currency_field_validation import (
    validate_currency_name,
    validate_currency_symbol,
)


class CurrencySymbolValidationTests(SimpleTestCase):
    def test_accepts_common_symbols(self):
        for symbol in ("$", "€", "£", "¥", "₹", "USD", "CHF", "kr"):
            self.assertEqual(validate_currency_symbol(symbol), symbol)

    def test_strips_whitespace(self):
        self.assertEqual(validate_currency_symbol("  ₹  "), "₹")

    def test_rejects_empty(self):
        with self.assertRaises(ValidationError):
            validate_currency_symbol("   ")

    def test_rejects_too_long(self):
        with self.assertRaises(ValidationError):
            validate_currency_symbol("A" * 17)

    def test_rejects_html_like_content(self):
        with self.assertRaises(ValidationError):
            validate_currency_symbol("<script>")


class CurrencyNameValidationTests(SimpleTestCase):
    def test_accepts_normal_names(self):
        self.assertEqual(validate_currency_name("US Dollar"), "US Dollar")

    def test_strips_whitespace(self):
        self.assertEqual(validate_currency_name("  Euro  "), "Euro")

    def test_rejects_empty(self):
        with self.assertRaises(ValidationError):
            validate_currency_name("")

    def test_rejects_too_long(self):
        with self.assertRaises(ValidationError):
            validate_currency_name("A" * 129)

    def test_rejects_control_characters(self):
        with self.assertRaises(ValidationError):
            validate_currency_name("Bad\x00Name")
