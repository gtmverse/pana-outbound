"""Golden composition example tests."""

import unittest

from django.test import SimpleTestCase

from apps.social_cards.services.golden_examples import (
    build_all_golden_drafts,
    validate_golden_drafts,
)


class GoldenExamplesTests(SimpleTestCase):
    def test_all_golden_drafts_validate(self):
        errors = validate_golden_drafts()
        self.assertEqual(errors, [], "\n".join(errors))

    def test_expected_templates_present(self):
        drafts = build_all_golden_drafts()
        for key in (
            "countdown",
            "speakers_lineup",
            "event_announcement",
            "agenda_overview",
            "venue_spotlight",
            "social_proof",
            "last_call",
            "workshop",
            "custom_gradient",
            "custom_photo",
        ):
            self.assertIn(key, drafts)

    def test_social_proof_has_stat_pills(self):
        comp = build_all_golden_drafts()["social_proof"]["composition"]
        self.assertIn("StatPillRow", str(comp))
        self.assertIn("BgMeshGradient", str(comp))

    def test_last_call_has_urgency_components(self):
        comp = build_all_golden_drafts()["last_call"]["composition"]
        for needle in ("CtaUrgentOrange", "ConfettiOverlay", "ProgressBar"):
            self.assertIn(needle, str(comp))


if __name__ == "__main__":
    unittest.main()
