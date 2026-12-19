"""FERNET_KEY handling in settings: pasted values are cleaned, bad keys named."""

from cryptography.fernet import Fernet
from django.test import SimpleTestCase

from project.settings.base import _usable_env_secret, fernet_key_problem


class FernetKeySettingsTests(SimpleTestCase):
    def setUp(self):
        self.key = Fernet.generate_key().decode()

    def test_pasted_quotes_and_whitespace_are_dropped(self):
        for raw in (f'"{self.key}"', f"'{self.key}'", f"  {self.key}\n"):
            cleaned = _usable_env_secret(raw)
            self.assertEqual(cleaned, self.key)
            self.assertEqual(fernet_key_problem(cleaned), "")

    def test_unexpanded_railway_reference_counts_as_missing(self):
        self.assertEqual(_usable_env_secret("${{outbound-api.FERNET_KEY}}"), "")

    def test_wrong_secret_is_reported_with_its_length(self):
        wrong = "x" * 96  # e.g. another service's secret pasted by mistake
        self.assertIn("96 characters", fernet_key_problem(wrong))
        self.assertIn("44-character", fernet_key_problem(wrong))
