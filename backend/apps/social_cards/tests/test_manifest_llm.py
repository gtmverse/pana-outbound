"""Manifest LLM catalog sync tests."""

import json
from pathlib import Path

from django.test import TestCase

from apps.social_cards.services.composition_ai_prompt import (
    catalog_component_ids,
    composition_system_prompt,
    load_manifest_llm,
)
from apps.social_cards.services.composition_validator import VALID_COMPONENT_IDS

_BACKEND_MANIFEST = Path(__file__).resolve().parents[1] / "data" / "manifest-llm.json"
_FRONTEND_MANIFEST = (
    Path(__file__).resolve().parents[4]
    / "frontend"
    / "components"
    / "social-cards"
    / "catalog"
    / "manifest-llm.json"
)


class ManifestLlmTests(TestCase):
    def test_manifest_has_114_components(self):
        manifest = load_manifest_llm()
        self.assertEqual(manifest.get("total"), 114)
        self.assertEqual(len(manifest.get("components", [])), 114)

    def test_catalog_ids_subset_of_validator(self):
        catalog = catalog_component_ids()
        missing = catalog - VALID_COMPONENT_IDS
        self.assertEqual(missing, set(), f"manifest ids not in validator: {missing}")

    def test_backend_frontend_manifests_match(self):
        backend = json.loads(_BACKEND_MANIFEST.read_text(encoding="utf-8"))
        frontend = json.loads(_FRONTEND_MANIFEST.read_text(encoding="utf-8"))
        self.assertEqual(
            [c["id"] for c in backend["components"]],
            [c["id"] for c in frontend["components"]],
        )

    def test_system_prompt_includes_key_components(self):
        prompt = composition_system_prompt()
        for needle in ("StatPillRow", "BgMeshGradient", "CtaUrgentOrange", "FaqList", "social_proof"):
            self.assertIn(needle, prompt)

    def test_system_prompt_includes_golden_examples(self):
        prompt = composition_system_prompt()
        self.assertIn("Golden examples", prompt)
        for key in ("social_proof", "last_call", "workshop", "countdown"):
            self.assertIn(key, prompt)
