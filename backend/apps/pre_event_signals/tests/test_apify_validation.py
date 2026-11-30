from django.test import TestCase

from apps.pre_event_signals.services.apify_validation import validate_actor_output


class ApifyValidationTests(TestCase):
    def test_empty_results_invalid(self):
        result = validate_actor_output([], ["text"], "test/actor")
        self.assertFalse(result["valid"])
        self.assertEqual(result["reason"], "empty_results")

    def test_low_author_coverage_invalid(self):
        raw = [
            {"text": "hello"},
            {"text": "world"},
            {"text": "third", "author": {"name": "Jane"}},
        ]
        result = validate_actor_output(raw, ["text", "author"], "test/actor")
        self.assertFalse(result["valid"])
        self.assertIn("author", result["low_coverage_fields"])

    def test_good_coverage_valid(self):
        raw = [
            {"text": "a", "author": {"name": "A", "profile_url": "https://linkedin.com/in/a"}},
            {"text": "b", "profileUrl": "https://linkedin.com/in/b"},
        ]
        result = validate_actor_output(raw, ["text", "author"], "test/actor")
        self.assertTrue(result["valid"])
