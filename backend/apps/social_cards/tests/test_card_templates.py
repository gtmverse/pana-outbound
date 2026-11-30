"""Tests for countdown, speakers, announcement, agenda, and venue composition templates."""

from django.test import TestCase

from apps.social_cards.services.card_template_resolver import template_id_from_prompt
from apps.social_cards.services.composition_builder import (
    apply_card_template_if_needed,
    build_agenda_composition,
    build_announcement_composition,
    build_countdown_composition,
    build_speakers_lineup_composition,
    build_venue_composition,
)
from apps.social_cards.services.composition_validator import validate_composition
from apps.social_cards.services.social_card_generator import _finalize_composition


class CardTemplateTests(TestCase):
    def test_detect_countdown_prompt(self):
        self.assertEqual(template_id_from_prompt("3 days left countdown purple"), "countdown")

    def test_detect_speakers_prompt(self):
        self.assertEqual(template_id_from_prompt("Speaker lineup card meet our speakers"), "speakers_lineup")

    def test_detect_announcement_prompt(self):
        self.assertEqual(template_id_from_prompt("Save the date for our launch event"), "event_announcement")

    def test_detect_agenda_prompt(self):
        self.assertEqual(template_id_from_prompt("Event agenda overview for the conference"), "agenda_overview")

    def test_detect_venue_prompt(self):
        self.assertEqual(template_id_from_prompt("Venue spotlight see you in Austin"), "venue_spotlight")

    def test_countdown_composition_valid(self):
        comp = build_countdown_composition(
            subheadline="Until SaaS Summit",
            cta_label="Register Now",
            accent="#7c3aed",
            countdown_days="3",
            countdown_label="DAYS LEFT",
        )
        self.assertEqual(validate_composition(comp), [])
        self.assertIn("CountdownRing", str(comp))
        self.assertIn("BgCinematicDark", str(comp))

    def test_speakers_composition_valid(self):
        comp = build_speakers_lineup_composition(
            headline="Meet Industry Leaders",
            subheadline="Learn from the best.",
            cta_label="Register",
            accent="#ec4899",
            speakers=[
                {"name": "Alex", "title": "CEO", "imageUrl": ""},
                {"name": "Jordan", "title": "CTO", "imageUrl": ""},
                {"name": "Sam", "title": "VP", "imageUrl": ""},
                {"name": "Casey", "title": "CMO", "imageUrl": ""},
            ],
        )
        self.assertEqual(validate_composition(comp), [])
        self.assertIn("SpeakerGrid2x2", str(comp))
        self.assertIn("HeadlineLG", str(comp))

    def test_finalize_countdown_overrides_networking(self):
        prompt = "Countdown 5 days left. Purple accent. Register now."
        out = _finalize_composition(
            {
                "version": 1,
                "canvas": {"size": "1080x1080"},
                "theme": {},
                "assets": {},
                "image_requests": [],
                "tree": {"id": "root", "type": "Layer", "children": []},
            },
            content={"headline": "", "subheadline": "Until Demo Conf", "cta_label": "Register"},
            branding={"accent": "#7c3aed"},
            prompt=prompt,
            export_size="1080x1080",
            event_context={"name": "Demo Conf", "dates": "2026-09-01", "location": "SF"},
        )
        self.assertIn("CountdownRing", str(out))
        ring = None
        for node in out["tree"]["children"]:
            if isinstance(node, dict) and node.get("type") == "Stack":
                for child in node.get("children", []):
                    if child.get("id") == "hero":
                        for c in child.get("children", []):
                            if c.get("component") == "CountdownRing":
                                ring = c
        self.assertIsNotNone(ring)
        self.assertEqual(ring["props"]["value"], "5")

    def test_apply_speakers_template(self):
        prompt = "Meet our speakers lineup. Headline Meet Industry Leaders."
        out = apply_card_template_if_needed(
            {"version": 1, "assets": {}, "image_requests": [], "tree": {"id": "root", "type": "Layer", "children": []}},
            content={
                "headline": "Meet Industry Leaders",
                "subheadline": "Top voices in SaaS.",
                "cta_label": "Register",
            },
            branding={"accent": "#7c3aed"},
            export_size="1080x1080",
            user_prompt=prompt,
            event_context={"speakers": [{"name": "Jane Doe", "title": "CEO", "photo_url": ""}]},
        )
        self.assertIn("SpeakerGrid2x2", str(out))
        self.assertIn("HeadlineLG", str(out))

    def test_announcement_composition_valid(self):
        comp = build_announcement_composition(
            headline="SaaS Summit 2026",
            subheadline="The premier B2B conference.",
            cta_label="Register",
            accent="#7c3aed",
            stat_line="500+ attendees expected",
        )
        self.assertEqual(validate_composition(comp), [])
        self.assertIn("BgDarkGradient", str(comp))
        self.assertIn("EyebrowText", str(comp))

    def test_agenda_composition_valid(self):
        comp = build_agenda_composition(
            headline="Agenda Overview",
            cta_label="View Full Agenda",
            accent="#ec4899",
            agenda_items=[
                {"title": "Day 1", "subtitle": "Keynotes"},
                {"title": "Day 2", "subtitle": "Workshops"},
            ],
        )
        self.assertEqual(validate_composition(comp), [])
        self.assertIn("AgendaTimeline", str(comp))

    def test_venue_composition_valid(self):
        comp = build_venue_composition(
            headline="See You in Austin!",
            subheadline="Austin Convention Center",
            cta_label="View Location",
            accent="#3b82f6",
        )
        self.assertEqual(validate_composition(comp), [])
        self.assertIn("VenuePinGraphic", str(comp))
        self.assertIn("VenueAddressBlock", str(comp))

    def test_finalize_agenda_overrides_networking(self):
        prompt = "Event agenda overview. Headline Conference Schedule."
        out = _finalize_composition(
            {
                "version": 1,
                "canvas": {"size": "1080x1080"},
                "theme": {},
                "assets": {},
                "image_requests": [],
                "tree": {"id": "root", "type": "Layer", "children": []},
            },
            content={"headline": "Conference Schedule", "cta_label": "View Agenda"},
            branding={"accent": "#7c3aed"},
            prompt=prompt,
            export_size="1080x1080",
            event_context={"name": "Demo Conf", "dates": "2026-09-01", "location": "SF"},
        )
        self.assertIn("AgendaTimeline", str(out))
        self.assertIn("BgDarkGradient", str(out))

    def test_apply_venue_template(self):
        prompt = "Venue spotlight see you in Austin. View location."
        out = apply_card_template_if_needed(
            {"version": 1, "assets": {}, "image_requests": [], "tree": {"id": "root", "type": "Layer", "children": []}},
            content={"headline": "See You in Austin!", "subheadline": "Convention Center", "cta_label": "View Location"},
            branding={"accent": "#7c3aed"},
            export_size="1080x1080",
            user_prompt=prompt,
            event_context={"city": "Austin", "venue": "Convention Center", "location": "Austin, TX"},
        )
        self.assertIn("VenuePinGraphic", str(out))
        self.assertIn("BgDarkGradient", str(out))
