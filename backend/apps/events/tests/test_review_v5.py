"""Country words must not be cut out of other search words."""

from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings

from apps.events.services.discover_intent import keyword_intent
from apps.events.services.discover_rank import rank_directory_prompt
from apps.platform.models.event_directory import EventDirectoryEntry

LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


def _entry(**kwargs):
    name = kwargs.get("name") or "Event"
    slug = kwargs.pop("slug", None) or f"{name.lower().replace(' ', '-')[:40]}-{uuid4().hex[:8]}"
    defaults = {
        "slug": slug,
        "name": name,
        "status": "published",
        "review_status": "approved",
        "start_date": date.today() + timedelta(days=30),
        "end_date": date.today() + timedelta(days=32),
        "payload": {},
    }
    defaults.update(kwargs)
    return EventDirectoryEntry.objects.create(**defaults)


@override_settings(DISCOVER_INTENT_USE_LLM=False, OPENAI_API_KEY="", CACHES=LOCMEM)
class CountryWordTermTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_country_labels_are_whole_words_only(self):
        self.assertEqual(keyword_intent("cybersecurity events in the US").terms, ["cybersecurity"])
        self.assertEqual(keyword_intent("business conferences in USA").terms, ["business"])
        self.assertEqual(keyword_intent("nursing conferences in UK").terms, ["nursing"])
        self.assertEqual(keyword_intent("Indian startup events in India").terms, ["indian", "startup"])
        self.assertEqual(keyword_intent("status of fintech events in the US").terms, ["status", "fintech"])

    def test_place_only_prompts_still_have_no_terms(self):
        self.assertEqual(keyword_intent("events in Singapore").terms, [])
        self.assertEqual(keyword_intent("conferences in the US next month").terms, [])

    @patch("apps.platform.services.directory_embeddings.search_directory_embeddings", return_value={})
    def test_cybersecurity_events_in_the_us_are_returned(self, _vectors):
        match = _entry(
            name="Black Hat USA",
            industry="Cybersecurity",
            short_description="A cybersecurity conference",
            location="Las Vegas, United States",
        )
        _entry(name="London Security Week", industry="Cybersecurity", location="London, United Kingdom")
        names = [row["name"] for row in rank_directory_prompt(None, q="cybersecurity events in the US")]
        self.assertIn(match.name, names)
        self.assertNotIn("London Security Week", names)
