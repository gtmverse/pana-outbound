"""Tests for prompt image intent."""

from django.test import TestCase

from apps.social_cards.services.composition_builder import (
    apply_gradient_template_if_needed,
    build_gradient_left_composition,
)
from apps.social_cards.services.prompt_image import (
    extract_image_prompt,
    inject_image_requests,
    strip_bundled_photo_assets,
)


class PromptImageTests(TestCase):
    def test_no_bundled_photo_in_photo_hero(self):
        from apps.social_cards.services.composition_builder import build_photo_hero_composition

        comp = build_photo_hero_composition(image_prompt="Crowd networking scene")
        self.assertNotIn("networking-default", str(comp))
        self.assertEqual(len(comp["image_requests"]), 1)

    def test_extract_ai_background_prompt(self):
        prompt = (
            "Networking card with AI-generated background: modern conference hall "
            "full of professionals networking, warm lighting. Headline Join 2,000+ SaaS Leaders."
        )
        scene = extract_image_prompt(prompt)
        self.assertIn("professionals networking", scene.lower())
        self.assertNotIn("headline", scene.lower())

    def test_inject_no_photo_replaces_bg_photo(self):
        comp = {
            "theme": {"accent": "#7c3aed"},
            "assets": {},
            "image_requests": [{"id": "img_bg_1", "prompt": "x"}],
            "tree": {
                "id": "root",
                "type": "Layer",
                "children": [
                    {"id": "bg", "component": "BgPhotoFullBleed", "props": {"src": "$asset:img_bg_1"}},
                ],
            },
        }
        updated = inject_image_requests(
            comp,
            "Background purple with white gradient. No photo. Headline Join leaders.",
        )
        self.assertEqual(updated["image_requests"], [])
        self.assertEqual(updated["tree"]["children"][0]["component"], "BgAccentGradient")

    def test_enforce_gradient_from_prompt(self):
        comp = {
            "theme": {"accent": "#2563eb"},
            "assets": {},
            "image_requests": [],
            "tree": {
                "id": "root",
                "type": "Layer",
                "props": {"fill": True},
                "children": [
                    {"id": "bg", "component": "BgSolidColor", "props": {"backgroundColor": "#ffffff"}},
                    {
                        "id": "content",
                        "type": "Stack",
                        "props": {"fill": True},
                        "children": [
                            {
                                "id": "headline",
                                "component": "HeadlineHeroLight",
                                "props": {"text": "Join 2,000+ SaaS Leaders"},
                            },
                        ],
                    },
                ],
            },
        }
        prompt = "Background purple with white gradient. No photo. Headline Join 2,000+ SaaS Leaders."
        updated = inject_image_requests(comp, prompt)
        self.assertEqual(updated["image_requests"], [])
        self.assertEqual(updated["theme"]["accent"], "#7c3aed")
        self.assertEqual(updated["tree"]["children"][0]["component"], "BgAccentGradient")

    def test_apply_gradient_template_replaces_white_shell(self):
        prompt = "Background purple with white gradient. No photo. Headline Join 2,000+ SaaS Leaders."
        white_shell = {
            "version": 1,
            "canvas": {"size": "1080x1080", "radius": 24, "backgroundColor": "#ffffff"},
            "theme": {"accent": "#2563eb"},
            "assets": {},
            "image_requests": [],
            "tree": {
                "id": "root",
                "type": "Layer",
                "children": [
                    {"id": "bg", "component": "BgSolidColor", "props": {"backgroundColor": "#ffffff"}},
                ],
            },
        }
        updated = apply_gradient_template_if_needed(
            white_shell,
            headline="Join 2,000+ SaaS Leaders",
            subheadline="",
            cta_label="Register Now",
            accent="#7c3aed",
            export_size="1080x1080",
            user_prompt=prompt,
        )
        self.assertEqual(updated["tree"]["children"][0]["component"], "BgAccentGradient")
        self.assertEqual(updated["theme"]["accent"], "#7c3aed")

    def test_inject_strips_bundled_asset(self):
        comp = {
            "assets": {"img_bg_1": {"url": "/social-cards/networking-default.jpg?v=3"}},
            "image_requests": [],
            "tree": {
                "id": "root",
                "type": "Layer",
                "children": [
                    {"id": "bg", "component": "BgPhotoFullBleed", "props": {"src": "$asset:img_bg_1"}},
                ],
            },
        }
        strip_bundled_photo_assets(comp)
        self.assertNotIn("img_bg_1", comp["assets"])

        updated = inject_image_requests(comp, "AI-generated background: crowd networking")
        self.assertEqual(len(updated["image_requests"]), 1)
        self.assertNotIn("img_bg_1", updated.get("assets") or {})
