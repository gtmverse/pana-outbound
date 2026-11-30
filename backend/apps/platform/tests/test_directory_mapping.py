from datetime import date
from types import SimpleNamespace

from django.test import SimpleTestCase

from apps.platform.services.directory_mapping import (
    map_directory_entry_to_event_data,
    parse_attendance_count,
    parse_money_amount,
)


class DirectoryMappingTests(SimpleTestCase):
    def test_parse_attendance_count(self):
        self.assertEqual(parse_attendance_count("13k"), 13000)
        self.assertEqual(parse_attendance_count("2,440+"), 2440)

    def test_parse_money_amount(self):
        self.assertEqual(parse_money_amount("Est $15K - $250K"), 15000.0)
        self.assertEqual(parse_money_amount("$1,399"), 1399.0)

    def test_map_directory_entry_to_event_data(self):
        entry = SimpleNamespace(
            id="00000000-0000-0000-0000-000000000001",
            name="SaaStr Annual",
            slug="saastr-annual",
            short_description="B2B SaaS conference",
            start_date=date(2026, 9, 16),
            end_date=date(2026, 9, 18),
            event_dates_raw="Sep 16-18, 2026",
            location="san francisco",
            format="in-person",
            industry="saas",
            audience_segment="founders",
            price_bracket="high",
            event_url="https://example.com",
            ticket_url="https://tickets.example.com",
            organiser_name="SaaStr",
            logo_url="https://cdn.example.com/logo.png",
            payload={
                "Projected Attendees": "13k",
                "Ticket Price / Entry": "$1,399",
            },
        )
        data = map_directory_entry_to_event_data(entry, "user@example.com")
        self.assertEqual(data["name"], "SaaStr Annual")
        self.assertEqual(data["start_date"], "2026-09-16")
        self.assertEqual(data["city"], "San Francisco")
        self.assertEqual(data["allocated_budget"], 1399.0)
        self.assertEqual(data["expected_leads"], 13000)
        self.assertEqual(data["custom_fields_data"]["directory_entry_id"], str(entry.id))
