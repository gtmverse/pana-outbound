"""Page enrichment fills empty discovery fields without a second fetch."""

from datetime import date
from unittest.mock import patch

from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from apps.events.api.discovery_views import _serialize_discovered_rows
from apps.events.models.discovered_event import DiscoveredEvent, DiscoveredEventStatus
from apps.events.services.discovered_to_directory import map_discovered_to_directory_fields
from apps.events.services.discovery_enrich import enrich_from_page, short_description
from apps.events.services.discovery_validate import PageEvidence, extract_page_metadata
from apps.events.services.event_discovery import (
    _validate_row,
    build_discovery_prompt,
    upsert_discovered_events,
)
from apps.workspaces.models import Workspace

EVENT_HTML = """
<html><head>
<title>Northstar Summit</title>
<meta name="description" content="Meta description that should lose to the event block.">
<meta property="og:description" content="Open Graph description of the summit for operators.">
<meta property="og:image" content="/images/sponsor-logo.png">
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BusinessEvent",
      "name": "Northstar Summit",
      "description": "Northstar Summit brings operators together for two days on growth, hiring, and leadership. The programme is published by the organiser.",
      "image": "/images/hero.jpg",
      "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
      "maximumAttendeeCapacity": 1200,
      "location": {
        "@type": "Place",
        "name": "Courthouse Hotel Shoreditch",
        "address": {
          "@type": "PostalAddress",
          "streetAddress": "335-337 Old Street",
          "addressLocality": "London",
          "addressRegion": "England",
          "addressCountry": "United Kingdom"
        }
      },
      "organizer": {"@type": "Organization", "name": "Northstar", "url": "https://northstar.example/about"},
      "offers": {"@type": "Offer", "price": "495", "priceCurrency": "GBP", "url": "https://northstar.example/tickets"},
      "performer": [{"@type": "Person", "name": "Ada Lovelace"}]
    }
  ]
}
</script>
</head><body><h1>Northstar Summit</h1></body></html>
"""

HR_HTML = """
<html><head>
<meta property="og:description" content="Join HR Vision London 2026 – a future of work conference on HR tech, leadership, diversity and the evolving employee experience.">
<meta property="og:image" content="https://hrvision.example/assets/sponsor-group.png">
<script type="application/ld+json">{"@type": "FAQPage", "mainEntity": []}</script>
<script type="application/ld+json">{not json</script>
<script type="application/ld+json">
{"@type": "Organization", "name": "HR Vision", "url": "https://hrvision.example"}
</script>
</head><body>HR Vision</body></html>
"""

FREE_HTML = """
<html><head>
<script type="application/ld+json">
{"@type":"Event","name":"Open House","description":"A free community open house for local founders and operators who want a short afternoon of talks.","offers":{"price":"0","priceCurrency":"GBP"},"eventAttendanceMode":"https://schema.org/OnlineEventAttendanceMode","image":"http://cdn.example/hero.jpg"}
</script>
</head><body>Open House</body></html>
"""


class _Response:
    def __init__(self, url, text, status=200):
        self.status_code = status
        self.url = url
        self.text = text


def _page_from(html, url):
    meta = extract_page_metadata(html)
    return PageEvidence(
        url_original=url,
        url_final=url,
        http_status=200,
        meta_description=meta["meta_description"],
        og_description=meta["og_description"],
        og_image=meta["og_image"],
        twitter_image=meta["twitter_image"],
        jsonld=meta["jsonld"],
    )


class EnrichUnitTests(SimpleTestCase):
    def test_jsonld_event_fills_description_image_venue_organiser_and_ticket(self):
        page = _page_from(EVENT_HTML, "https://northstar.example/summit")
        filled, sources = enrich_from_page({"event_name": "Northstar Summit"}, page)
        self.assertIn("operators", filled["description"])
        self.assertIn("growth", filled["description"])
        self.assertEqual(filled["image_url"], "https://northstar.example/images/hero.jpg")
        self.assertEqual(filled["venue"]["name"], "Courthouse Hotel Shoreditch")
        self.assertEqual(filled["venue"]["city"], "London")
        self.assertEqual(filled["organizer_name"], "Northstar")
        self.assertEqual(filled["format"], "in_person")
        self.assertEqual(filled["audience_size"], 1200)
        self.assertEqual(filled["ticket_price"]["from"], 495)
        self.assertEqual(filled["speakers_highlight"], ["Ada Lovelace"])
        self.assertEqual(sources["image_url"], "jsonld.image")
        self.assertNotIn("sponsor", filled["image_url"])

    def test_hr_vision_uses_description_and_organiser_but_not_the_sponsor_logo(self):
        page = _page_from(HR_HTML, "https://hrvision.example/london")
        filled, sources = enrich_from_page({"event_name": "HR Vision London"}, page)
        self.assertIn("future of work", filled["description"])
        self.assertEqual(filled["organizer_name"], "HR Vision")
        self.assertEqual(sources["description"], "og:description")
        self.assertFalse(filled.get("image_url"))

    def test_model_values_stay_unless_description_is_short_or_image_is_missing(self):
        page = _page_from(EVENT_HTML, "https://northstar.example/summit")
        long = "A" * 90
        filled, _sources = enrich_from_page(
            {
                "event_name": "Northstar Summit",
                "description": long,
                "organizer_name": "Kept Org",
                "image_url": "https://northstar.example/kept.jpg",
                "venue": {"name": "Kept Venue", "city": "Paris"},
            },
            page,
        )
        self.assertEqual(filled["description"], long)
        self.assertEqual(filled["organizer_name"], "Kept Org")
        self.assertEqual(filled["image_url"], "https://northstar.example/kept.jpg")
        self.assertEqual(filled["venue"]["name"], "Kept Venue")

        short = enrich_from_page({"description": "Too short.", "event_name": "Northstar Summit"}, page)[0]
        self.assertIn("growth", short["description"])

    def test_bad_jsonld_is_ignored_and_relative_http_images_are_rejected(self):
        meta = extract_page_metadata(HR_HTML)
        types = [block.get("@type") for block in meta["jsonld"]]
        self.assertIn("Organization", types)
        self.assertNotIn(None, types)
        page = _page_from(FREE_HTML, "https://openhouse.example/event")
        filled, _sources = enrich_from_page({}, page)
        self.assertEqual(filled["ticket_price"]["is_free"], True)
        self.assertEqual(filled["format"], "virtual")
        self.assertFalse(filled.get("image_url"))

    def test_prompt_asks_for_the_new_fields_and_still_forbids_invention(self):
        _system, prompt = build_discovery_prompt(Workspace(name="Acme", currency="USD"), None)
        for name in ("description", "organizer_name", "audience", "ticket_price", "speakers_highlight"):
            self.assertIn(name, prompt)
        self.assertIn("Do not invent", prompt)


@override_settings(
    DISCOVERY_PAGE_CORROBORATE=True,
    DISCOVERY_REQUIRE_SOURCE_URL=False,
    DISCOVERY_VERIFY_URLS=False,
)
class ShortDescriptionTests(SimpleTestCase):
    def test_abbreviation_does_not_end_the_sentence(self):
        text = "Dr. Smith opens the event. The rest of the programme follows."
        self.assertIn("Smith opens", short_description(text))
        self.assertNotEqual(short_description(text), "Dr.")

    def test_long_first_sentence_stops_on_a_word(self):
        sentence = ("word " * 70).strip() + "."
        self.assertGreater(len(sentence), 200)
        result = short_description(sentence)
        self.assertLessEqual(len(result), 200)
        self.assertFalse(result.endswith("wor"))
        self.assertTrue(result.endswith("word"))


@override_settings(
    DISCOVERY_PAGE_CORROBORATE=True,
    DISCOVERY_REQUIRE_SOURCE_URL=False,
    DISCOVERY_VERIFY_URLS=False,
)
class ValidateEnrichTests(SimpleTestCase):
    @patch("apps.events.services.event_discovery._discovery_today", return_value=date(2026, 7, 1))
    @patch("apps.events.services.discovery_validate.public_http_request")
    def test_page_is_fetched_once_and_page_numbers_are_kept(self, fetch, _today):
        fetch.return_value = _Response("https://northstar.example/summit", EVENT_HTML)
        row = _validate_row(
            {
                "event_name": "Northstar Summit",
                "event_url": "https://northstar.example/summit",
                "start_date": "2026-11-04",
                "end_date": "2026-11-06",
                "icp_fit_score": 80,
                "expected_attendance": 9000,
                "audience_size": 50,
                "ticket_price": {"from": 1, "currency": "USD"},
                "description": "x" * 2000,
            }
        )
        self.assertEqual(fetch.call_count, 1)
        self.assertIsNotNone(row)
        self.assertEqual(row.expected_attendance, 0)
        self.assertEqual(row.audience_size, 1200)
        self.assertEqual(row.ticket_price["from"], 495)
        self.assertLessEqual(len(row.description), 1200)
        self.assertEqual(row.organizer_name, "Northstar")
        self.assertEqual(row.event_format, "in_person")

    @patch("apps.events.services.event_discovery._discovery_today", return_value=date(2026, 7, 1))
    def test_invented_numbers_without_a_page_stay_empty(self, _today):
        with override_settings(DISCOVERY_PAGE_CORROBORATE=False):
            row = _validate_row(
                {
                    "event_name": "Future Summit",
                    "start_date": "2026-11-04",
                    "icp_fit_score": 80,
                    "audience_size": 4000,
                    "description": "A real sentence about the summit for founders.",
                    "organizer_name": "Future Org",
                    "format": "hybrid",
                }
            )
        self.assertEqual(row.audience_size, None)
        self.assertEqual(row.ticket_price, {})
        self.assertEqual(row.organizer_name, "Future Org")
        self.assertEqual(row.event_format, "hybrid")
        self.assertIn("founders", row.description)

    @override_settings(DISCOVERY_PAGE_CORROBORATE=False, DISCOVERY_VERIFY_URLS=True, DISCOVERY_REQUIRE_SOURCE_URL=False)
    @patch("apps.events.services.event_discovery._discovery_today", return_value=date(2026, 7, 1))
    @patch("socket.getaddrinfo", return_value=[(2, 1, 6, "", ("1.1.1.1", 0))])
    @patch("apps.events.services.discovery_validate.public_http_request")
    def test_organizer_url_is_not_fetched(self, fetch, _dns, _today):
        fetch.return_value.status_code = 200
        same_site = _validate_row(
            {
                "event_name": "Northstar Summit",
                "event_url": "https://northstar.example/summit",
                "organizer_url": "https://northstar.example/about",
                "start_date": "2026-11-04",
                "icp_fit_score": 80,
            }
        )
        off_site = _validate_row(
            {
                "event_name": "Northstar Summit",
                "event_url": "https://northstar.example/summit",
                "organizer_url": "https://evil.example/org",
                "start_date": "2026-11-04",
                "icp_fit_score": 80,
            }
        )
        called = " ".join(str(call.args[1]) for call in fetch.call_args_list if len(call.args) > 1)
        self.assertNotIn("evil.example", called)
        self.assertNotIn("northstar.example/about", called)
        self.assertEqual(same_site.organizer_url, "https://northstar.example/about")
        self.assertEqual(off_site.organizer_url, "")


@override_settings(DISCOVERY_PAGE_CORROBORATE=False, DISCOVERY_REQUIRE_SOURCE_URL=False)
class PersistEnrichTests(TestCase):
    def test_research_does_not_wipe_enriched_fields(self):
        workspace = Workspace.objects.create(name="Search Co")
        first, _rows = upsert_discovered_events(
            workspace.id,
            [
                {
                    "event_name": "Kept Summit",
                    "start_date": "2027-05-01",
                    "icp_fit_score": 80,
                    "description": "Kept Summit is a two-day meeting for operators. The second sentence explains the programme.",
                    "organizer_name": "Kept Org",
                }
            ],
        )
        self.assertEqual(first["created"], 1)
        second, _rows = upsert_discovered_events(
            workspace.id,
            [{"event_name": "Kept Summit", "start_date": "2027-05-01", "icp_fit_score": 81}],
        )
        self.assertEqual(second["updated"], 1)
        row = DiscoveredEvent.objects.get(workspace=workspace, event_name="Kept Summit")
        self.assertIn("operators", row.payload["event_description"])
        self.assertEqual(row.payload["organiser_name"], "Kept Org")

    def test_unknown_organiser_is_not_the_workspace_name(self):
        workspace = Workspace.objects.create(name="Customer Workspace")
        row = DiscoveredEvent.objects.create(
            workspace=workspace,
            dedupe_key="organiser-empty",
            event_name="HR Vision London",
            start_date=date(2026, 11, 1),
            city="London",
            country="United Kingdom",
            status=DiscoveredEventStatus.SUGGESTED,
            payload={
                "event_name": "HR Vision London",
                "event_url": "https://hrvision.example/london",
                "event_description": "A future of work conference.",
                "short_description": "A future of work conference.",
                "venue": {"name": "Courthouse Hotel Shoreditch", "city": "London"},
                "venue_name": "Courthouse Hotel Shoreditch",
                "format": "in_person",
                "image_url": "https://hrvision.example/hero.jpg",
                "icp_fit_reason": "Fits the HR team",
                "validation": {
                    "status": "verified",
                    "evidence": {"text_excerpt": "secret"},
                    "claimed": {"event_name": "HR Vision"},
                    "issues": [{"code": "x"}],
                    "corrections": {"city": "London"},
                },
                "enrichment_sources": {"description": "og:description"},
                "directory_submission": {"entry_id": "should-not-leak"},
            },
            fetched_at=timezone.now(),
        )
        fields = map_discovered_to_directory_fields(row)
        self.assertEqual(fields["organiser_name"], "")
        self.assertNotEqual(fields["organiser_name"], workspace.name)
        self.assertIn("Courthouse Hotel Shoreditch", fields["location"])
        self.assertIn("person", fields["format"])
        self.assertEqual(fields["logo_url"], "https://hrvision.example/hero.jpg")
        self.assertEqual(fields["payload"]["event_description"], "A future of work conference.")
        self.assertEqual(fields["short_description"], "A future of work conference.")

        serialized = _serialize_discovered_rows([row], set())[0]
        self.assertEqual(serialized["venue_name"], "Courthouse Hotel Shoreditch")
        self.assertEqual(serialized["event_description"], "A future of work conference.")
        self.assertEqual(serialized["validation_status"], "verified")
        self.assertNotIn("directory_submission", serialized)
        self.assertNotIn("evidence", serialized.get("payload", {}).get("validation", {}))
        self.assertNotIn("enrichment_sources", serialized["payload"])
        self.assertNotIn("claimed", serialized["payload"].get("validation", {}))
        self.assertNotIn("issues", serialized["payload"].get("validation", {}))
        self.assertNotIn("corrections", serialized["payload"].get("validation", {}))

    def test_sydney_hotel_does_not_clear_london(self):
        from apps.platform.models.event_directory import EventDirectoryEntry

        workspace = Workspace.objects.create(name="Venue WS")
        row = DiscoveredEvent.objects.create(
            workspace=workspace,
            dedupe_key="sydney-hotel",
            event_name="London Summit",
            start_date=date(2026, 11, 1),
            city="London",
            country="United Kingdom",
            status=DiscoveredEventStatus.SUGGESTED,
            payload={
                "event_name": "London Summit",
                "venue": {"name": "Sydney Hotel", "city": "London", "country": "United Kingdom"},
                "venue_name": "Sydney Hotel",
            },
        )
        fields = map_discovered_to_directory_fields(row)
        entry = EventDirectoryEntry.objects.create(
            slug=fields["slug"],
            name=fields["name"],
            location=fields["location"],
            payload=fields["payload"],
            start_date=fields["start_date"],
        )
        self.assertEqual(entry.normalized_city, "London")
