"""Bulk-sync defaults, row errors, ISO dates, and date preservation."""

from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.platform.services.sheet_sync import run_bulk_sync

User = get_user_model()


@override_settings(OPENAI_API_KEY="")
class BulkSyncPhase0Tests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="sheet-admin@example.com",
            password="password123",
            name="Sheet Admin",
        )

    def test_omitted_status_defaults_to_draft(self):
        stats = run_bulk_sync(
            user=self.user,
            creates=[{"name": "No Status Event", "event_url": "https://nostatus.example"}],
        )
        self.assertEqual(stats["created"], 1)
        self.assertEqual(stats["errors"], 0)
        entry = EventDirectoryEntry.objects.get(id=stats["created_ids"][0])
        self.assertEqual(entry.status, EventDirectoryStatus.DRAFT)

    def test_returns_ids_and_row_errors(self):
        EventDirectoryEntry.objects.create(
            slug="existing-expo",
            name="Existing Expo",
            event_url="https://expo.example/2026",
            status=EventDirectoryStatus.PUBLISHED,
            start_date=date(2026, 3, 1),
        )
        stats = run_bulk_sync(
            user=self.user,
            creates=[
                {"name": "Brand New", "event_url": "https://brand-new.example"},
                {"name": "existing expo", "event_url": "https://other.example"},
                {
                    "name": "URL Clash",
                    "event_url": "https://expo.example/2026",
                    "start_date": "2026-06-01",
                },
                {
                    "name": "Same URL Other Year",
                    "event_url": "https://expo.example/2026",
                    "start_date": "2027-06-01",
                },
            ],
        )
        self.assertEqual(stats["created"], 2)
        self.assertEqual(stats["errors"], 2)
        self.assertEqual(len(stats["created_ids"]), 2)
        self.assertEqual(stats["updated_ids"], [])
        by_index = {err["index"]: err for err in stats["row_errors"]}
        self.assertEqual(by_index[1]["field"], "name")
        self.assertIn("name", by_index[1]["message"].lower())
        self.assertEqual(by_index[2]["field"], "event_url")
        self.assertIn("url", by_index[2]["message"].lower())
        self.assertTrue(any(w["index"] == 3 for w in stats["row_warnings"]))

    def test_accepts_iso_dates_and_explicit_range(self):
        stats = run_bulk_sync(
            user=self.user,
            creates=[
                {
                    "name": "ISO Raw",
                    "event_dates_raw": "2026-11-04",
                    "event_url": "https://iso-raw.example",
                },
                {
                    "name": "ISO Fields",
                    "start_date": "2026-11-04",
                    "end_date": "2026-11-06",
                    "event_url": "https://iso-fields.example",
                },
            ],
        )
        self.assertEqual(stats["created"], 2)
        raw = EventDirectoryEntry.objects.get(name="ISO Raw")
        fields = EventDirectoryEntry.objects.get(name="ISO Fields")
        self.assertEqual(raw.start_date, date(2026, 11, 4))
        self.assertEqual(raw.end_date, date(2026, 11, 4))
        self.assertEqual(fields.start_date, date(2026, 11, 4))
        self.assertEqual(fields.end_date, date(2026, 11, 6))

    def test_publishing_ai_draft_does_not_wipe_dates(self):
        entry = EventDirectoryEntry.objects.create(
            slug="ai-draft-summit",
            name="AI Draft Summit",
            status=EventDirectoryStatus.DRAFT,
            start_date=date(2026, 9, 9),
            end_date=date(2026, 9, 11),
            event_dates_raw="2026-09-09 – 2026-09-11",
            event_url="https://ai-draft.example",
        )
        stats = run_bulk_sync(
            user=self.user,
            updates=[
                {
                    "id": str(entry.id),
                    "name": entry.name,
                    "status": "published",
                    "event_dates_raw": entry.event_dates_raw,
                    "event_url": entry.event_url,
                }
            ],
        )
        entry.refresh_from_db()
        self.assertEqual(stats["updated"], 1)
        self.assertEqual(stats["updated_ids"], [str(entry.id)])
        self.assertEqual(entry.status, EventDirectoryStatus.PUBLISHED)
        self.assertEqual(entry.start_date, date(2026, 9, 9))
        self.assertEqual(entry.end_date, date(2026, 9, 11))

    def test_unparseable_date_text_keeps_existing_dates(self):
        entry = EventDirectoryEntry.objects.create(
            slug="tbd-dates",
            name="TBD Dates",
            status=EventDirectoryStatus.DRAFT,
            start_date=date(2026, 11, 4),
            end_date=date(2026, 11, 6),
            event_dates_raw="TBD",
            event_url="https://tbd-dates.example",
        )
        run_bulk_sync(
            user=self.user,
            updates=[
                {
                    "id": str(entry.id),
                    "name": entry.name,
                    "status": "published",
                    "event_dates_raw": "TBD",
                    "event_url": entry.event_url,
                }
            ],
        )
        entry.refresh_from_db()
        self.assertEqual(entry.start_date, date(2026, 11, 4))
        self.assertEqual(entry.end_date, date(2026, 11, 6))

    def test_bulk_sync_normalizes_taxonomy_labels(self):
        stats = run_bulk_sync(
            user=self.user,
            creates=[
                {
                    "name": "Labeled Event",
                    "format": "In-person",
                    "industry": "Marketing and Growth",
                    "audience_segment": "Enterprise (500+)",
                    "price_bracket": "Not publicly disclosed",
                    "event_url": "https://labeled.example",
                }
            ],
        )
        entry = EventDirectoryEntry.objects.get(id=stats["created_ids"][0])
        self.assertEqual(entry.format, "in-person")
        self.assertEqual(entry.industry, "marketing-and-growth")
        self.assertEqual(entry.audience_segment, "enterprise-500")
        self.assertEqual(entry.price_bracket, "not-publicly-disclosed")
