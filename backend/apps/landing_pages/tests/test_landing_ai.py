"""Landing page AI generation and refinement tests."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.landing_pages.models import LandingPage
from apps.landing_pages.services.landing_generator import normalize_schema
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LandingGeneratorNormalizationTests(TestCase):
    def test_normalize_schema_preserves_section_ids_on_refine(self):
        existing_sections = [
            {"id": "sec-1", "type": "hero", "anchor_id": "hero", "props": {"headline": "Hi"}},
        ]
        base_schema = {
            "version": 1,
            "branding": {},
            "theme": {"accent_hex": "#f97316", "page_bg": "#f4f4f5"},
            "seo": {},
            "share_utm": {},
            "sections": existing_sections,
        }
        draft = normalize_schema(
            {"schema": {"theme": {"accent_hex": "blue"}, "sections": existing_sections}},
            prompt="change accent to blue",
            base_schema=base_schema,
            existing_sections=existing_sections,
        )
        self.assertEqual(draft["schema"]["sections"][0]["id"], "sec-1")
        self.assertEqual(draft["schema"]["theme"]["accent_hex"], "#2563eb")

    def test_design_hints_accent_red_only_updates_theme(self):
        schema = {
            "version": 1,
            "theme": {"accent_hex": "#4f46e5", "page_bg": "#f4f4f5"},
            "sections": [
                {
                    "id": "h1",
                    "type": "hero",
                    "anchor_id": "hero",
                    "props": {
                        "variant": "gradient",
                        "gradientFrom": "#0f172a",
                        "gradientVia": "#4c1d95",
                        "gradientTo": "#312e81",
                    },
                },
            ],
        }
        draft = normalize_schema(
            {"schema": schema},
            prompt="Accent change to red",
            base_schema=schema,
            existing_sections=schema["sections"],
        )
        self.assertEqual(draft["schema"]["theme"]["accent_hex"], "#dc2626")
        hero = draft["schema"]["sections"][0]["props"]
        self.assertEqual(hero["gradientVia"], "#4c1d95")

    def test_design_hints_hero_gradient_red_updates_hero_not_page_bg(self):
        schema = {
            "version": 1,
            "theme": {"accent_hex": "#dc2626", "page_bg": "#f4f4f5"},
            "sections": [
                {
                    "id": "h1",
                    "type": "hero",
                    "anchor_id": "hero",
                    "props": {
                        "variant": "gradient",
                        "gradientFrom": "#0f172a",
                        "gradientVia": "#4c1d95",
                        "gradientTo": "#312e81",
                    },
                },
            ],
        }
        draft = normalize_schema(
            {"schema": schema},
            prompt="hero background change to gradient red",
            base_schema=schema,
            existing_sections=schema["sections"],
        )
        self.assertEqual(draft["schema"]["theme"]["page_bg"], "#f4f4f5")
        hero = draft["schema"]["sections"][0]["props"]
        self.assertEqual(hero["variant"], "gradient")
        self.assertEqual(hero["gradientVia"], "#dc2626")
        self.assertNotEqual(hero["gradientTo"], "#312e81")

    def test_normalize_schema_fallback_when_no_sections(self):
        draft = normalize_schema(
            {"name": "Test", "schema": {"sections": []}},
            prompt="event page with hero and registration",
        )
        self.assertTrue(draft["schema"]["sections"])

    def test_normalize_schema_parses_nested_schema_sections_from_ai(self):
        ai_raw = {
            "name": "Dev Summit 2026",
            "description": "Tech conference",
            "schema": {
                "version": 1,
                "theme": {"accent_hex": "#2563eb"},
                "sections": [
                    {"type": "hero", "props": {"headline": "Dev Summit 2026"}},
                    {"type": "speakers", "props": {"title": "Keynote Speakers"}},
                    {"type": "schedule", "props": {"title": "Agenda"}},
                ],
            },
        }
        draft = normalize_schema(
            ai_raw,
            prompt="Conference landing page with speakers and schedule",
            base_schema={"sections": [{"type": "cta_banner"}]},
        )
        section_types = [s["type"] for s in draft["schema"]["sections"]]
        self.assertEqual(section_types, ["hero", "speakers", "schedule"])



class LandingAiApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="landing-ai@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Landing AI WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role="admin",
        )
        self.client.force_authenticate(user=self.user)
        self.ai_status_url = f"/api/v1/{self.workspace.id}/landing-pages/ai-status/"
        self.generate_url = f"/api/v1/{self.workspace.id}/landing-pages/generate-from-prompt/"

    def test_ai_status_unavailable_without_key(self):
        with self.settings(OPENAI_API_KEY=""):
            resp = self.client.get(self.ai_status_url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertFalse(resp.data["available"])

    def test_generate_rejects_short_prompt(self):
        with self.settings(OPENAI_API_KEY="sk-test"):
            resp = self.client.post(
                self.generate_url,
                {"prompt": "short"},
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    @patch("apps.landing_pages.services.landing_generator.generate_landing_from_prompt")
    def test_generate_from_prompt_creates_landing_page(self, mock_generate):
        lp = LandingPage.objects.create(
            workspace=self.workspace,
            name="Blue event page",
            description="Hero and venue",
            schema={"version": 1, "sections": []},
            created_by=self.user,
        )
        mock_generate.return_value = lp

        with self.settings(OPENAI_API_KEY="sk-test"):
            resp = self.client.post(
                self.generate_url,
                {
                    "prompt": "Event page with blue theme, hero, venue, and registration",
                    "is_default": True,
                },
                format="json",
            )

        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["name"], "Blue event page")
        mock_generate.assert_called_once()


class LandingAiRefineApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="landing-refine@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Refine LP WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role="admin",
        )
        self.lp = LandingPage.objects.create(
            workspace=self.workspace,
            name="Event template",
            schema={
                "version": 1,
                "theme": {"accent_hex": "#f97316", "page_bg": "#f4f4f5"},
                "sections": [
                    {"id": "h1", "type": "hero", "anchor_id": "hero", "props": {}},
                ],
            },
            created_by=self.user,
        )
        self.client.force_authenticate(user=self.user)
        self.url = (
            f"/api/v1/{self.workspace.id}/landing-pages/{self.lp.id}/refine-from-prompt/"
        )

    @patch("apps.landing_pages.services.landing_generator.refine_landing_page_from_prompt")
    def test_refine_returns_updated_landing_page(self, mock_refine):
        self.lp.schema = {
            "version": 1,
            "theme": {"accent_hex": "#2563eb", "page_bg": "#f4f4f5"},
            "sections": [
                {"id": "h1", "type": "hero", "anchor_id": "hero", "props": {}},
                {"id": "v1", "type": "venue", "anchor_id": "venue", "props": {}},
            ],
        }
        self.lp.save(update_fields=["schema", "updated_at"])
        mock_refine.return_value = self.lp

        with self.settings(OPENAI_API_KEY="sk-test"):
            resp = self.client.post(
                self.url,
                {"prompt": "Add a venue section"},
                format="json",
            )

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn("landing_page", resp.data)
        self.assertEqual(len(resp.data["landing_page"]["schema"]["sections"]), 2)
        self.assertTrue(resp.data.get("messages"))

    def test_ai_chat_returns_messages(self):
        from apps.landing_pages.services.landing_ai_chat import append_chat_message

        append_chat_message(self.lp, "user", "Hello")
        append_chat_message(self.lp, "assistant", "Hi there")

        url = f"/api/v1/{self.workspace.id}/landing-pages/{self.lp.id}/ai-chat/"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(resp.data["messages"]), 2)


class EventLandingAiApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="event-landing-ai@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Event Landing AI")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
            role="admin",
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit 2026",
            owner=self.user,
            landing_document={"version": 1, "sections": []},
        )
        self.client.force_authenticate(user=self.user)
        self.refine_url = (
            f"/api/v1/{self.workspace.id}/events/{self.event.id}/landing/refine-from-prompt/"
        )
        self.chat_url = (
            f"/api/v1/{self.workspace.id}/events/{self.event.id}/landing/ai-chat/"
        )

    @patch("apps.landing_pages.services.landing_generator.refine_event_landing_from_prompt")
    def test_event_landing_refine_returns_document(self, mock_refine):
        self.event.landing_document = {
            "version": 1,
            "theme": {"accent_hex": "#2563eb", "page_bg": "#f4f4f5"},
            "sections": [{"id": "h1", "type": "hero", "anchor_id": "hero", "props": {}}],
        }
        self.event.save(update_fields=["landing_document", "updated_at"])
        mock_refine.return_value = self.event

        with self.settings(OPENAI_API_KEY="sk-test"):
            resp = self.client.post(
                self.refine_url,
                {"prompt": "Add blue hero gradient"},
                format="json",
            )

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn("landing_document", resp.data)
        self.assertTrue(resp.data.get("messages"))

    def test_event_landing_ai_chat(self):
        from apps.events.services.event_landing_ai_chat import append_chat_message

        append_chat_message(self.event, "user", "Add venue")
        url = self.chat_url
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(resp.data["messages"]), 1)


class LandingProfessionalBlockTypesTests(TestCase):
    def test_normalize_sections_accepts_professional_block_types(self):
        from apps.landing_pages.services.landing_generator import normalize_sections

        raw = [
            {"type": "cta_banner", "props": {"headline": "Join us"}},
            {"type": "faq", "props": {"title": "FAQ"}},
            {"type": "trusted_by", "props": {}},
            {"type": "booth", "props": {"boothNumber": "A1"}},
            {"type": "book_demo", "props": {"title": "Demo"}},
        ]
        sections = normalize_sections(raw)
        types = [s["type"] for s in sections]
        self.assertEqual(types, ["cta_banner", "faq", "trusted_by", "booth", "book_demo"])
        self.assertEqual(sections[0]["props"]["layout"], "full_width_band")
        self.assertEqual(sections[0]["props"]["headline"], "Join us")
        self.assertEqual(sections[1]["props"]["layout"], "accordion")
        self.assertEqual(sections[4]["props"]["form_id"], None)

    def test_normalize_sections_accepts_batch_c_event_content_types(self):
        from apps.landing_pages.services.landing_generator import normalize_sections

        raw = [
            {"type": "speakers", "props": {"title": "Speakers"}},
            {"type": "schedule", "props": {}},
            {"type": "booth", "props": {"boothNumber": "C4"}},
            {"type": "team", "props": {}},
            {"type": "giveaways", "props": {}},
            {"type": "resources", "props": {}},
        ]
        sections = normalize_sections(raw)
        self.assertEqual(len(sections), 6)
        self.assertEqual(sections[0]["props"]["layout"], "card_grid")
        self.assertEqual(sections[1]["props"]["layout"], "timeline")
        self.assertEqual(sections[2]["props"]["layout"], "map_plus_details")
        self.assertEqual(sections[3]["props"]["layout"], "card_grid")
        self.assertEqual(sections[4]["props"]["layout"], "prize_cards")
        self.assertEqual(sections[5]["props"]["layout"], "download_cards")

    def test_normalize_sections_accepts_batch_d_conversion_types(self):
        from apps.landing_pages.services.landing_generator import normalize_sections

        raw = [
            {"type": "book_demo", "props": {"title": "Demo"}},
            {"type": "meeting_booking", "props": {"title": "Meet"}},
            {"type": "contact", "props": {"headline": "Hi"}},
        ]
        sections = normalize_sections(raw)
        self.assertEqual(len(sections), 3)
        self.assertEqual(sections[0]["props"]["layout"], "form_card")
        self.assertEqual(sections[1]["props"]["layout"], "embed_calendly")
        self.assertEqual(sections[2]["props"]["layout"], "form_plus_info")
        self.assertIsNone(sections[0]["props"]["form_id"])

    def test_normalize_sections_rejects_unknown_type(self):
        from apps.landing_pages.services.landing_generator import normalize_sections

        sections = normalize_sections(
            [{"type": "not_a_real_block", "props": {}}],
        )
        self.assertEqual(sections, [])
