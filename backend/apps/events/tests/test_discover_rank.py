from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.events.services.discover_intent import keyword_intent, parse_discover_intent
from apps.events.services.discover_rank import reciprocal_rank_fusion
from apps.events.services.directory_recommend import (
    recommend_directory_for_workspace,
    recommend_directory_legacy,
)
from apps.events.tasks import mark_past_directory_events
from apps.platform.models.event_directory import EventDirectoryEntry
from apps.platform.services.directory_places import parse_place


def _entry(**kwargs):
    name = kwargs.get("name") or "Event"
    slug = kwargs.pop("slug", None) or f"{name.lower().replace(' ', '-')[:40]}-{uuid4().hex[:8]}"
    defaults = {
        "slug": slug,
        "name": name,
        "status": "published",
        "start_date": date.today() + timedelta(days=30),
        "end_date": date.today() + timedelta(days=32),
        "payload": {},
    }
    defaults.update(kwargs)
    return EventDirectoryEntry.objects.create(**defaults)


class DirectoryPlaceTests(TestCase):
    def test_aliases_and_hyphenated_slugs(self):
        abu = parse_place("abu-dhabi")
        self.assertEqual(abu.city, "Abu Dhabi")
        self.assertEqual(abu.country, "AE")
        self.assertEqual(abu.region, "middle_east")

        self.assertEqual(parse_place("UAE").country, "AE")
        self.assertEqual(parse_place("Bengaluru").city, "Bengaluru")
        self.assertEqual(parse_place("Bangalore, India").city, "Bengaluru")
        self.assertEqual(parse_place("Bangalore, India").country, "IN")

        self.assertIn("southeast_asia", parse_place("events across SEA").regions)
        self.assertIn("apac", parse_place("APAC conferences").regions)
        self.assertIn("emea", parse_place("EMEA summit").regions)
        self.assertEqual(parse_place("Show top AI events for us").countries, ())
        self.assertEqual(parse_place("show us HR events").countries, ())
        self.assertNotIn("north_america", parse_place("saas events in latin america").regions)
        united = parse_place("conferences in the US")
        self.assertEqual(united.country, "US")
        self.assertEqual(united.region, "north_america")

    def test_georgia_is_the_country_unless_a_us_city_is_named(self):
        country = parse_place("Tbilisi, Georgia")
        self.assertEqual(country.country, "GE")
        self.assertEqual(country.states, ())

        state = parse_place("Atlanta, Georgia")
        self.assertIn("Georgia", state.states)
        self.assertEqual(state.country, "US")
        self.assertEqual(state.city, "Atlanta")

    def test_save_normalizes_hyphenated_location(self):
        entry = _entry(name="Abu Dhabi Finance", location="abu-dhabi", industry="fintech")
        self.assertEqual(entry.normalized_city, "Abu Dhabi")
        self.assertEqual(entry.normalized_country, "AE")
        self.assertEqual(entry.normalized_region, "middle_east")


class DiscoverIntentTests(TestCase):
    def test_keyword_fallback_structures_hr_prompt(self):
        intent = keyword_intent("HR tech events in India 2026", today=date(2026, 10, 1))
        self.assertIn("hr-tech", intent.topics)
        self.assertEqual(intent.countries, ["IN"])
        self.assertTrue(intent.hard_place)
        self.assertEqual(intent.date_from, date(2026, 1, 1))
        self.assertEqual(intent.date_to, date(2026, 12, 31))
        self.assertEqual(intent.source, "keyword")

    def test_broad_region_is_not_a_hard_place_filter(self):
        intent = keyword_intent("AI conferences in Europe next quarter", today=date(2026, 10, 1))
        self.assertIn("ai", intent.topics)
        self.assertIn("europe", intent.regions)
        self.assertFalse(intent.hard_place)
        self.assertEqual(intent.date_from, date(2027, 1, 1))
        self.assertEqual(intent.date_to, date(2027, 3, 31))

    def test_city_prompt_is_a_hard_filter(self):
        intent = keyword_intent("jewellery shows in Mumbai")
        self.assertIn("jewellery", intent.topics)
        self.assertEqual(intent.cities, ["Mumbai"])
        self.assertTrue(intent.hard_place)

    @override_settings(
        OPENAI_API_KEY="sk-test",
        DISCOVER_INTENT_USE_LLM=True,
        CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
    )
    @patch("apps.events.services.discover_intent.requests.post")
    def test_llm_json_is_cached_and_invalid_json_falls_back(self, post):
        cache.clear()
        post.return_value.ok = True
        post.return_value.status_code = 200
        post.return_value.json.return_value = {
            "choices": [
                {
                    "message": {
                        "content": (
                            '{"topics":["fintech"],"regions":[],"countries":["AE"],'
                            '"cities":["Dubai"],"date_from":"","date_to":"",'
                            '"format":"","audience":"","price":""}'
                        )
                    }
                }
            ]
        }
        first = parse_discover_intent("fintech events Dubai")
        second = parse_discover_intent("fintech events Dubai")
        self.assertEqual(first.source, "llm")
        self.assertEqual(first.cities, ["Dubai"])
        self.assertEqual(second.source, "llm")
        self.assertEqual(post.call_count, 1)

        cache.clear()
        post.return_value.ok = False
        post.return_value.status_code = 500
        fallback = parse_discover_intent("fintech events Dubai")
        self.assertEqual(fallback.source, "keyword")
        self.assertEqual(fallback.cities, ["Dubai"])

    @override_settings(
        OPENAI_API_KEY="sk-test",
        DISCOVER_INTENT_USE_LLM=True,
        CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
    )
    @patch("apps.events.services.discover_intent.requests.post")
    def test_a_named_city_stays_hard_when_the_model_adds_a_region(self, post):
        cache.clear()
        post.return_value.ok = True
        post.return_value.status_code = 200
        post.return_value.json.return_value = {
            "choices": [
                {
                    "message": {
                        "content": (
                            '{"topics":["fintech"],"regions":["asia","southeast_asia"],'
                            '"countries":["SG"],"cities":["Singapore"],'
                            '"date_from":"","date_to":"","format":"","audience":"","price":""}'
                        )
                    }
                }
            ]
        }
        intent = parse_discover_intent("Singapore fintech")
        self.assertEqual(intent.cities, ["Singapore"])
        self.assertEqual(intent.regions, [])
        self.assertTrue(intent.hard_place)


class DiscoverRankTests(TestCase):
    def test_rrf_rewards_agreement(self):
        scores = reciprocal_rank_fusion([["a", "b", "c"], ["b", "c", "a"]])
        self.assertGreater(scores["b"], scores["a"])

    def test_hr_prompt_keeps_synonyms_and_drops_other_countries(self):
        techhr = _entry(
            name="TechHR India 2026",
            location="Bengaluru, India",
            industry="hrtech",
            short_description="HR technology conference",
        )
        talent = _entry(
            name="Talent Summit",
            location="Bangalore, India",
            industry="talent",
            short_description="Workforce and recruiting leaders",
        )
        future = _entry(
            name="Future of Work",
            location="Mumbai, India",
            industry="workplace",
            short_description="Future of work summit",
        )
        _entry(
            name="UNLEASH World",
            location="Paris, France",
            industry="hr-tech",
            short_description="HR and future of work",
        )
        _entry(
            name="Draft HR",
            location="Delhi, India",
            industry="hrtech",
            status="draft",
        )
        _entry(
            name="Past HR",
            location="Pune, India",
            industry="hrtech",
            start_date=date.today() - timedelta(days=10),
            end_date=date.today() - timedelta(days=8),
        )
        unparsed = _entry(
            name="Undated HR Forum",
            location="Hyderabad, India",
            industry="hrtech",
            start_date=None,
            end_date=None,
        )
        prompt = "HR tech events in India 2026"
        old = recommend_directory_legacy(uuid4(), q=prompt, limit=50)
        new = recommend_directory_for_workspace(uuid4(), q=prompt, limit=50)
        new_ids = [row["id"] for row in new]
        self.assertIn(str(techhr.id), new_ids)
        self.assertIn(str(talent.id), new_ids)
        self.assertIn(str(future.id), new_ids)
        self.assertGreater(len(new), len(old))
        self.assertNotIn("UNLEASH World", [row["name"] for row in new])
        self.assertNotIn("Draft HR", [row["name"] for row in new])
        self.assertNotIn("Past HR", [row["name"] for row in new])
        self.assertEqual(new[-1]["id"], str(unparsed.id))
        self.assertTrue(new[-1]["dates_unparsed"])
        talent_row = next(row for row in new if row["id"] == str(talent.id))
        self.assertTrue(talent_row["match_reasons"])
        self.assertIn("name", talent_row)
        self.assertIn("source", talent_row)
        self.assertEqual(talent_row["source"], "directory")

    def test_europe_is_a_boost_not_a_hard_drop(self):
        _entry(name="AI Summit Berlin", location="Berlin, Germany", industry="ai")
        _entry(name="AI Summit Boston", location="Boston", industry="ai")
        rows = recommend_directory_for_workspace(
            uuid4(), q="AI conferences in Europe next quarter", limit=20
        )
        names = [row["name"] for row in rows]
        self.assertIn("AI Summit Berlin", names)
        self.assertIn("AI Summit Boston", names)
        self.assertLess(names.index("AI Summit Berlin"), names.index("AI Summit Boston"))

    def test_specific_city_stays_hard(self):
        _entry(name="Mumbai Jewellery Show", location="Mumbai, India", industry="jewellery")
        _entry(name="Delhi Jewellery Show", location="New Delhi, India", industry="jewellery")
        rows = recommend_directory_for_workspace(
            uuid4(), q="jewellery shows in Mumbai", limit=20
        )
        names = [row["name"] for row in rows]
        self.assertEqual(names, ["Mumbai Jewellery Show"])

    @override_settings(
        OPENAI_API_KEY="sk-test",
        DISCOVER_INTENT_USE_LLM=True,
        CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
    )
    @patch("apps.events.services.discover_intent.requests.post")
    @patch("apps.platform.services.directory_embeddings.search_directory_embeddings", return_value={})
    def test_city_and_topic_drops_other_places(self, _search, post):
        cache.clear()
        post.return_value.ok = True
        post.return_value.status_code = 200
        post.return_value.json.return_value = {
            "choices": [
                {
                    "message": {
                        "content": (
                            '{"topics":["fintech"],"regions":["asia","apac"],'
                            '"countries":["SG"],"cities":["Singapore"],'
                            '"date_from":"","date_to":"","format":"","audience":"","price":""}'
                        )
                    }
                }
            ]
        }
        _entry(name="Singapore Fintech Festival", location="Singapore", industry="fintech")
        _entry(
            name="Payments Summit Singapore",
            location="Marina Bay, Singapore",
            industry="payments",
        )
        _entry(name="New York Fintech Week", location="New York", industry="fintech")
        _entry(name="Paris Fintech Forum", location="Paris, France", industry="fintech")
        rows = recommend_directory_for_workspace(uuid4(), q="Singapore fintech", limit=20)
        names = [row["name"] for row in rows]
        self.assertIn("Singapore Fintech Festival", names)
        self.assertIn("Payments Summit Singapore", names)
        self.assertNotIn("New York Fintech Week", names)
        self.assertNotIn("Paris Fintech Forum", names)

    @patch(
        "apps.platform.services.directory_embeddings.search_directory_embeddings",
    )
    def test_vector_hit_skips_the_topic_gate(self, search):
        rescued = _entry(
            name="Workplace Gathering",
            location="London, UK",
            industry="general",
            short_description="Operators compare notes",
        )
        _entry(name="Baking Expo", location="London, UK", industry="food")
        search.return_value = {rescued.id: 0.82}
        rows = recommend_directory_for_workspace(uuid4(), q="HR tech events", limit=20)
        names = [row["name"] for row in rows]
        self.assertIn("Workplace Gathering", names)
        self.assertNotIn("Baking Expo", names)
        rescued_row = next(row for row in rows if row["name"] == "Workplace Gathering")
        self.assertEqual(rescued_row["match"], "vector")
        self.assertTrue(
            any("Similar" in reason for reason in rescued_row["match_reasons"])
        )

    def test_backfill_is_dry_run_until_apply(self):
        entry = _entry(name="Dubai Fintech", location="Dubai", industry="fintech")
        EventDirectoryEntry.objects.filter(pk=entry.pk).update(
            normalized_country="",
            normalized_region="",
            normalized_city="",
        )
        call_command("backfill_directory_locations")
        entry.refresh_from_db()
        self.assertEqual(entry.normalized_city, "")
        call_command("backfill_directory_locations", apply=True)
        entry.refresh_from_db()
        self.assertEqual(entry.normalized_city, "Dubai")
        self.assertEqual(entry.normalized_country, "AE")

    def test_past_flag_does_not_unpublish(self):
        entry = _entry(
            name="Finished Summit",
            location="London",
            start_date=timezone.localdate() - timedelta(days=5),
            end_date=timezone.localdate() - timedelta(days=4),
        )
        result = mark_past_directory_events()
        entry.refresh_from_db()
        self.assertEqual(entry.status, "published")
        self.assertEqual(entry.schedule_flag, "past")
        self.assertGreaterEqual(result["marked_past"], 1)
