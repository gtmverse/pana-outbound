"""Tests for LeadSourceListView API returning label and value."""

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient


class LeadSourceListApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_global_lead_sources_list(self):
        url = "/api/v1/leads/sources/"
        res = self.client.get(url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIsInstance(res.data, list)
        self.assertGreater(len(res.data), 0)

        # Ensure every item has exactly label and value
        for item in res.data:
            self.assertEqual(set(item.keys()), {"label", "value"})

        labels = [item["label"] for item in res.data]
        values = [item["value"] for item in res.data]

        self.assertIn("Demo Booking", labels)
        self.assertIn("demo_booking", values)
        self.assertIn("Google Meet", labels)
        self.assertIn("google_meet", values)
        self.assertIn("Manual Entry", labels)
        self.assertIn("manual", values)
        self.assertIn("Apollo", labels)
        self.assertIn("apollo", values)

    def test_global_alias_lead_sources(self):
        url = "/api/v1/lead-sources/"
        res = self.client.get(url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIsInstance(res.data, list)
        for item in res.data:
            self.assertEqual(set(item.keys()), {"label", "value"})
