"""Landing page schema, hydration, and template tests."""

from datetime import date, time

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models.agenda import (
    EventAgendaDay,
    EventAgendaSession,
    EventSpeaker,
)
from apps.events.models.event import Event
from apps.forms.models import Form, FormModule, FormStatus
from apps.landing_pages.models import LandingPage
from apps.landing_pages.services import (
    apply_landing_template_to_event,
    default_landing_schema,
    ensure_event_landing_template_link,
    ensure_event_owned_landing_page,
    ensure_workspace_default_landing_page,
    ensure_workspace_event_owned_landing_pages,
    sync_event_owned_landing_page_from_document,
    form_id_from_landing_document,
    hydrate_landing_document_from_event,
    refresh_event_landing_hydration,
    sync_published_landing_template_to_events,
)
from apps.landing_pages.services.landing_templates import (
    BUILTIN_LANDING_TEMPLATES,
    builtin_landing_schema,
    migrate_retired_landing_sections,
)
from apps.workspaces.models import Workspace

User = get_user_model()


class DefaultLandingSchemaTests(TestCase):
    def test_default_uses_meeting_accelerator_blocks(self):
        schema = default_landing_schema()
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(
            types,
            [
                "site_navigation",
                "hero",
                "trusted_by",
                "why_meet_us",
                "team",
                "book_demo",
                "giveaways",
                "resources",
                "faq",
                "metrics_footer",
                "site_footer",
            ],
        )

    def test_list_builtin_templates_includes_new_keys(self):
        from apps.landing_pages.services.landing_templates import list_builtin_templates

        keys = {t["key"] for t in list_builtin_templates()}
        self.assertIn("meeting_accelerator", keys)
        self.assertIn("booth_traffic_generator", keys)
        self.assertIn("speaker_spotlight", keys)
        self.assertIn("ticketed_conference", keys)
        self.assertIn("product_launch_hub", keys)
        self.assertIn("giveaway_focused", keys)
        self.assertIn("conference_summit", keys)
        self.assertIn("executive_dinner", keys)
        self.assertIn("workshop_training", keys)
        self.assertIn("community_meetup", keys)
        self.assertIn("saas_conference", keys)
        self.assertNotIn("modern", keys)
        self.assertNotIn("conference", keys)
        self.assertNotIn("webinar", keys)
        self.assertEqual(len(keys), len(BUILTIN_LANDING_TEMPLATES))

    def test_all_builtins_use_public_catalog_layouts(self):
        public = {
            "site_navigation": {"logo_left_menu_right", "transparent_over_hero"},
            "hero": {
                "centered_gradient",
                "split_image_right",
                "full_bleed_image",
                "meeting_accelerator",
            },
            "trusted_by": {"logo_strip", "logo_loop", "logo_grid", "quote_plus_logos"},
            "why_meet_us": {"icon_grid", "two_column", "how_to_win", "stats_plus_copy"},
            "team": {"card_grid", "compact_list", "featured_plus_grid", "four_column"},
            "book_demo": {"form_card", "split_bullets_form", "sticky_sidebar_form"},
            "speakers": {"card_grid", "speaker_row", "featured_keynote", "horizontal_scroll"},
            "booth": {"map_plus_details", "map_hero", "floor_plan_image", "checklist_cards"},
            "schedule": {
                "timeline",
                "day_tabs",
                "simple_table",
                "demo_slot_cards",
                "agenda_overview",
                "curriculum_list",
                "meetup_agenda",
                "agenda_highlights_split",
            },
            "giveaways": {"prize_showcase", "prize_qr_split", "countdown_banner", "rules_plus_cta"},
            "metrics_footer": {"metric_cards", "number_row", "split_highlight"},
            "resources": {"download_cards", "featured_resource", "link_list", "deliverables_grid"},
            "testimonials": {"cards", "single_quote", "logo_quote_grid", "carousel"},
            "cta_banner": {
                "full_width_band",
                "split_image",
                "minimal_centered",
                "dual_action_cards",
                "countdown_register",
            },
            "faq": {"accordion", "two_column", "compact_list"},
            "contact": {"form_plus_info", "map_plus_form", "form_only"},
            "venue": {"photo_plus_map", "venue_map_split", "details_with_photo"},
        }
        for key in BUILTIN_LANDING_TEMPLATES:
            schema = builtin_landing_schema(key)
            types = [s["type"] for s in schema["sections"]]
            self.assertNotIn("registration", types, msg=key)
            for section in schema["sections"]:
                allowed = public.get(section["type"])
                if not allowed:
                    continue
                layout = (section.get("props") or {}).get("layout")
                self.assertIn(layout, allowed, msg=f"{key} {section['type']}={layout}")

    def test_builtin_meeting_accelerator_template(self):
        schema = builtin_landing_schema("meeting_accelerator")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("metrics_footer", types)
        self.assertIn("book_demo", types)
        self.assertNotIn("meeting_booking", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "meeting_accelerator")
        self.assertIn("unsplash.com", hero["backgroundImageUrl"])
        trusted = next(s["props"] for s in schema["sections"] if s["type"] == "trusted_by")
        self.assertEqual(trusted["layout"], "quote_plus_logos")
        team = next(s["props"] for s in schema["sections"] if s["type"] == "team")
        self.assertEqual(team["layout"], "featured_plus_grid")
        demo = next(s["props"] for s in schema["sections"] if s["type"] == "book_demo")
        self.assertEqual(demo["layout"], "split_bullets_form")
        faq = next(s["props"] for s in schema["sections"] if s["type"] == "faq")
        self.assertEqual(faq["layout"], "accordion")
        footer = next(s["props"] for s in schema["sections"] if s["type"] == "metrics_footer")
        self.assertEqual(footer["layout"], "metric_cards")
        self.assertEqual(schema["theme"]["accent_hex"], "#0052CC")

    def test_builtin_booth_traffic_generator_template(self):
        schema = builtin_landing_schema("booth_traffic_generator")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("giveaways", types)
        self.assertIn("metrics_footer", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "meeting_accelerator")
        self.assertEqual(hero["solidColor"], "#0A1A1A")
        why = next(s["props"] for s in schema["sections"] if s["type"] == "why_meet_us")
        self.assertEqual(why["layout"], "icon_grid")
        giveaways = next(s["props"] for s in schema["sections"] if s["type"] == "giveaways")
        self.assertEqual(giveaways["layout"], "prize_qr_split")
        footer = next(s["props"] for s in schema["sections"] if s["type"] == "metrics_footer")
        self.assertEqual(footer["layout"], "split_highlight")
        booth = next(s["props"] for s in schema["sections"] if s["type"] == "booth")
        self.assertEqual(booth["layout"], "map_hero")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["nav_theme"], "booth_green")
        self.assertEqual(nav["backgroundColor"], "#0d2818")
        self.assertEqual(nav["cta_color"], "#00A651")
        self.assertEqual(schema["theme"]["accent_hex"], "#00A651")

    def test_builtin_speaker_spotlight_template(self):
        schema = builtin_landing_schema("speaker_spotlight")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("speakers", types)
        self.assertIn("giveaways", types)
        self.assertIn("metrics_footer", types)
        self.assertNotIn("meeting_booking", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "split_image_right")
        self.assertEqual(hero["solidColor"], "#F3EFFF")
        self.assertEqual(hero["sessionDate"], "18 March 2027")
        why = next(s["props"] for s in schema["sections"] if s["type"] == "why_meet_us")
        self.assertEqual(why["layout"], "two_column")
        speakers = next(s["props"] for s in schema["sections"] if s["type"] == "speakers")
        self.assertEqual(speakers["layout"], "card_grid")
        cta = next(s["props"] for s in schema["sections"] if s["type"] == "cta_banner")
        self.assertEqual(cta["layout"], "dual_action_cards")
        self.assertEqual(cta["rightButtonAnchor"], "speakers")
        footer = next(s["props"] for s in schema["sections"] if s["type"] == "metrics_footer")
        self.assertEqual(footer["layout"], "number_row")
        faq = next(s["props"] for s in schema["sections"] if s["type"] == "faq")
        self.assertEqual(faq["layout"], "two_column")
        giveaways = next(s["props"] for s in schema["sections"] if s["type"] == "giveaways")
        self.assertEqual(giveaways["layout"], "countdown_banner")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["cta_color"], "#5D3FD3")
        self.assertEqual(schema["theme"]["accent_hex"], "#5D3FD3")

    def test_builtin_product_launch_hub_template(self):
        schema = builtin_landing_schema("product_launch_hub")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("schedule", types)
        self.assertIn("giveaways", types)
        self.assertIn("metrics_footer", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "split_image_right")
        self.assertEqual(hero["solidColor"], "#FBF9F7")
        problem = next(s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "the-problem")
        self.assertEqual(problem["props"]["layout"], "icon_grid")
        solution = next(s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "the-solution")
        self.assertEqual(solution["props"]["layout"], "icon_grid")
        schedule = next(s["props"] for s in schema["sections"] if s["type"] == "schedule")
        self.assertEqual(schedule["layout"], "demo_slot_cards")
        footer = next(s["props"] for s in schema["sections"] if s["type"] == "metrics_footer")
        self.assertEqual(footer["layout"], "metric_cards")
        giveaways = next(s["props"] for s in schema["sections"] if s["type"] == "giveaways")
        self.assertEqual(giveaways["layout"], "rules_plus_cta")
        demo = next(s["props"] for s in schema["sections"] if s["type"] == "book_demo")
        self.assertEqual(demo["layout"], "form_card")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["cta_color"], "#F97316")
        self.assertEqual(schema["theme"]["accent_hex"], "#F97316")

    def test_builtin_giveaway_focused_template(self):
        schema = builtin_landing_schema("giveaway_focused")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("giveaways", types)
        self.assertIn("book_demo", types)
        self.assertIn("booth", types)
        self.assertIn("metrics_footer", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "split_image_right")
        self.assertEqual(hero["solidColor"], "#FFF0F5")
        how_to_win = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "how-to-win"
        )
        self.assertEqual(how_to_win["props"]["layout"], "how_to_win")
        giveaways = next(s["props"] for s in schema["sections"] if s["type"] == "giveaways")
        self.assertEqual(giveaways["layout"], "prize_showcase")
        self.assertEqual(len(giveaways["items"]), 5)
        book_demo = next(s["props"] for s in schema["sections"] if s["type"] == "book_demo")
        self.assertEqual(book_demo["layout"], "sticky_sidebar_form")
        booth = next(s["props"] for s in schema["sections"] if s["type"] == "booth")
        self.assertEqual(booth["layout"], "checklist_cards")
        footer = next(s["props"] for s in schema["sections"] if s["type"] == "metrics_footer")
        self.assertEqual(footer["layout"], "split_highlight")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["cta_color"], "#D63384")
        self.assertEqual(schema["theme"]["accent_hex"], "#D63384")

    def test_builtin_conference_summit_template(self):
        schema = builtin_landing_schema("conference_summit")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("speakers", types)
        self.assertIn("schedule", types)
        self.assertIn("book_demo", types)
        self.assertIn("cta_banner", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "split_image_right")
        self.assertEqual(hero["solidColor"], "#0A0A12")
        self.assertIn("unsplash.com", hero["backgroundImageUrl"])
        stats = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "community-stats"
        )
        self.assertEqual(stats["props"]["layout"], "stats_plus_copy")
        sponsors = next(s for s in schema["sections"] if s["type"] == "trusted_by" and s["anchor_id"] == "sponsors")
        self.assertEqual(sponsors["props"]["layout"], "logo_grid")
        speakers = next(s["props"] for s in schema["sections"] if s["type"] == "speakers")
        self.assertEqual(speakers["layout"], "featured_keynote")
        schedule = next(s["props"] for s in schema["sections"] if s["type"] == "schedule")
        self.assertEqual(schedule["layout"], "agenda_overview")
        highlights = next(s["props"] for s in schema["sections"] if s["type"] == "resources")
        self.assertEqual(highlights["layout"], "featured_resource")
        faq = next(s["props"] for s in schema["sections"] if s["type"] == "faq")
        self.assertEqual(faq["layout"], "compact_list")
        footer = next(s["props"] for s in schema["sections"] if s["type"] == "metrics_footer")
        self.assertEqual(footer["layout"], "number_row")
        cta = next(s["props"] for s in schema["sections"] if s["type"] == "cta_banner")
        self.assertEqual(cta["layout"], "countdown_register")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["backgroundColor"], "#0A0A12")
        self.assertEqual(nav["cta_color"], "#6366F1")
        self.assertEqual(schema["theme"]["accent_hex"], "#6366F1")

    def test_builtin_executive_dinner_template(self):
        schema = builtin_landing_schema("executive_dinner")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("speakers", types)
        self.assertIn("venue", types)
        self.assertIn("book_demo", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "full_bleed_image")
        self.assertIn("unsplash.com", hero["backgroundImageUrl"])
        self.assertEqual(hero["overlayColor"], "#0D2818")
        topics = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "topics"
        )
        self.assertEqual(topics["props"]["layout"], "icon_grid")
        who = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "who-should-attend"
        )
        self.assertEqual(who["props"]["layout"], "stats_plus_copy")
        guests = next(s["props"] for s in schema["sections"] if s["type"] == "speakers")
        self.assertEqual(guests["layout"], "horizontal_scroll")
        faq = next(s["props"] for s in schema["sections"] if s["type"] == "faq")
        self.assertEqual(faq["layout"], "accordion")
        benefits = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "why-attend"
        )
        self.assertEqual(benefits["props"]["layout"], "two_column")
        registration = next(s["props"] for s in schema["sections"] if s["type"] == "book_demo")
        self.assertEqual(registration["layout"], "form_card")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["backgroundColor"], "#0D2818")
        self.assertEqual(nav["cta_color"], "#2D6A4F")
        self.assertEqual(schema["theme"]["accent_hex"], "#2D6A4F")

    def test_builtin_workshop_training_template(self):
        schema = builtin_landing_schema("workshop_training")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("speakers", types)
        self.assertIn("schedule", types)
        self.assertIn("resources", types)
        self.assertIn("book_demo", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "split_image_right")
        self.assertEqual(hero["solidColor"], "#F0F7FF")
        self.assertIn("unsplash.com", hero["backgroundImageUrl"])
        learn = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "learn"
        )
        self.assertEqual(learn["props"]["layout"], "icon_grid")
        trainer = next(s["props"] for s in schema["sections"] if s["type"] == "speakers")
        self.assertEqual(trainer["layout"], "card_grid")
        curriculum = next(
            s for s in schema["sections"] if s["type"] == "schedule" and s["anchor_id"] == "curriculum"
        )
        self.assertEqual(curriculum["props"]["layout"], "curriculum_list")
        resources = next(
            s for s in schema["sections"] if s["type"] == "resources" and s["anchor_id"] == "resources"
        )
        self.assertEqual(resources["props"]["layout"], "deliverables_grid")
        cta = next(s["props"] for s in schema["sections"] if s["type"] == "cta_banner")
        self.assertEqual(cta["layout"], "full_width_band")
        impact = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "impact"
        )
        self.assertEqual(impact["props"]["layout"], "stats_plus_copy")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["cta_color"], "#0052CC")
        self.assertEqual(schema["theme"]["accent_hex"], "#0052CC")

    def test_builtin_community_meetup_template(self):
        schema = builtin_landing_schema("community_meetup")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("testimonials", types)
        self.assertIn("venue", types)
        self.assertIn("book_demo", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "split_image_right")
        self.assertEqual(hero["solidColor"], "#FFF5F2")
        self.assertIn("unsplash.com", hero["backgroundImageUrl"])
        audience = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "audience"
        )
        self.assertEqual(audience["props"]["layout"], "icon_grid")
        agenda = next(
            s for s in schema["sections"] if s["type"] == "schedule" and s["anchor_id"] == "agenda"
        )
        self.assertEqual(agenda["props"]["layout"], "meetup_agenda")
        testimonial = next(s["props"] for s in schema["sections"] if s["type"] == "testimonials")
        self.assertEqual(testimonial["layout"], "single_quote")
        highlights = next(
            s for s in schema["sections"] if s["type"] == "resources" and s["anchor_id"] == "highlights"
        )
        self.assertEqual(highlights["props"]["layout"], "featured_resource")
        venue = next(s["props"] for s in schema["sections"] if s["type"] == "venue")
        self.assertEqual(venue["layout"], "venue_map_split")
        registration = next(s["props"] for s in schema["sections"] if s["type"] == "book_demo")
        self.assertEqual(registration["layout"], "form_card")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["cta_color"], "#FF5722")
        self.assertEqual(schema["theme"]["accent_hex"], "#FF5722")

    def test_builtin_saas_conference_template(self):
        schema = builtin_landing_schema("saas_conference")
        types = [s["type"] for s in schema["sections"]]
        self.assertEqual(types[0], "site_navigation")
        self.assertIn("hero", types)
        self.assertIn("faq", types)
        self.assertIn("book_demo", types)
        self.assertIn("metrics_footer", types)
        hero = next(s["props"] for s in schema["sections"] if s["type"] == "hero")
        self.assertEqual(hero["layout"], "full_bleed_image")
        self.assertIn("unsplash.com", hero["backgroundImageUrl"])
        self.assertEqual(len(hero["heroStats"]), 5)
        why = next(
            s for s in schema["sections"] if s["type"] == "why_meet_us" and s["anchor_id"] == "why-attend"
        )
        self.assertEqual(why["props"]["layout"], "icon_grid")
        schedule = next(
            s for s in schema["sections"] if s["type"] == "schedule" and s["anchor_id"] == "schedule"
        )
        self.assertEqual(schedule["props"]["layout"], "agenda_highlights_split")
        resources = next(s["props"] for s in schema["sections"] if s["type"] == "resources")
        self.assertEqual(resources["layout"], "featured_resource")
        sponsors = next(
            s for s in schema["sections"]
            if s["type"] == "trusted_by" and s["props"].get("title") == "Sponsors & partners"
        )
        self.assertEqual(sponsors["props"]["layout"], "logo_grid")
        venue = next(s["props"] for s in schema["sections"] if s["type"] == "venue")
        self.assertEqual(venue["layout"], "details_with_photo")
        faq = next(s["props"] for s in schema["sections"] if s["type"] == "faq")
        self.assertEqual(faq["layout"], "two_column")
        registration = next(s["props"] for s in schema["sections"] if s["type"] == "book_demo")
        self.assertEqual(registration["layout"], "form_card")
        footer = next(s["props"] for s in schema["sections"] if s["type"] == "metrics_footer")
        self.assertEqual(footer["layout"], "split_highlight")
        nav = next(s["props"] for s in schema["sections"] if s["type"] == "site_navigation")
        self.assertEqual(nav["cta_color"], "#5D3FD3")
        self.assertEqual(schema["theme"]["accent_hex"], "#5D3FD3")
        self.assertEqual(schema["theme"]["page_bg"], "#F5F0FF")


class FormIdResolutionTests(TestCase):
    def test_prefers_registration_then_book_demo(self):
        doc = {
            "sections": [
                {"type": "contact", "props": {"form_id": "contact-form"}},
                {"type": "book_demo", "props": {"form_id": "demo-form"}},
                {"type": "registration", "props": {"form_id": "reg-form"}},
            ]
        }
        self.assertEqual(form_id_from_landing_document(doc), "reg-form")

    def test_falls_back_to_meeting_booking(self):
        doc = {
            "sections": [
                {"type": "meeting_booking", "props": {"form_id": "meet-form"}},
            ]
        }
        self.assertEqual(form_id_from_landing_document(doc), "meet-form")


class HydrationTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Hydrate WS")
        self.user = User.objects.create_user(email="hydrate@test.com", password="x")
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="SaaS Connect 2026",
            owner=self.user,
            description="A flagship conference for B2B teams.",
            start_date=date(2026, 6, 15),
            start_time=time(9, 30),
            end_date=date(2026, 6, 16),
            venue_name="Moscone Center",
            city="San Francisco",
            state="CA",
            country="USA",
            map_link="https://maps.example.com/moscone",
        )

    def test_hydrates_schedule_booth_and_cta(self):
        doc = builtin_landing_schema("conference_summit")
        hydrated = hydrate_landing_document_from_event(
            self.event,
            doc,
            overwrite=True,
        )

        by_type = {s["type"]: s["props"] for s in hydrated["sections"]}

        self.assertIn("June 15, 2026", by_type["schedule"]["items"][0]["time"])
        self.assertIn("SaaS Connect 2026", by_type["schedule"]["items"][0]["title"])
        self.assertEqual(by_type["schedule"]["items"][0]["location"], "Moscone Center")
        self.assertEqual(by_type["hero"]["headline"], "SaaS Connect 2026")
        self.assertIn("June 15, 2026", by_type["hero"]["sessionDate"])
        self.assertEqual(by_type["hero"]["sessionLocation"], "Moscone Center")

        booth_doc = builtin_landing_schema("booth_traffic_generator")
        booth = hydrate_landing_document_from_event(
            self.event,
            booth_doc,
            overwrite=True,
        )
        booth_props = next(s["props"] for s in booth["sections"] if s["type"] == "booth")
        self.assertEqual(booth_props["hall"], "Moscone Center")
        self.assertIn("maps.example.com", booth_props["map_embed_url"])

        summit = hydrate_landing_document_from_event(
            self.event,
            builtin_landing_schema("conference_summit"),
            overwrite=True,
        )
        cta = next(s["props"] for s in summit["sections"] if s["type"] == "cta_banner")
        self.assertIn("SaaS Connect 2026", cta["headline"])

    def test_hydrates_speakers_from_event_agenda(self):
        EventSpeaker.objects.create(
            event=self.event,
            name="Jane Doe",
            company="Acme Corp",
            position="CEO",
            image_url="https://cdn.example.com/jane.jpg",
            bio="Industry leader.",
            sort_order=0,
        )
        EventSpeaker.objects.create(
            event=self.event,
            name="John Smith",
            position="CTO",
            sort_order=1,
        )

        doc = builtin_landing_schema("conference_summit")
        hydrated = hydrate_landing_document_from_event(self.event, doc)
        speakers_props = next(
            s["props"] for s in hydrated["sections"] if s["type"] == "speakers"
        )

        self.assertEqual(len(speakers_props["items"]), 2)
        self.assertEqual(speakers_props["items"][0]["name"], "Jane Doe")
        self.assertEqual(speakers_props["items"][0]["title"], "CEO")
        self.assertEqual(speakers_props["items"][0]["company"], "Acme Corp")
        self.assertEqual(
            speakers_props["items"][0]["photo_url"],
            "https://cdn.example.com/jane.jpg",
        )
        self.assertEqual(speakers_props["items"][0]["bio"], "Industry leader.")
        self.assertEqual(speakers_props["items"][1]["name"], "John Smith")

    def test_hydrates_team_from_event_organizers(self):
        from apps.workspaces.models import WorkspaceMembership

        organizer = User.objects.create_user(
            email="jordan@acme.com",
            password="x",
            name="Jordan Lee",
        )
        organizer.metadata = {"profile_picture": "https://cdn.example.com/jordan.jpg"}
        organizer.save(update_fields=["metadata"])

        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=organizer,
            role="sales_rep",
            is_active=True,
        )
        self.event.organizer = ["jordan@acme.com", "hydrate@test.com"]
        self.event.save(update_fields=["organizer"])

        doc = builtin_landing_schema("meeting_accelerator")
        hydrated = hydrate_landing_document_from_event(self.event, doc)
        team_props = next(
            s["props"] for s in hydrated["sections"] if s["type"] == "team"
        )

        self.assertEqual(len(team_props["members"]), 2)
        self.assertEqual(team_props["members"][0]["name"], "Jordan Lee")
        self.assertEqual(team_props["members"][0]["role"], "Sales")
        self.assertEqual(
            team_props["members"][0]["photo_url"],
            "https://cdn.example.com/jordan.jpg",
        )
        self.assertEqual(team_props["members"][1]["name"], "Hydrate")

    def _team_organizers(self):
        from apps.workspaces.models import WorkspaceMembership

        organizer = User.objects.create_user(
            email="jordan@acme.com",
            password="x",
            name="Jordan Lee",
        )
        organizer.metadata = {"profile_picture": "https://cdn.example.com/jordan.jpg"}
        organizer.save(update_fields=["metadata"])
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=organizer,
            role="sales_rep",
            is_active=True,
        )
        self.event.organizer = ["jordan@acme.com", "hydrate@test.com"]
        self.event.save(update_fields=["organizer"])

    def test_refresh_keeps_edited_team_members_and_custom_photos(self):
        self._team_organizers()
        doc = hydrate_landing_document_from_event(
            self.event,
            builtin_landing_schema("meeting_accelerator"),
        )
        team = next(s for s in doc["sections"] if s["type"] == "team")
        team["props"]["members_custom"] = True
        team["props"]["members"] = [
            {
                "name": "Jordan on the floor",
                "role": "Booth lead",
                "photo_url": "https://cdn.example.com/custom.jpg",
                "photo_custom": True,
                "linkedin_url": "https://linkedin.com/in/jordan",
            },
            {
                "name": "Guest host",
                "role": "Host",
                "photo_url": "",
                "photo_custom": True,
                "linkedin_url": "",
            },
        ]

        refreshed = hydrate_landing_document_from_event(
            self.event,
            doc,
            overwrite=False,
        )
        members = next(
            s["props"]["members"] for s in refreshed["sections"] if s["type"] == "team"
        )

        self.assertEqual(len(members), 2)
        self.assertEqual(members[0]["name"], "Jordan on the floor")
        self.assertEqual(members[0]["role"], "Booth lead")
        self.assertEqual(members[0]["photo_url"], "https://cdn.example.com/custom.jpg")
        self.assertEqual(members[0]["linkedin_url"], "https://linkedin.com/in/jordan")
        self.assertEqual(members[1]["name"], "Guest host")
        self.assertEqual(members[1]["photo_url"], "")

    def test_refresh_fills_profile_photo_when_landing_photo_is_unset(self):
        self._team_organizers()
        doc = builtin_landing_schema("meeting_accelerator")
        team = next(s for s in doc["sections"] if s["type"] == "team")
        team["props"]["members_custom"] = True
        team["props"]["members"] = [
            {
                "name": "Jordan Lee",
                "role": "Booth lead",
                "photo_url": "",
                "linkedin_url": "https://linkedin.com/in/jordan",
            }
        ]

        refreshed = hydrate_landing_document_from_event(
            self.event,
            doc,
            overwrite=False,
        )
        member = next(
            s["props"]["members"] for s in refreshed["sections"] if s["type"] == "team"
        )[0]

        self.assertEqual(member["name"], "Jordan Lee")
        self.assertEqual(member["role"], "Booth lead")
        self.assertEqual(member["photo_url"], "https://cdn.example.com/jordan.jpg")
        self.assertEqual(member["linkedin_url"], "https://linkedin.com/in/jordan")

    def test_template_apply_still_replaces_custom_team_with_organizers(self):
        self._team_organizers()
        doc = builtin_landing_schema("meeting_accelerator")
        team = next(s for s in doc["sections"] if s["type"] == "team")
        team["props"]["members_custom"] = True
        team["props"]["members"] = [
            {
                "name": "Old name",
                "role": "Old role",
                "photo_url": "https://cdn.example.com/custom.jpg",
                "photo_custom": True,
                "linkedin_url": "",
            }
        ]

        hydrated = hydrate_landing_document_from_event(
            self.event,
            doc,
            overwrite=True,
        )
        members = next(
            s["props"]["members"] for s in hydrated["sections"] if s["type"] == "team"
        )

        self.assertEqual(len(members), 2)
        self.assertEqual(members[0]["name"], "Jordan Lee")
        self.assertEqual(members[0]["photo_url"], "https://cdn.example.com/jordan.jpg")

    def test_hydrates_schedule_from_event_agenda(self):
        day_one = EventAgendaDay.objects.create(
            event=self.event,
            label="Day 1",
            date=date(2026, 6, 15),
            sort_order=0,
        )
        day_two = EventAgendaDay.objects.create(
            event=self.event,
            label="Day 2",
            date=date(2026, 6, 16),
            sort_order=1,
        )
        speaker = EventSpeaker.objects.create(
            event=self.event,
            name="Jane Doe",
        )
        morning = EventAgendaSession.objects.create(
            event=self.event,
            day=day_one,
            title="Opening keynote",
            start_time=time(9, 0),
            end_time=time(10, 0),
            location="Main Hall",
            sort_order=0,
        )
        EventAgendaSession.objects.create(
            event=self.event,
            day=day_two,
            title="Closing panel",
            start_time=time(16, 0),
            sort_order=0,
        )
        from apps.events.models.agenda import EventSessionSpeaker

        EventSessionSpeaker.objects.create(session=morning, speaker=speaker)

        doc = builtin_landing_schema("conference_summit")
        hydrated = hydrate_landing_document_from_event(self.event, doc)
        schedule_props = next(
            s["props"] for s in hydrated["sections"] if s["type"] == "schedule"
        )

        self.assertEqual(len(schedule_props["items"]), 2)
        self.assertEqual(schedule_props["items"][0]["title"], "Opening keynote")
        self.assertIn("9:00 AM", schedule_props["items"][0]["time"])
        self.assertEqual(schedule_props["items"][0]["location"], "Main Hall")
        self.assertEqual(schedule_props["items"][0]["speaker"], "Jane Doe")
        self.assertEqual(schedule_props["items"][0]["day"], "1")
        self.assertEqual(schedule_props["items"][1]["day"], "2")
        self.assertEqual(len(schedule_props["days"]), 2)
        self.assertEqual(schedule_props["days"][0]["label"], "Day 1 (June 15, 2026)")


class WorkspaceTemplateSeedTests(TestCase):
    def test_workspace_create_seeds_builtin_templates(self):
        workspace = Workspace.objects.create(name="Seed WS")
        default = LandingPage.objects.get(workspace=workspace, is_default=True)
        self.assertEqual(default.name, "Meeting Accelerator")

        pages = list(
            LandingPage.objects.filter(workspace=workspace).order_by("name").values_list(
                "name",
                flat=True,
            )
        )
        expected = sorted(spec["name"] for spec in BUILTIN_LANDING_TEMPLATES.values())
        self.assertEqual(pages, expected)
        self.assertEqual(len(pages), len(BUILTIN_LANDING_TEMPLATES))

    def test_seed_is_idempotent(self):
        workspace = Workspace.objects.create(name="Seed WS 2")
        _, created = ensure_workspace_default_landing_page(workspace)
        self.assertFalse(created)
        self.assertEqual(
            LandingPage.objects.filter(workspace=workspace).count(),
            len(BUILTIN_LANDING_TEMPLATES),
        )

    def test_seed_adds_missing_builtins_for_existing_workspace(self):
        workspace = Workspace.objects.create(name="Partial Seed WS")
        LandingPage.objects.filter(
            workspace=workspace,
            name="Giveaway Focused",
        ).delete()
        _, created = ensure_workspace_default_landing_page(workspace)
        self.assertTrue(created)
        self.assertEqual(
            LandingPage.objects.filter(workspace=workspace).count(),
            len(BUILTIN_LANDING_TEMPLATES),
        )
        self.assertTrue(
            LandingPage.objects.filter(
                workspace=workspace,
                name="Giveaway Focused",
            ).exists()
        )

    def test_seed_replaces_leftover_registration_on_community_meetup(self):
        workspace = Workspace.objects.create(name="Repair WS")
        page = LandingPage.objects.get(workspace=workspace, name="Community meetup")
        page.schema = {
            "version": 1,
            "sections": [
                {"id": "a", "type": "why_meet_us", "props": {"layout": "audience_row"}},
                {"id": "b", "type": "registration", "props": {"title": "RSVP now"}},
            ],
        }
        page.save(update_fields=["schema"])
        ensure_workspace_default_landing_page(workspace)
        page.refresh_from_db()
        types = [s["type"] for s in page.schema["sections"]]
        self.assertNotIn("registration", types)
        self.assertEqual(page.schema["sections"][0]["props"]["layout"], "icon_grid")
        self.assertEqual(page.schema["sections"][1]["type"], "book_demo")
        self.assertEqual(page.schema["sections"][1]["props"]["layout"], "form_card")

    def test_migrate_retired_landing_sections(self):
        schema = {
            "sections": [
                {"type": "registration", "props": {"form_id": "f1"}},
                {"type": "why_meet_us", "props": {"layout": "audience_row"}},
                {"type": "book_demo", "props": {"layout": "rsvp_panel"}},
                {"type": "book_demo", "props": {"layout": "invitation_request"}},
                {"type": "why_meet_us", "props": {"layout": "experience_panels"}},
            ]
        }
        self.assertTrue(migrate_retired_landing_sections(schema))
        self.assertEqual(schema["sections"][0]["type"], "book_demo")
        self.assertEqual(schema["sections"][1]["props"]["layout"], "icon_grid")
        self.assertEqual(schema["sections"][2]["props"]["layout"], "form_card")
        self.assertEqual(schema["sections"][3]["props"]["layout"], "form_card")
        self.assertEqual(schema["sections"][4]["props"]["layout"], "icon_grid")


class ApplyTemplateTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Apply WS")
        self.user = User.objects.create_user(email="apply@test.com", password="x")
        ensure_workspace_default_landing_page(workspace=self.workspace)
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Launch party",
            owner=self.user,
            description="Celebrate the release.",
            start_date=date(2026, 7, 1),
        )
        self.form = Form.objects.create(
            workspace=self.workspace,
            name="Event registration",
            module=FormModule.EVENTS,
            status=FormStatus.PUBLISHED,
            fields=[{"id": "email", "type": "email", "label": "Email", "required": True}],
            created_by=self.user,
        )

    def test_apply_conference_summit_template_links_form_to_conversion_blocks(self):
        conference = LandingPage.objects.get(
            workspace=self.workspace,
            name="Conference / Summit",
        )
        apply_landing_template_to_event(self.event, template_id=conference.id)
        self.event.refresh_from_db()

        types = [s["type"] for s in self.event.landing_document["sections"]]
        self.assertIn("cta_banner", types)
        self.assertEqual(
            self.event.landing_page.get("registration_form_id"),
            str(self.form.id),
        )

        registration = next(
            s for s in self.event.landing_document["sections"] if s["type"] == "book_demo"
        )
        self.assertEqual(registration["props"]["form_id"], str(self.form.id))

    def test_apply_without_template_uses_workspace_default(self):
        apply_landing_template_to_event(self.event, template_id=None)
        self.event.refresh_from_db()
        types = [s["type"] for s in self.event.landing_document["sections"]]
        self.assertIn("book_demo", types)
        self.assertTrue(self.event.landing_page.get("enabled"))

    def test_apply_replaces_template_sample_copy_with_event_details(self):
        self.event.venue_name = "Moscone Center"
        self.event.save(update_fields=["venue_name", "updated_at"])
        apply_landing_template_to_event(self.event, template_id=None)
        self.event.refresh_from_db()

        hero = next(
            s["props"]
            for s in self.event.landing_document["sections"]
            if s["type"] == "hero"
        )
        self.assertEqual(hero["headline"], "Launch party")
        self.assertNotIn("Accelerate pipeline", hero["headline"])
        self.assertIn("July 1, 2026", hero["sessionDate"])
        self.assertEqual(hero["sessionLocation"], "Moscone Center")
        self.assertTrue(self.event.landing_page.get("enabled"))

    def test_refresh_keeps_custom_headline_updates_dates(self):
        apply_landing_template_to_event(self.event, template_id=None)
        self.event.refresh_from_db()
        doc = self.event.landing_document
        hero_sec = next(s for s in doc["sections"] if s["type"] == "hero")
        hero_sec["props"]["headline"] = "Custom booth headline"
        self.event.landing_document = doc
        self.event.start_date = date(2026, 8, 1)
        self.event.save(
            update_fields=["landing_document", "start_date", "updated_at"]
        )

        refresh_event_landing_hydration(self.event)
        self.event.refresh_from_db()
        hero = next(
            s["props"]
            for s in self.event.landing_document["sections"]
            if s["type"] == "hero"
        )
        self.assertEqual(hero["headline"], "Custom booth headline")
        self.assertIn("August 1, 2026", hero["sessionDate"])

    def test_refresh_keeps_cleared_hero_description(self):
        apply_landing_template_to_event(self.event, template_id=None)
        self.event.refresh_from_db()
        doc = self.event.landing_document
        hero_sec = next(s for s in doc["sections"] if s["type"] == "hero")
        hero_sec["props"]["subheadline"] = ""
        hero_sec["props"]["body"] = ""
        cta = next(
            (s for s in doc["sections"] if s["type"] == "cta_banner"),
            None,
        )
        if cta:
            cta["props"]["subheadline"] = ""
        self.event.landing_document = doc
        self.event.save(update_fields=["landing_document", "updated_at"])

        refresh_event_landing_hydration(self.event)
        self.event.refresh_from_db()
        hero = next(
            s["props"]
            for s in self.event.landing_document["sections"]
            if s["type"] == "hero"
        )
        self.assertEqual(hero["subheadline"], "")
        self.assertEqual(hero["body"], "")
        saved_cta = next(
            (
                s["props"]
                for s in self.event.landing_document["sections"]
                if s["type"] == "cta_banner"
            ),
            None,
        )
        if saved_cta is not None:
            self.assertEqual(saved_cta["subheadline"], "")

    def test_all_builtin_template_keys_have_section_specs(self):
        for key, spec in BUILTIN_LANDING_TEMPLATES.items():
            self.assertTrue(spec.get("section_specs"), msg=key)
            self.assertTrue(spec.get("name"), msg=key)

    def test_public_landing_when_disabled_but_no_saved_layout(self):
        from apps.events.api.serializers import _event_landing_is_public

        self.event.landing_page = {"enabled": False}
        self.event.landing_document = {}
        self.event.save(update_fields=["landing_page", "landing_document", "updated_at"])
        self.assertTrue(_event_landing_is_public(self.event))

    def test_public_landing_hidden_when_disabled_with_saved_layout(self):
        from apps.events.api.serializers import _event_landing_is_public

        apply_landing_template_to_event(self.event, template_id=None)
        self.event.landing_page = {"enabled": False}
        self.event.save(update_fields=["landing_page", "updated_at"])
        self.assertFalse(_event_landing_is_public(self.event))

    def test_sync_published_template_to_linked_events(self):
        from apps.landing_pages.models import LandingPageStatus

        conference = LandingPage.objects.get(
            workspace=self.workspace,
            name="Conference / Summit",
        )
        conference.status = LandingPageStatus.PUBLISHED
        conference.save(update_fields=["status", "updated_at"])
        self.event.landing_page = {"enabled": False}
        self.event.landing_document = {}
        self.event.landing_page_template = conference
        self.event.save(
            update_fields=[
                "landing_page",
                "landing_document",
                "landing_page_template",
                "updated_at",
            ]
        )

        updated = sync_published_landing_template_to_events(conference)
        self.assertEqual(updated, 1)
        self.event.refresh_from_db()
        self.assertTrue(self.event.landing_page.get("enabled"))
        self.assertTrue(self.event.landing_document.get("sections"))

    def test_sync_published_template_does_not_replace_existing_event_page(self):
        from apps.landing_pages.models import LandingPageStatus

        apply_landing_template_to_event(self.event, template_id=None)
        self.event.refresh_from_db()
        doc = self.event.landing_document
        hero_sec = next(s for s in doc["sections"] if s["type"] == "hero")
        hero_sec["props"]["headline"] = "Keep this event headline"
        conference = LandingPage.objects.get(
            workspace=self.workspace,
            name="Conference / Summit",
        )
        conference.status = LandingPageStatus.PUBLISHED
        conference.save(update_fields=["status", "updated_at"])
        self.event.landing_document = doc
        self.event.landing_page_template = conference
        self.event.save(
            update_fields=[
                "landing_document",
                "landing_page_template",
                "updated_at",
            ]
        )

        updated = sync_published_landing_template_to_events(conference)
        self.assertEqual(updated, 0)
        self.event.refresh_from_db()
        hero = next(
            s["props"]
            for s in self.event.landing_document["sections"]
            if s["type"] == "hero"
        )
        self.assertEqual(hero["headline"], "Keep this event headline")
        types = [s["type"] for s in self.event.landing_document["sections"]]
        self.assertIn("book_demo", types)
        self.assertNotIn("cta_banner", types)

    def test_ensure_event_landing_template_link_sets_workspace_default(self):
        self.event.landing_page_template = None
        self.event.save(update_fields=["landing_page_template", "updated_at"])
        linked = ensure_event_landing_template_link(self.event)
        self.assertTrue(linked)
        self.event.refresh_from_db()
        self.assertEqual(self.event.landing_page_template.name, "Meeting Accelerator")

    def test_apply_without_name_does_not_create_settings_list_row(self):
        apply_landing_template_to_event(self.event, template_id=None)
        self.assertFalse(
            LandingPage.objects.filter(event=self.event).exists()
        )
        self.assertTrue(
            ensure_event_owned_landing_page(self.event)
        )
        page = LandingPage.objects.get(event=self.event)
        self.assertEqual(page.name, "Launch party landing")

    def test_apply_with_name_creates_event_owned_landing_page(self):
        booth = LandingPage.objects.get(
            workspace=self.workspace,
            name="Booth Traffic Generator",
        )
        apply_landing_template_to_event(
            self.event,
            template_id=booth.id,
            name="Launch booth page",
        )
        page = LandingPage.objects.get(event=self.event)
        self.assertEqual(page.name, "Launch booth page")
        self.assertFalse(page.is_default)
        self.assertEqual(page.schema, self.event.landing_document)
        self.assertEqual(
            LandingPage.objects.filter(
                workspace=self.workspace,
                event__isnull=True,
                name="Booth Traffic Generator",
            ).count(),
            1,
        )

    def test_apply_new_template_keeps_named_page_and_replaces_schema(self):
        booth = LandingPage.objects.get(
            workspace=self.workspace,
            name="Booth Traffic Generator",
        )
        conference = LandingPage.objects.get(
            workspace=self.workspace,
            name="Conference / Summit",
        )
        apply_landing_template_to_event(
            self.event,
            template_id=booth.id,
            name="Launch booth page",
        )
        apply_landing_template_to_event(
            self.event,
            template_id=conference.id,
        )
        pages = list(LandingPage.objects.filter(event=self.event))
        self.assertEqual(len(pages), 1)
        self.assertEqual(pages[0].name, "Launch booth page")
        types = [s["type"] for s in pages[0].schema["sections"]]
        self.assertIn("cta_banner", types)

    def test_sync_creates_settings_row_and_renames(self):
        apply_landing_template_to_event(self.event, template_id=None)
        self.assertFalse(LandingPage.objects.filter(event=self.event).exists())
        self.assertTrue(
            sync_event_owned_landing_page_from_document(
                self.event,
                name="Summit page",
            )
        )
        page = LandingPage.objects.get(event=self.event)
        self.assertEqual(page.name, "Summit page")
        self.assertEqual(page.schema, self.event.landing_document)
        self.assertTrue(
            sync_event_owned_landing_page_from_document(
                self.event,
                name="Summit page v2",
            )
        )
        page.refresh_from_db()
        self.assertEqual(page.name, "Summit page v2")
        self.assertEqual(
            LandingPage.objects.filter(event=self.event).count(),
            1,
        )

    def test_workspace_list_backfill_creates_missing_event_pages(self):
        apply_landing_template_to_event(self.event, template_id=None)
        created = ensure_workspace_event_owned_landing_pages(self.workspace)
        self.assertEqual(created, 1)
        self.assertEqual(
            LandingPage.objects.get(event=self.event).name,
            "Launch party landing",
        )
        self.assertEqual(
            ensure_workspace_event_owned_landing_pages(self.workspace),
            0,
        )
