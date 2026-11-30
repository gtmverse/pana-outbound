"""Tests for prompt-driven accent color resolution."""

from django.test import TestCase

from apps.social_cards.services.color_resolver import resolve_accent_color
from apps.social_cards.services.composition_builder import apply_gradient_template_if_needed


class ColorResolverTests(TestCase):
    def test_purple_prompt(self):
        self.assertEqual(
            resolve_accent_color("Background purple with white gradient"),
            "#7c3aed",
        )

    def test_red_prompt(self):
        self.assertEqual(
            resolve_accent_color("Background red with white gradient. No photo."),
            "#ef4444",
        )

    def test_purple_to_red_transition(self):
        self.assertEqual(
            resolve_accent_color("Change purple to red gradient"),
            "#ef4444",
        )

    def test_hex_in_prompt(self):
        self.assertEqual(resolve_accent_color("Use accent #10b981 for gradient"), "#10b981")

    def test_branding_fallback_when_no_color_in_prompt(self):
        self.assertEqual(
            resolve_accent_color(
                "Shorter headline please",
                branding_accent="#ef4444",
            ),
            "#ef4444",
        )

    def test_sync_accent_on_refine_without_gradient_word(self):
        from apps.social_cards.services.prompt_image import sync_accent_from_prompt

        comp = {
            "theme": {"accent": "#7c3aed"},
            "tree": {
                "id": "root",
                "type": "Layer",
                "children": [
                    {
                        "id": "bg",
                        "component": "BgAccentGradient",
                        "props": {"accent": "#7c3aed", "variant": "bold"},
                    },
                ],
            },
        }
        updated = sync_accent_from_prompt(comp, "make it red")
        self.assertEqual(updated["theme"]["accent"], "#ef4444")
        self.assertEqual(updated["tree"]["children"][0]["props"]["accent"], "#ef4444")

    def test_apply_gradient_template_uses_red(self):
        prompt = "Background red with white gradient. No photo. Headline Join leaders."
        out = apply_gradient_template_if_needed(
            {"version": 1, "assets": {}, "image_requests": [], "tree": {"id": "root", "type": "Layer", "children": []}},
            headline="Join leaders",
            subheadline="",
            cta_label="Register",
            accent="#7c3aed",
            export_size="1080x1080",
            user_prompt=prompt,
        )
        self.assertEqual(out["theme"]["accent"], "#ef4444")
        self.assertEqual(out["tree"]["children"][0]["props"]["accent"], "#ef4444")
