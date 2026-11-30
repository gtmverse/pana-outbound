"""Tests for event directory spreadsheet sync."""

from django.test import TestCase

from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.platform.services.sheet_sync import (
    WEBFLOW_EXPORT_COLUMNS,
    build_sheet_payload,
    entry_to_sheet_row,
    entry_to_webflow_row,
    sheet_column_defs,
    sheet_row_to_entry_fields,
)


class SheetSyncTests(TestCase):
    def test_webflow_export_columns_match_pana_csv_count(self):
        self.assertEqual(len(WEBFLOW_EXPORT_COLUMNS), 53)

    def test_advanced_columns_cover_meta_slug_and_item_id(self):
        keys = {c["key"] for c in sheet_column_defs(include_advanced=True)}
        self.assertIn("meta_title", keys)
        self.assertIn("meta_description", keys)
        self.assertIn("slug", keys)
        self.assertIn("source_item_id", keys)
        self.assertIn("event_description", keys)
        self.assertIn("collection_id", keys)

    def test_entry_round_trip_through_sheet_row(self):
        entry = EventDirectoryEntry.objects.create(
            slug="test-event",
            name="Test Event",
            status=EventDirectoryStatus.PUBLISHED,
            location="Boston",
            industry="saas",
            event_dates_raw="Jan 2026",
            payload={
                "Projected Attendees": "1k",
                "Who should attend": "Founders",
            },
            source_item_id="abc123",
            meta_title="Hidden meta",
        )
        sheet = entry_to_sheet_row(entry)
        self.assertEqual(sheet["name"], "Test Event")
        self.assertEqual(sheet["status"], "published")
        self.assertEqual(sheet["projected_attendees"], "1k")
        self.assertNotIn("slug", sheet)

        fields = sheet_row_to_entry_fields(sheet, existing=entry)
        self.assertEqual(fields["name"], "Test Event")
        self.assertEqual(fields["slug"], "test-event")
        self.assertEqual(fields["source_item_id"], "abc123")
        self.assertEqual(fields["meta_title"], "Hidden meta")

    def test_advanced_sheet_row_exposes_meta_and_allows_edit(self):
        entry = EventDirectoryEntry.objects.create(
            slug="meta-event",
            name="Meta Event",
            meta_title="Old title",
            meta_description="Old desc",
            source_item_id="item-9",
        )
        sheet = entry_to_sheet_row(entry, include_advanced=True)
        self.assertEqual(sheet["meta_title"], "Old title")
        self.assertEqual(sheet["slug"], "meta-event")
        sheet["meta_title"] = "New title"
        sheet["meta_description"] = "New desc"
        fields = sheet_row_to_entry_fields(sheet, existing=entry)
        self.assertEqual(fields["meta_title"], "New title")
        self.assertEqual(fields["meta_description"], "New desc")

    def test_extra_payload_columns_appear_when_advanced(self):
        EventDirectoryEntry.objects.create(
            slug="extra-event",
            name="Extra Event",
            payload={"Custom New Field": "hello"},
        )
        payload = build_sheet_payload(include_advanced=True)
        labels = [c["label"] for c in payload["columns"]]
        self.assertIn("Custom New Field", labels)
        row = payload["rows"][0]
        extra_key = next(
            c["key"] for c in payload["columns"] if c["label"] == "Custom New Field"
        )
        self.assertEqual(row[extra_key], "hello")

    def test_webflow_export_includes_hidden_fields(self):
        entry = EventDirectoryEntry.objects.create(
            slug="wf-event",
            name="WF Event",
            source_item_id="item-1",
            meta_title="Meta",
            payload={"Collection ID": "col-1", "Brand New Col": "x"},
        )
        row = entry_to_webflow_row(entry)
        self.assertEqual(row["Events"], "WF Event")
        self.assertEqual(row["Item ID"], "item-1")
        self.assertEqual(row["Meta Title"], "Meta")
        self.assertEqual(row["Collection ID"], "col-1")
        self.assertEqual(row["Brand New Col"], "x")
