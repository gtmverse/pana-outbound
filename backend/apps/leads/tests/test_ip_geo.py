"""Tests for IP geo capture on leads."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import RequestFactory, TestCase

from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.leads.services.ip_geo import apply_capture_ip_to_lead
from apps.workspaces.models import Workspace

User = get_user_model()


class ApplyCaptureIpToLeadTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="ip-geo-test@example.com",
            password="testpass123",
        )
        self.workspace = Workspace.objects.create(name="IP Geo Workspace")
        self.factory = RequestFactory()

    def _make_lead(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "person": Person.objects.create(full_name="Test Lead"),
            "first_name": "Test",
            "last_name": "Lead",
            "captured_by": self.user,
        }
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    @patch("apps.leads.services.ip_geo.get_client_ip", return_value="8.8.8.8")
    @patch(
        "apps.leads.services.ip_geo.resolve_ip_geo",
        return_value={"city": "Mountain View", "state": "CA", "country": "US"},
    )
    @patch("apps.leads.services.ip_geo.anonymize_ip", return_value="8.8.8.0")
    def test_sets_location_source_to_ip_when_unset(self, *_mocks):
        lead = self._make_lead()
        request = self.factory.post("/capture/")

        apply_capture_ip_to_lead(lead, request)

        lead.refresh_from_db()
        self.assertEqual(lead.location_source, "ip")
        self.assertEqual(lead.ip_city, "Mountain View")

    @patch("apps.leads.services.ip_geo.get_client_ip", return_value="8.8.8.8")
    @patch(
        "apps.leads.services.ip_geo.resolve_ip_geo",
        return_value={"city": "Mountain View", "state": "CA", "country": "US"},
    )
    @patch("apps.leads.services.ip_geo.anonymize_ip", return_value="8.8.8.0")
    def test_preserves_contact_location_source(self, *_mocks):
        lead = self._make_lead(
            city="Boston",
            state="MA",
            country="US",
            location_source="contact",
        )
        request = self.factory.post("/capture/")

        apply_capture_ip_to_lead(lead, request)

        lead.refresh_from_db()
        self.assertEqual(lead.location_source, "contact")
        self.assertEqual(lead.city, "Boston")
        self.assertEqual(lead.ip_city, "Mountain View")

    @patch("apps.leads.services.ip_geo.get_client_ip", return_value=None)
    def test_no_op_when_ip_missing(self, _mock_ip):
        lead = self._make_lead(location_source="contact")
        request = self.factory.post("/capture/")

        apply_capture_ip_to_lead(lead, request)

        lead.refresh_from_db()
        self.assertEqual(lead.location_source, "contact")
        self.assertEqual(lead.capture_ip, None)
