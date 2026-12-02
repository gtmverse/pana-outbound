from django.test import SimpleTestCase, TestCase
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.leads.models.lead import Lead
from apps.leads.validators import normalize_lead_website
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class NormalizeLeadWebsiteTests(SimpleTestCase):
    def test_empty(self):
        self.assertEqual(normalize_lead_website(""), "")
        self.assertEqual(normalize_lead_website(None), "")
        self.assertEqual(normalize_lead_website("   "), "")

    def test_adds_https(self):
        self.assertEqual(normalize_lead_website("acme.com"), "https://acme.com")
        self.assertEqual(
            normalize_lead_website("www.acme.com"), "https://www.acme.com"
        )

    def test_keeps_valid_https(self):
        self.assertEqual(
            normalize_lead_website("https://acme.com/path"),
            "https://acme.com/path",
        )

    def test_clears_invalid(self):
        self.assertEqual(normalize_lead_website("not a website"), "")
        self.assertEqual(
            normalize_lead_website("https://acme.com/path with space"), ""
        )
        self.assertEqual(normalize_lead_website("jane@acme.com"), "")

    def test_strips_ocr_junk(self):
        self.assertEqual(
            normalize_lead_website("• www.acme.com)"),
            "https://www.acme.com",
        )


class LeadCreateWebsiteApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="website-api@test.com", password="pass"
        )
        self.workspace = Workspace.objects.create(name="Website WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _create(self, **extra):
        payload = {
            "email": "lead@acme.com",
            "first_name": "Jane",
            "last_name": "Doe",
            "company": "Acme",
            "source": "manual",
            **extra,
        }
        return self.client.post(
            f"/api/v1/{self.workspace.id}/leads/",
            payload,
            format="json",
        )

    def test_scheme_less_website_is_normalized(self):
        response = self._create(website="acme.com")
        self.assertEqual(response.status_code, 201, response.data)
        lead = Lead.objects.get(id=response.data["id"])
        self.assertEqual(lead.website, "https://acme.com")

    def test_invalid_website_is_cleared_not_rejected(self):
        response = self._create(website="https://acme.com/bad path")
        self.assertEqual(response.status_code, 201, response.data)
        lead = Lead.objects.get(id=response.data["id"])
        self.assertEqual(lead.website, "")
