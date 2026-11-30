"""Accept portal sheet CSV exports (snake_case) as well as Webflow CSVs."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryStatus,
)
from apps.platform.services.csv_import import (
    build_preview_payload,
    row_to_entry_fields,
    run_directory_import,
)


User = get_user_model()


class SheetExportImportTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="importer@example.com",
            password="testpass123",
        )

    def test_preview_indexes_sheet_export_headers(self):
        headers = [
            "id",
            "name",
            "status",
            "event_dates_raw",
            "location",
            "slug",
            "source_item_id",
        ]
        rows = [
            {
                "id": "11111111-1111-1111-1111-111111111111",
                "name": "Sheet Summit",
                "status": "published",
                "event_dates_raw": "Jun 1, 2026",
                "location": "Berlin",
                "slug": "sheet-summit",
                "source_item_id": "wf-1",
            }
        ]
        preview = build_preview_payload(rows, headers)
        self.assertEqual(preview["format"], "sheet_export")
        self.assertGreaterEqual(len(preview["indexed_columns"]), 5)
        self.assertEqual(len(preview["sample_rows"]), 1)
        self.assertEqual(preview["sample_rows"][0]["name"], "Sheet Summit")

    def test_row_to_entry_fields_reads_sheet_export(self):
        fields = row_to_entry_fields(
            {
                "name": "Sheet Summit",
                "status": "draft",
                "event_dates_raw": "Jun 1, 2026 - Jun 2, 2026",
                "location": "Berlin",
                "industry": "saas",
                "slug": "sheet-summit",
            }
        )
        self.assertIsNotNone(fields)
        self.assertEqual(fields["name"], "Sheet Summit")
        self.assertEqual(fields["status"], EventDirectoryStatus.DRAFT)
        self.assertEqual(fields["location"], "Berlin")
        self.assertEqual(fields["slug"], "sheet-summit")

    def test_import_restores_original_uuid(self):
        entry_id = "22222222-2222-2222-2222-222222222222"
        stats = run_directory_import(
            [
                {
                    "id": entry_id,
                    "name": "Restored Event",
                    "status": "published",
                    "event_dates_raw": "Jul 2026",
                    "location": "NYC",
                    "slug": "restored-event",
                    "source_item_id": "",
                }
            ],
            user=self.user,
            filename="sheet.csv",
            upsert_by="slug",
        )
        self.assertEqual(stats["created"], 1)
        entry = EventDirectoryEntry.objects.get(slug="restored-event")
        self.assertEqual(str(entry.id), entry_id)
        self.assertEqual(entry.status, EventDirectoryStatus.PUBLISHED)
