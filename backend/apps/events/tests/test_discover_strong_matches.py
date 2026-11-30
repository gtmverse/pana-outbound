"""Strong matches are the only rows that can skip AI search."""

from datetime import date
from io import StringIO
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models.discovered_event import DiscoveredEvent, DiscoveredEventStatus
from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.discover_intent import keyword_intent
from apps.events.services.directory_recommend import recommend_directory_for_workspace
from apps.platform.models.event_directory import EventDirectoryEntry
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()
LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
KERALA_PROMPT = "jewellery trade shows in Kerala 2026-2027"
EUROPE_PROMPT = "HR tech events in Europe 2027"


def _entry(**kwargs):
    name = kwargs.get("name") or "Event"
    slug = kwargs.pop("slug", None) or f"{name.lower().replace(' ', '-')[:40]}-{uuid4().hex[:8]}"
    defaults = {
        "slug": slug,
        "name": name,
        "status": "published",
        "review_status": "approved",
        "start_date": date(2026, 11, 1),
        "end_date": date(2026, 11, 3),
        "payload": {},
        "event_url": f"https://events.example/{uuid4().hex[:10]}",
    }
    defaults.update(kwargs)
    return EventDirectoryEntry.objects.create(**defaults)


def _vectors(*_args, **_kwargs):
    return {row.id: 0.25 for row in EventDirectoryEntry.objects.all()}


@override_settings(DISCOVER_INTENT_USE_LLM=False, OPENAI_API_KEY="sk-test", CACHES=LOCMEM, DEBUG=True)
class DiscoverStrongMatchTests(TestCase):
    def setUp(self):
        cache.clear()
        self.date_patch = patch("django.utils.timezone.localdate", return_value=date(2026, 6, 1))
        self.vector_patch = patch(
            "apps.platform.services.directory_embeddings.search_directory_embeddings",
            side_effect=_vectors,
        )
        self.embed_patch = patch(
            "apps.platform.services.directory_search.refresh_search_vectors",
            return_value=None,
        )
        self.date_patch.start()
        self.vector_patch.start()
        self.embed_patch.start()
        self.addCleanup(self.date_patch.stop)
        self.addCleanup(self.vector_patch.stop)
        self.addCleanup(self.embed_patch.stop)

        self.user = User.objects.create_user(email="strong@example.com", password="pass12345")
        self.workspace = Workspace.objects.create(name="Strong Search")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

        _entry(
            name="Kerala Gem and Jewellery Show",
            location="Kochi, India",
            industry="Jewellery",
            status="draft",
            review_status="pending",
            start_date=date(2026, 12, 4),
            end_date=date(2026, 12, 6),
        )
        self.jaipur = _entry(
            name="Jaipur Jewellery Show",
            location="Jaipur, India",
            industry="Jewellery",
            start_date=date(2026, 12, 11),
            end_date=date(2026, 12, 13),
        )
        self.hong_kong = _entry(
            name="SEASONS",
            location="Hong Kong",
            industry="Jewellery",
            start_date=date(2026, 11, 5),
            end_date=date(2026, 11, 8),
        )
        self.miami = _entry(
            name="JIS Fall",
            location="Miami, USA",
            industry="Jewellery",
            start_date=date(2026, 10, 20),
            end_date=date(2026, 10, 22),
        )
        self.unleash = _entry(
            name="UNLEASH World 2026",
            location="Paris, France",
            industry="HR",
            start_date=date(2026, 10, 20),
            end_date=date(2026, 10, 22),
        )
        self.berlin = _entry(
            name="HR Tech Berlin 2027",
            location="Berlin, Germany",
            industry="HR tech",
            start_date=date(2027, 3, 10),
            end_date=date(2027, 3, 12),
        )
        self.vegas = _entry(
            name="HR Technology Conference",
            location="Las Vegas, USA",
            industry="HR",
            start_date=date(2026, 10, 13),
            end_date=date(2026, 10, 16),
        )
        self.abu_dhabi = _entry(
            name="HR World Summit UAE",
            location="Abu Dhabi, UAE",
            industry="HR",
            start_date=date(2026, 11, 17),
            end_date=date(2026, 11, 18),
        )
        self.madrid = _entry(
            name="Tech Show Madrid",
            location="Madrid, Spain",
            industry="SaaS HR",
            start_date=date(2026, 11, 4),
            end_date=date(2026, 11, 5),
        )
        for index in range(30):
            _entry(
                name=f"Logistics Expo {index}",
                location="Chicago, USA",
                industry="logistics",
                start_date=date(2026, 11, 1),
                end_date=date(2026, 11, 2),
            )

    def test_kerala_year_range_is_a_hard_place_with_no_strong_rows(self):
        intent = keyword_intent(KERALA_PROMPT, today=date(2026, 6, 1))
        self.assertIn("Kerala", intent.states)
        self.assertEqual(intent.countries, ["IN"])
        self.assertTrue(intent.hard_place)
        self.assertEqual(intent.date_from, date(2026, 1, 1))
        self.assertEqual(intent.date_to, date(2027, 12, 31))

        rows = recommend_directory_for_workspace(self.workspace.id, q=KERALA_PROMPT, limit=80)
        names = [row["name"] for row in rows]
        self.assertNotIn("Kerala Gem and Jewellery Show", names)
        self.assertEqual(sum(1 for row in rows if row["strong"]), 0)
        for row in rows:
            self.assertFalse(row["strong"])
            self.assertGreaterEqual(row["match_tier"], 1)
        self.assertNotIn(self.jaipur.name, [row["name"] for row in rows if row["strong"]])
        self.assertNotIn(self.hong_kong.name, [row["name"] for row in rows if row["strong"]])
        self.assertNotIn(self.miami.name, [row["name"] for row in rows if row["strong"]])
        self.assertLessEqual(sum(1 for row in rows if not row["strong"]), 12)
        self.assertFalse(any(name.startswith("Logistics Expo") for name in names))

    def test_europe_2027_ranks_strong_matches_first(self):
        rows = recommend_directory_for_workspace(self.workspace.id, q=EUROPE_PROMPT, limit=80)
        self.assertEqual(rows[0]["name"], self.berlin.name)
        self.assertTrue(rows[0]["strong"])
        self.assertEqual(rows[0]["match_tier"], 0)
        strong = [row for row in rows if row["strong"]]
        self.assertEqual([row["name"] for row in strong], [self.berlin.name])
        by_name = {row["name"]: row for row in rows}
        for name in (self.unleash.name, self.vegas.name, self.abu_dhabi.name):
            self.assertIn(name, by_name)
            self.assertFalse(by_name[name]["strong"])
            self.assertGreaterEqual(by_name[name]["match_tier"], 2)
        names = [row["name"] for row in rows]
        self.assertLess(names.index(self.unleash.name), names.index(self.vegas.name))
        self.assertLess(names.index(self.unleash.name), names.index(self.abu_dhabi.name))
        self.assertLess(names.index(self.madrid.name), names.index(self.vegas.name))
        self.assertLess(names.index(self.madrid.name), names.index(self.abu_dhabi.name))
        self.assertLessEqual(sum(1 for row in rows if not row["strong"]), 12)
        self.assertFalse(any(name.startswith("Logistics Expo") for name in names))

    def test_recommend_response_includes_the_strong_count(self):
        response = self.client.get(
            f"/api/v1/{self.workspace.id}/events/directory/recommend/",
            {"q": EUROPE_PROMPT, "limit": 80},
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["strong_count"], 1)
        self.assertIn("discovery_min_results", response.data)
        self.assertTrue(any(row["strong"] for row in response.data["results"]))

    def test_goa_has_no_strong_matches(self):
        intent = keyword_intent("fintech events in Goa", today=date(2026, 6, 1))
        self.assertIn("Goa", intent.states)
        self.assertTrue(intent.hard_place)
        rows = recommend_directory_for_workspace(self.workspace.id, q="fintech events in Goa", limit=80)
        self.assertEqual(sum(1 for row in rows if row["strong"]), 0)

    def test_place_and_year_without_a_topic_can_be_strong(self):
        rows = recommend_directory_for_workspace(
            self.workspace.id, q="events in Europe 2027", limit=80
        )
        by_name = {row["name"]: row for row in rows}
        strong = [row for row in rows if row["strong"]]
        self.assertIn(self.berlin.name, [row["name"] for row in strong])
        self.assertFalse(by_name[self.unleash.name]["strong"])
        self.assertFalse(by_name[self.madrid.name]["strong"])
        for name in (self.vegas.name, self.abu_dhabi.name, self.jaipur.name):
            if name in by_name:
                self.assertFalse(by_name[name]["strong"])
        europe_2027 = [
            row
            for row in EventDirectoryEntry.objects.filter(
                status="published", review_status="approved"
            )
            if row.normalized_region == "europe"
            and row.start_date
            and row.start_date.year == 2027
        ]
        self.assertEqual(len(strong), len(europe_2027))

    def test_place_without_a_topic_is_not_capped_at_the_related_limit(self):
        for index in range(15):
            _entry(
                name=f"Paris Meetup {index}",
                location="Paris, France",
                industry="General",
                start_date=date(2026, 9, 1),
                end_date=date(2026, 9, 2),
            )
        rows = recommend_directory_for_workspace(self.workspace.id, q="events in Paris", limit=80)
        strong = [row for row in rows if row["strong"]]
        self.assertIn(self.unleash.name, [row["name"] for row in strong])
        self.assertGreater(len(strong), 12)
        self.assertGreater(len(rows), 12)

    def test_free_text_topic_can_be_strong(self):
        dental = _entry(
            name="Berlin Dental Congress 2027",
            location="Berlin, Germany",
            industry="Healthcare",
            start_date=date(2027, 3, 10),
            end_date=date(2027, 3, 12),
        )
        rows = recommend_directory_for_workspace(
            self.workspace.id, q="dental conferences in Berlin 2027", limit=80
        )
        strong_names = [row["name"] for row in rows if row["strong"]]
        self.assertEqual(strong_names, [dental.name])
        berlin = next(row for row in rows if row["name"] == self.berlin.name) if any(
            row["name"] == self.berlin.name for row in rows
        ) else None
        if berlin is not None:
            self.assertFalse(berlin["strong"])

    def test_topic_and_place_without_a_year_are_strong(self):
        rows = recommend_directory_for_workspace(
            self.workspace.id, q="HR tech events in Europe", limit=80
        )
        by_name = {row["name"]: row for row in rows}
        for name in (self.unleash.name, self.madrid.name, self.berlin.name):
            self.assertTrue(by_name[name]["strong"], name)
        self.assertFalse(by_name[self.vegas.name]["strong"])
        self.assertFalse(by_name[self.abu_dhabi.name]["strong"])

    def test_topic_and_city_without_a_year_are_strong(self):
        rows = recommend_directory_for_workspace(
            self.workspace.id, q="jewellery shows in Jaipur", limit=80
        )
        strong_names = [row["name"] for row in rows if row["strong"]]
        self.assertEqual(strong_names, [self.jaipur.name])

    def test_topic_only_prompt_is_strong_without_a_place_or_year(self):
        rows = recommend_directory_for_workspace(self.workspace.id, q="future of work events", limit=80)
        strong_names = [row["name"] for row in rows if row["strong"]]
        self.assertIn(self.berlin.name, strong_names)
        self.assertNotIn(self.jaipur.name, strong_names)
        self.assertFalse(any(name.startswith("Logistics Expo") for name in [row["name"] for row in rows]))

    def _search(self, payload):
        return self.client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/search/",
            payload,
            format="json",
        )

    @patch("apps.platform.services.agent_webhook.emit_thin_results", return_value=True)
    def test_ai_starts_when_strong_count_is_below_the_threshold(self, emit):
        response = self._search({"prompt": KERALA_PROMPT, "include_directory": True})
        self.assertEqual(response.status_code, 202, response.data)
        self.assertTrue(response.data.get("job_id"))
        self.assertNotEqual(response.data.get("reason"), "enough_curated_results")
        self.assertFalse(response.data.get("skipped"))
        emit.assert_called_once()
        self.assertEqual(emit.call_args.kwargs["strong_count"], 0)
        shown = [
            row.get("event_url")
            for row in response.data["directory_results"]
            if row.get("event_url")
        ]
        self.assertTrue(set(shown).issubset(set(emit.call_args.kwargs["known_urls"])))

        follow = self._search(
            {"prompt": KERALA_PROMPT, "include_directory": False, "curated_count": 0}
        )
        self.assertEqual(follow.status_code, 202, follow.data)
        self.assertTrue(follow.data.get("job_id"))
        self.assertNotEqual(follow.data.get("reason"), "enough_curated_results")

    @patch("apps.events.services.event_discovery.run_prompt_discovery_for_workspace")
    def test_sync_and_async_use_the_same_strong_count(self, run_prompt):
        run_prompt.return_value = {"created": 0, "updated": 0, "matched_ids": []}
        thin = self._search({"prompt": KERALA_PROMPT, "include_directory": True, "sync": True})
        self.assertEqual(thin.status_code, 200, thin.data)
        self.assertNotEqual(thin.data.get("reason"), "enough_curated_results")
        self.assertTrue(run_prompt.called)

        run_prompt.reset_mock()
        for index in range(8):
            _entry(
                name=f"HR Europe Extra {index}",
                location="Berlin, Germany",
                industry="HR tech",
                start_date=date(2027, 4, 1),
                end_date=date(2027, 4, 2),
            )
        full = self._search({"prompt": EUROPE_PROMPT, "include_directory": True, "sync": True})
        self.assertEqual(full.status_code, 200, full.data)
        self.assertNotEqual(full.data.get("reason"), "enough_curated_results")
        self.assertFalse(full.data.get("skipped"))
        self.assertTrue(run_prompt.called)

        run_prompt.reset_mock()
        async_full = self._search({"prompt": EUROPE_PROMPT, "include_directory": True})
        self.assertEqual(async_full.status_code, 202, async_full.data)
        self.assertTrue(async_full.data.get("job_id"))
        self.assertNotEqual(async_full.data.get("reason"), "enough_curated_results")

    def test_customer_job_and_event_screens_hide_internal_fields(self):
        dirty = {
            "event_name": "Hidden Draft",
            "event_url": "https://hidden.example/event",
            "validation": {
                "status": "verified",
                "evidence": {"text_excerpt": "secret"},
                "claimed": {"event_name": "Hidden Draft"},
                "issues": [{"code": "x"}],
                "corrections": {"city": "Paris"},
            },
            "enrichment_sources": {"description": "jsonld"},
            "directory_submission": {"entry_id": "should-not-leak"},
        }
        row = DiscoveredEvent.objects.create(
            workspace=self.workspace,
            dedupe_key=f"dirty-{uuid4().hex[:8]}",
            event_name="Hidden Draft",
            category="HR",
            country="France",
            city="Paris",
            status=DiscoveredEventStatus.SUGGESTED,
            payload=dirty,
        )
        job = DiscoveryJob.objects.create(
            workspace=self.workspace,
            user=self.user,
            prompt=EUROPE_PROMPT,
            status=DiscoveryJobStatus.DONE,
            result_ids=[str(row.id)],
            result_count=1,
        )
        detail = self.client.get(
            f"/api/v1/{self.workspace.id}/events/discovery-jobs/{job.id}/"
        )
        self.assertEqual(detail.status_code, 200, detail.data)
        card = detail.data["results"][0]
        self.assertEqual(card["validation_status"], "verified")
        self._assert_public(card)

        event = self.client.get(f"/api/v1/{self.workspace.id}/events/discovered/{row.id}/")
        self.assertEqual(event.status_code, 200, event.data)
        self.assertEqual(event.data["validation_status"], "verified")
        self._assert_public(event.data)

        confirmed = self.client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/{row.id}/review/",
            {"action": "confirm"},
            format="json",
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertEqual(confirmed.data["validation_status"], "verified")
        self._assert_public(confirmed.data)

        prefill = self.client.get(f"/api/v1/{self.workspace.id}/events/discovered/{row.id}/prefill/")
        self.assertEqual(prefill.status_code, 200, prefill.data)
        self._assert_public(prefill.data["discovered"])

    def test_eval_command_marks_the_kerala_prompt_thin(self):
        out = StringIO()
        call_command("eval_discover_recall", limit=50, stdout=out)
        text = out.getvalue()
        matched = [
            line
            for line in text.splitlines()
            if line.startswith("jewellery trade shows in Kerala 2026-2027")
        ]
        self.assertTrue(matched, text)
        self.assertTrue(matched[0].rstrip().endswith("yes"), matched[0])

    def _assert_public(self, payload):
        blob = str(payload)
        self.assertNotIn("should-not-leak", blob)
        self.assertNotIn("text_excerpt", blob)
        self.assertNotIn("directory_submission", payload)
        self.assertNotIn("enrichment_sources", payload.get("payload") or {})
        validation = (payload.get("payload") or {}).get("validation") or {}
        for key in ("evidence", "claimed", "issues", "corrections"):
            self.assertNotIn(key, validation)
            self.assertNotIn(key, payload)
