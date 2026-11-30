"""Tests for composition validator and builder."""

from django.test import TestCase

from apps.social_cards.services.composition_builder import (
    build_composition_from_legacy_card,
    patch_composition_node,
)
from apps.social_cards.services.composition_validator import validate_composition


class CompositionValidatorTests(TestCase):
    def test_valid_minimal_composition(self):
        comp = build_composition_from_legacy_card(
            content={"headline": "Hello", "cta_label": "Go"},
            branding={"accent": "#7c3aed"},
        )
        errors = validate_composition(comp)
        self.assertEqual(errors, [])

    def test_rejects_mixed_node(self):
        comp = build_composition_from_legacy_card(content={}, branding={})
        comp["tree"]["type"] = "Stack"
        comp["tree"]["component"] = "HeadlineHeroLight"
        errors = validate_composition(comp)
        self.assertTrue(any("both" in e for e in errors))

    def test_patch_node(self):
        comp = build_composition_from_legacy_card(
            content={"headline": "Old"},
            branding={},
        )

        def find_headline(node):
            if node.get("id") == "headline":
                return node
            for child in node.get("children") or []:
                found = find_headline(child)
                if found:
                    return found
            return None

        updated = patch_composition_node(comp, "headline", {"text": "New"})
        headline = find_headline(updated["tree"])
        self.assertIsNotNone(headline)
        self.assertEqual(headline["props"]["text"], "New")

    def test_solid_center_recipe(self):
        comp = build_composition_from_legacy_card(
            content={
                "headline": "Hello",
                "recipe": {"id": "networking_center_solid"},
            },
            branding={"accent": "#2563eb"},
        )
        self.assertEqual(validate_composition(comp), [])
        self.assertNotIn("BgPhotoFullBleed", str(comp))
        self.assertIn("BgSolidColor", str(comp))

    def test_gradient_center_recipe(self):
        comp = build_composition_from_legacy_card(
            content={
                "headline": "Hello",
                "recipe": {"id": "networking_center_gradient"},
            },
            branding={"accent": "#ec4899"},
        )
        self.assertEqual(validate_composition(comp), [])
        self.assertIn("BgAccentGradient", str(comp))

    def test_gradient_left_recipe(self):
        comp = build_composition_from_legacy_card(
            content={
                "headline": "Hello",
                "recipe": {"id": "networking_gradient_left"},
            },
            branding={"accent": "#7c3aed"},
        )
        self.assertEqual(validate_composition(comp), [])
        self.assertIn("BgAccentGradient", str(comp))
        self.assertNotIn("BgPhotoFullBleed", str(comp))
