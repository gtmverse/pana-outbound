"""Tests for solid background prompts."""

from django.test import TestCase

from apps.social_cards.services.color_resolver import resolve_solid_background_color
from apps.social_cards.services.composition_builder import apply_solid_template_if_needed
from apps.social_cards.services.prompt_image import (
    enforce_solid_background,
    inject_image_requests,
    prompt_wants_gradient_background,
    prompt_wants_solid_background,
)
from apps.social_cards.services.social_card_generator import _finalize_composition


class SolidBackgroundTests(TestCase):
    def test_detects_solid_prompt(self):
        self.assertTrue(prompt_wants_solid_background("Solid red background. No photo."))
        self.assertFalse(prompt_wants_solid_background("Red with white gradient. No photo."))
        self.assertFalse(prompt_wants_gradient_background("Solid red background. No photo."))

    def test_resolve_solid_red(self):
        self.assertEqual(
            resolve_solid_background_color("Solid red background. No photo."),
            "#ef4444",
        )

    def test_resolve_solid_white(self):
        self.assertEqual(
            resolve_solid_background_color("Solid white background. No photo."),
            "#ffffff",
        )

    def test_inject_does_not_force_gradient_for_solid(self):
        comp = {
            "theme": {"accent": "#7c3aed"},
            "assets": {},
            "image_requests": [],
            "tree": {
                "id": "root",
                "type": "Layer",
                "children": [
                    {"id": "bg", "component": "BgAccentGradient", "props": {"accent": "#7c3aed"}},
                ],
            },
        }
        prompt = "Solid red background. No photo. Headline Join leaders."
        updated = inject_image_requests(comp, prompt)
        self.assertEqual(updated["tree"]["children"][0]["component"], "BgSolidColor")
        self.assertEqual(updated["tree"]["children"][0]["props"]["backgroundColor"], "#ef4444")

    def test_apply_solid_template(self):
        prompt = "Solid red background. No photo. Headline Join leaders."
        out = apply_solid_template_if_needed(
            {"version": 1, "assets": {}, "image_requests": [], "tree": {"id": "root", "type": "Layer", "children": []}},
            headline="Join leaders",
            subheadline="",
            cta_label="Register",
            accent="#7c3aed",
            export_size="1080x1080",
            user_prompt=prompt,
        )
        self.assertEqual(out["tree"]["children"][0]["component"], "BgSolidColor")
        self.assertEqual(out["tree"]["children"][0]["props"]["backgroundColor"], "#ef4444")

    def test_finalize_solid_overrides_gradient_shell(self):
        prompt = "Solid blue background. No photo. Headline Hi."
        out = _finalize_composition(
            {
                "version": 1,
                "canvas": {"size": "1080x1080"},
                "theme": {"accent": "#7c3aed"},
                "assets": {},
                "image_requests": [],
                "tree": {"id": "root", "type": "Layer", "children": []},
            },
            content={"headline": "Hi", "subheadline": "", "cta_label": "Go"},
            branding={"accent": "#7c3aed"},
            prompt=prompt,
            export_size="1080x1080",
        )
        self.assertEqual(out["tree"]["children"][0]["component"], "BgSolidColor")
        self.assertEqual(out["tree"]["children"][0]["props"]["backgroundColor"], "#2563eb")
