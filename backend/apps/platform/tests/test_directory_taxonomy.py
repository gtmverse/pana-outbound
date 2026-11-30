"""Taxonomy label normalisation on save, and the dry-run backfill command."""

from datetime import date
from io import StringIO
from types import SimpleNamespace
from uuid import uuid4

from django.core.management import call_command
from django.test import TestCase

from apps.events.services.discovered_to_directory import map_discovered_to_directory_fields
from apps.platform.api.serializers import EventDirectoryEntryWriteSerializer
from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.platform.services.directory_taxonomy import normalize_taxonomy_value


class DirectoryTaxonomyTests(TestCase):
    def test_known_labels_become_slugs_and_slugs_stay(self):
        self.assertEqual(
            normalize_taxonomy_value("In-person", field="format"),
            "in-person",
        )
        self.assertEqual(
            normalize_taxonomy_value("in-person", field="format"),
            "in-person",
        )
        self.assertEqual(
            normalize_taxonomy_value("Not publicly disclosed", field="price_bracket"),
            "not-publicly-disclosed",
        )
        self.assertEqual(
            normalize_taxonomy_value("NPD", field="price_bracket"),
            "not-publicly-disclosed",
        )
        self.assertEqual(
            normalize_taxonomy_value("Conference", field="format"),
            "Conference",
        )

    def test_write_serializer_normalizes_on_create_and_patch(self):
        created = EventDirectoryEntryWriteSerializer(
            data={
                "name": "Admin Created",
                "slug": "admin-created",
                "status": "draft",
                "format": "In-person",
                "industry": "SaaS",
                "audience_segment": "SMB (1–50)",
                "price_bracket": "NPD",
            }
        )
        self.assertTrue(created.is_valid(), created.errors)
        entry = created.save()
        self.assertEqual(entry.format, "in-person")
        self.assertEqual(entry.industry, "saas")
        self.assertEqual(entry.audience_segment, "smb-1-50")
        self.assertEqual(entry.price_bracket, "not-publicly-disclosed")

        patched = EventDirectoryEntryWriteSerializer(
            entry,
            data={
                "slug": entry.slug,
                "format": "Hybrid",
                "price_bracket": "Under $500",
            },
            partial=True,
        )
        self.assertTrue(patched.is_valid(), patched.errors)
        patched.save()
        entry.refresh_from_db()
        self.assertEqual(entry.format, "hybrid")
        self.assertEqual(entry.price_bracket, "under-500")

    def test_ai_draft_mapping_normalizes_known_labels(self):
        row = SimpleNamespace(
            id=uuid4(),
            event_name="AI Summit",
            payload={},
            start_date=date(2026, 11, 4),
            end_date=date(2026, 11, 5),
            workspace=SimpleNamespace(name="Acme"),
            workspace_id=uuid4(),
            category="Marketing and Growth",
            event_type="In-person",
            city="Boston",
            country="USA",
            icp_fit_score=80,
            region="north_america",
        )
        fields = map_discovered_to_directory_fields(row)
        self.assertEqual(fields["format"], "in-person")
        self.assertEqual(fields["industry"], "marketing-and-growth")

    def test_backfill_command_prints_changes_without_writing(self):
        entry = EventDirectoryEntry.objects.create(
            slug="label-row",
            name="Label Row",
            status=EventDirectoryStatus.PUBLISHED,
            format="In-person",
            price_bracket="Not publicly disclosed",
            industry="SaaS",
        )
        out = StringIO()
        call_command("backfill_directory_taxonomy", stdout=out)
        text = out.getvalue()
        self.assertIn(str(entry.id), text)
        self.assertIn("in-person", text)
        self.assertIn("not-publicly-disclosed", text)
        self.assertIn("saas", text)
        self.assertIn("No rows were updated", text)
        entry.refresh_from_db()
        self.assertEqual(entry.format, "In-person")
        self.assertEqual(entry.price_bracket, "Not publicly disclosed")
        self.assertEqual(entry.industry, "SaaS")
