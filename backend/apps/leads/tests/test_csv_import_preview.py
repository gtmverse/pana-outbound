"""CSV import preview: tolerate unnamed / trailing empty columns."""
import io

from django.test import SimpleTestCase

from apps.leads.services.csv_field_mapper import get_rule_based_mapping
from apps.leads.services.csv_import import build_preview_payload, parse_csv_upload


class CsvImportPreviewNoneHeaderTests(SimpleTestCase):
    def test_trailing_empty_column_does_not_crash_preview(self):
        csv_bytes = (
            b"First Name,Last Name,Email,Phone Number,\n"
            b"Ada,Lovelace,ada@example.com,+1 555 0100,\n"
        )
        rows, headers = parse_csv_upload(io.BytesIO(csv_bytes))
        self.assertNotIn(None, headers)
        self.assertEqual(
            headers,
            ["First Name", "Last Name", "Email", "Phone Number"],
        )
        mapping = get_rule_based_mapping(headers)
        self.assertEqual(mapping.get("Email"), "email")
        self.assertEqual(mapping.get("Phone Number"), "phone")
        payload = build_preview_payload(rows, headers)
        self.assertEqual(payload["row_count"], 1)
        self.assertIn("Email", payload["suggested_mapping"])
