"""Tests for lead enrichment API and helpers."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.services.enrichment import (
    build_apollo_match_params,
    map_apollo_person_to_enriched_data,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

APOLLO_PERSON = {
    "first_name": "Jane",
    "last_name": "Doe",
    "name": "Jane Doe",
    "title": "VP Sales",
    "email": "jane@acme.com",
    "phone_number": "+15551234567",
    "linkedin_url": "https://linkedin.com/in/janedoe",
    "photo_url": "https://cdn.example.com/jane.jpg",
    "twitter_url": "https://twitter.com/janedoe",
    "facebook_url": "",
    "country": "US",
    "city": "San Francisco",
    "organization": {
        "name": "Acme Inc",
        "website_url": "https://acme.com",
        "industry": "Software",
        "estimated_num_employees": 250,
    },
}


class BuildApolloMatchParamsTests(TestCase):
    def test_email_only(self):
        params = build_apollo_match_params(email="jane@acme.com")
        self.assertEqual(params, {"email": "jane@acme.com"})

    def test_name_and_company_without_email(self):
        params = build_apollo_match_params(
            first_name="Jane",
            last_name="Doe",
            company="Acme Inc",
        )
        self.assertEqual(
            params,
            {
                "first_name": "Jane",
                "last_name": "Doe",
                "organization_name": "Acme Inc",
            },
        )

    def test_display_name_splits_when_first_last_missing(self):
        params = build_apollo_match_params(
            display_name="Jane Doe",
            company="Acme Inc",
        )
        self.assertEqual(
            params,
            {
                "first_name": "Jane",
                "last_name": "Doe",
                "organization_name": "Acme Inc",
            },
        )

    def test_combines_all_hints_when_email_present(self):
        params = build_apollo_match_params(
            email="jane@acme.com",
            first_name="Jane",
            last_name="Doe",
            company="Acme Inc",
            linkedin_url="https://linkedin.com/in/janedoe",
        )
        self.assertEqual(
            params,
            {
                "email": "jane@acme.com",
                "linkedin_url": "https://www.linkedin.com/in/janedoe",
                "first_name": "Jane",
                "last_name": "Doe",
                "organization_name": "Acme Inc",
            },
        )

    def test_omits_non_profile_linkedin_so_other_hints_still_match(self):
        params = build_apollo_match_params(
            email="jane@acme.com",
            first_name="Jane",
            last_name="Doe",
            company="Acme Inc",
            linkedin_url="https://www.linkedin.com/company/acme",
        )
        self.assertEqual(
            params,
            {
                "email": "jane@acme.com",
                "first_name": "Jane",
                "last_name": "Doe",
                "organization_name": "Acme Inc",
            },
        )

    def test_includes_job_title_and_company_domain(self):
        params = build_apollo_match_params(
            first_name="Jane",
            last_name="Doe",
            company="Acme Inc",
            job_title="VP Sales",
            website="https://acme.com",
        )
        self.assertEqual(
            params,
            {
                "first_name": "Jane",
                "last_name": "Doe",
                "organization_name": "Acme Inc",
                "title": "VP Sales",
                "domain": "acme.com",
            },
        )

    def test_empty_input_returns_empty_dict(self):
        self.assertEqual(build_apollo_match_params(), {})

    def test_reveal_flags_only_when_true(self):
        params = build_apollo_match_params(
            email="jane@acme.com",
            reveal_personal_emails=True,
            reveal_phone_number=True,
            webhook_url="https://api.example.com/hook",
        )
        self.assertEqual(
            params,
            {
                "email": "jane@acme.com",
                "reveal_personal_emails": True,
                "reveal_phone_number": True,
                "webhook_url": "https://api.example.com/hook",
            },
        )
        omitted = build_apollo_match_params(
            email="jane@acme.com",
            reveal_personal_emails=False,
            reveal_phone_number=False,
        )
        self.assertEqual(omitted, {"email": "jane@acme.com"})


class ApolloRevealParamsForWorkspaceTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Reveal WS")

    def test_defaults_email_on_phone_off(self):
        from apps.leads.services.enrichment import apollo_reveal_params_for_workspace

        params = apollo_reveal_params_for_workspace(
            self.workspace, lead_id="00000000-0000-0000-0000-000000000001"
        )
        self.assertEqual(params, {"reveal_personal_emails": True})

    @override_settings(API_BASE_URL="https://api.example.com")
    def test_phone_includes_webhook_when_enabled(self):
        from apps.leads.services.enrichment import apollo_reveal_params_for_workspace

        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save(update_fields=["apollo_reveal_phone_number"])
        lead_id = "00000000-0000-0000-0000-000000000001"
        params = apollo_reveal_params_for_workspace(self.workspace, lead_id=lead_id)
        self.assertTrue(params["reveal_personal_emails"])
        self.assertTrue(params["reveal_phone_number"])
        self.assertEqual(
            params["webhook_url"],
            f"https://api.example.com/api/v1/integrations/apollo/phone-webhook/{lead_id}/",
        )

    @override_settings(API_BASE_URL="http://localhost:8000")
    def test_localhost_webhook_is_not_sent_to_apollo(self):
        from apps.leads.services.enrichment import apollo_reveal_params_for_workspace

        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save(update_fields=["apollo_reveal_phone_number"])
        params = apollo_reveal_params_for_workspace(
            self.workspace,
            lead_id="00000000-0000-0000-0000-000000000001",
        )
        self.assertNotIn("reveal_phone_number", params)
        self.assertTrue(params["phone_webhook_unreachable"])

    def test_preview_skips_phone_even_when_enabled(self):
        from apps.leads.services.enrichment import apollo_reveal_params_for_workspace

        self.workspace.apollo_reveal_phone_number = True
        self.workspace.apollo_reveal_personal_emails = False
        self.workspace.save(
            update_fields=[
                "apollo_reveal_phone_number",
                "apollo_reveal_personal_emails",
            ]
        )
        params = apollo_reveal_params_for_workspace(
            self.workspace, include_phone=False
        )
        self.assertEqual(params, {})

    @override_settings(API_BASE_URL="https://api.example.com")
    def test_email_focus_skips_phone(self):
        from apps.leads.services.enrichment import apollo_reveal_params_for_workspace

        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save(update_fields=["apollo_reveal_phone_number"])
        params = apollo_reveal_params_for_workspace(
            self.workspace,
            lead_id="00000000-0000-0000-0000-000000000001",
            focus="email",
        )
        self.assertEqual(params, {"reveal_personal_emails": True})

    @override_settings(API_BASE_URL="https://api.example.com")
    def test_phone_focus_skips_email(self):
        from apps.leads.services.enrichment import apollo_reveal_params_for_workspace

        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save(update_fields=["apollo_reveal_phone_number"])
        params = apollo_reveal_params_for_workspace(
            self.workspace,
            lead_id="00000000-0000-0000-0000-000000000001",
            focus="phone",
        )
        self.assertNotIn("reveal_personal_emails", params)
        self.assertTrue(params["reveal_phone_number"])

    @override_settings(API_BASE_URL="https://api.example.com")
    def test_linkedin_focus_skips_email_and_phone(self):
        from apps.leads.services.enrichment import apollo_reveal_params_for_workspace

        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save(update_fields=["apollo_reveal_phone_number"])
        params = apollo_reveal_params_for_workspace(
            self.workspace,
            lead_id="00000000-0000-0000-0000-000000000001",
            focus="linkedin",
        )
        self.assertEqual(params, {})


class ApplyApolloPhoneWebhookTests(TestCase):
    def setUp(self):
        from apps.leads.models import Lead
        from apps.leads.models.person import Person

        self.user = User.objects.create_user(
            email="phone-hook@example.com", password="testpass123"
        )
        self.workspace = Workspace.objects.create(name="Phone Hook WS")
        self.person = Person.objects.create(primary_email="hook@example.com")
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            email="hook@example.com",
            source="manual",
            captured_by=self.user,
        )

    def test_applies_mobile_phone_when_empty(self):
        from apps.leads.services.enrichment import apply_apollo_phone_webhook

        result = apply_apollo_phone_webhook(
            self.lead.id,
            {
                "people": [
                    {
                        "phone_numbers": [
                            {
                                "type_cd": "work_direct",
                                "sanitized_number": "+15551111111",
                            },
                            {
                                "type_cd": "mobile",
                                "sanitized_number": "+15552222222",
                            },
                        ]
                    }
                ]
            },
        )
        self.assertEqual(result["status"], "completed")
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.phone, "+15552222222")

    def test_skips_when_phone_already_set(self):
        from apps.leads.services.enrichment import apply_apollo_phone_webhook

        self.lead.phone = "+15550000000"
        self.lead.save(update_fields=["phone"])
        result = apply_apollo_phone_webhook(
            self.lead.id,
            {
                "people": [
                    {
                        "phone_numbers": [
                            {"type_cd": "mobile", "sanitized_number": "+15552222222"}
                        ]
                    }
                ]
            },
        )
        self.assertEqual(result["status"], "skipped")
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.phone, "+15550000000")


class MapApolloPersonToEnrichedDataTests(TestCase):
    def test_maps_apollo_response(self):
        data = map_apollo_person_to_enriched_data(APOLLO_PERSON)
        self.assertEqual(data["first_name"], "Jane")
        self.assertEqual(data["display_name"], "Jane Doe")
        self.assertEqual(data["company"], "Acme Inc")
        self.assertEqual(data["employee_count"], 250)
        self.assertEqual(data["photo_url"], "https://cdn.example.com/jane.jpg")
        self.assertEqual(data["email"], "jane@acme.com")

    def test_falls_back_to_personal_emails(self):
        data = map_apollo_person_to_enriched_data(
            {
                **APOLLO_PERSON,
                "email": "",
                "personal_emails": ["jane.personal@gmail.com"],
            }
        )
        self.assertEqual(data["email"], "jane.personal@gmail.com")


class LeadEnrichmentApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email="enrich-admin@example.com",
            password="testpass123",
        )
        self.workspace = Workspace.objects.create(name="Enrich Workspace")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        self.url = f"/api/v1/{self.workspace.id}/leads/enrich/"

    def test_requires_at_least_one_match_key(self):
        response = self.client.post(self.url, {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("At least one", response.data["error"])

    @patch("apps.leads.views.ApolloService.match_person_params")
    def test_enriches_with_email_only(self, mock_match):
        mock_match.return_value = (APOLLO_PERSON, 200)
        response = self.client.post(
            self.url,
            {"email": "jane@acme.com"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_match.assert_called_once_with(
            email="jane@acme.com",
            reveal_personal_emails=True,
        )
        self.assertEqual(response.data["company"], "Acme Inc")

    @patch("apps.leads.views.ApolloService.match_person_params")
    def test_enriches_with_name_and_company(self, mock_match):
        mock_match.return_value = (APOLLO_PERSON, 200)
        response = self.client.post(
            self.url,
            {
                "first_name": "Jane",
                "last_name": "Doe",
                "company": "Acme Inc",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_match.assert_called_once_with(
            first_name="Jane",
            last_name="Doe",
            organization_name="Acme Inc",
            reveal_personal_emails=True,
        )
        # Preview enrich returns email so create/edit form can fill it.
        self.assertEqual(response.data["email"], "jane@acme.com")

    @patch("apps.leads.views.ApolloService.match_person_params")
    def test_enriches_with_company_and_job_title(self, mock_match):
        mock_match.return_value = (APOLLO_PERSON, 200)
        response = self.client.post(
            self.url,
            {
                "first_name": "Jane",
                "last_name": "Doe",
                "company": "Acme Inc",
                "job_title": "VP Sales",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_match.assert_called_once_with(
            first_name="Jane",
            last_name="Doe",
            organization_name="Acme Inc",
            title="VP Sales",
            reveal_personal_emails=True,
        )
        self.assertEqual(response.data["email"], "jane@acme.com")
        self.assertEqual(response.data["phone"], "+15551234567")

    @patch("apps.leads.views.ApolloService.match_person_params")
    def test_enriches_name_company_without_email_reveal_when_disabled(self, mock_match):
        mock_match.return_value = (APOLLO_PERSON, 200)
        self.workspace.apollo_reveal_personal_emails = False
        self.workspace.save(update_fields=["apollo_reveal_personal_emails"])
        response = self.client.post(
            self.url,
            {
                "first_name": "Jane",
                "last_name": "Doe",
                "company": "Acme Inc",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        kwargs = mock_match.call_args.kwargs
        self.assertNotIn("reveal_personal_emails", kwargs)
        self.assertEqual(kwargs["organization_name"], "Acme Inc")

    @patch("apps.leads.views.ApolloService.match_person_params")
    def test_sends_all_hints_when_email_and_name_present(self, mock_match):
        mock_match.return_value = (APOLLO_PERSON, 200)
        response = self.client.post(
            self.url,
            {
                "email": "jane@acme.com",
                "first_name": "Jane",
                "last_name": "Doe",
                "company": "Acme Inc",
                "linkedin_url": "https://linkedin.com/in/janedoe",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_match.assert_called_once_with(
            email="jane@acme.com",
            linkedin_url="https://www.linkedin.com/in/janedoe",
            first_name="Jane",
            last_name="Doe",
            organization_name="Acme Inc",
            reveal_personal_emails=True,
        )

    @patch("apps.leads.views.ApolloService.match_person_params")
    def test_returns_404_when_apollo_has_no_match(self, mock_match):
        mock_match.return_value = (None, 200)
        response = self.client.post(
            self.url,
            {"email": "unknown@example.com"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class LeadRecordEnrichmentApiTests(TestCase):
    def setUp(self):
        from apps.leads.models import Lead
        from apps.leads.models.person import Person

        self.admin = User.objects.create_user(
            email="record-enrich-admin@example.com",
            password="testpass123",
        )
        self.workspace = Workspace.objects.create(name="Record Enrich Workspace")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.admin,
            role="admin",
            is_active=True,
        )
        self.person = Person.objects.create(full_name="Jane Doe")
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            first_name="Jane",
            last_name="Doe",
            display_name="Jane Doe",
            company="Acme Inc",
            job_title="VP Sales",
            email=None,
            phone="",
            source="manual",
            captured_by=self.admin,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        self.url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/enrich/"
        self.apollo_person = {**APOLLO_PERSON, "photo_url": ""}

    def test_requires_match_keys(self):
        self.lead.first_name = ""
        self.lead.last_name = ""
        self.lead.display_name = ""
        self.lead.company = ""
        self.lead.job_title = ""
        self.lead.website = ""
        self.lead.linkedin_url = ""
        self.lead.email = None
        self.lead.save()
        response = self.client.post(self.url, {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("At least one", response.data["error"])

    @patch("apps.leads.services.lead_scoring.recompute_and_persist_lead_scores")
    @patch("apps.leads.services.enrichment.ApolloService.enrich_organization")
    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_persists_email_and_phone(self, mock_match, mock_org, mock_scores):
        mock_match.return_value = (self.apollo_person, 200)
        mock_org.return_value = (None, 200)
        response = self.client.post(self.url, {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        mock_match.assert_called_once()
        kwargs = mock_match.call_args.kwargs
        self.assertEqual(kwargs["first_name"], "Jane")
        self.assertEqual(kwargs["last_name"], "Doe")
        self.assertEqual(kwargs["organization_name"], "Acme Inc")
        self.assertEqual(kwargs["title"], "VP Sales")
        self.assertTrue(kwargs["reveal_personal_emails"])
        self.assertNotIn("reveal_phone_number", kwargs)
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.email, "jane@acme.com")
        self.assertEqual(self.lead.phone, "+15551234567")
        self.assertEqual(response.data["email"], "jane@acme.com")
        self.assertEqual(response.data["phone"], "+15551234567")
        self.assertFalse(response.data["phone_pending"])
        self.assertFalse(response.data["phone_reveal_requested"])
        self.assertTrue(response.data["email_reveal_requested"])

    @patch("apps.leads.services.lead_scoring.recompute_and_persist_lead_scores")
    @patch("apps.leads.services.enrichment.ApolloService.enrich_organization")
    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_linkedin_focus_persists_only_linkedin(self, mock_match, mock_org, mock_scores):
        mock_match.return_value = (self.apollo_person, 200)
        response = self.client.post(self.url, {"focus": "linkedin"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        kwargs = mock_match.call_args.kwargs
        self.assertNotIn("reveal_personal_emails", kwargs)
        self.assertNotIn("reveal_phone_number", kwargs)
        mock_org.assert_not_called()
        self.lead.refresh_from_db()
        self.person.refresh_from_db()
        self.assertEqual(self.lead.linkedin_url, "https://linkedin.com/in/janedoe")
        self.assertEqual(self.person.linkedin_url, "https://linkedin.com/in/janedoe")
        # Email/phone are not touched by a LinkedIn-only enrich.
        self.assertIsNone(self.lead.email)
        self.assertEqual(self.lead.phone, "")
        self.assertEqual(response.data["linkedin_url"], "https://linkedin.com/in/janedoe")

    @patch("apps.leads.services.lead_scoring.recompute_and_persist_lead_scores")
    @patch("apps.leads.services.enrichment.ApolloService.enrich_organization")
    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_linkedin_focus_no_match_is_not_an_error(self, mock_match, mock_org, mock_scores):
        mock_match.return_value = (None, 200)
        response = self.client.post(self.url, {"focus": "linkedin"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["linkedin_url"], "")

    @override_settings(API_BASE_URL="https://api.example.com")
    @patch("apps.leads.services.lead_scoring.recompute_and_persist_lead_scores")
    @patch("apps.leads.services.enrichment.ApolloService.enrich_organization")
    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_requests_phone_webhook_when_enabled(
        self, mock_match, mock_org, mock_scores
    ):
        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save(update_fields=["apollo_reveal_phone_number"])
        mock_match.return_value = (
            {**self.apollo_person, "phone_number": "", "phone_numbers": []},
            200,
        )
        mock_org.return_value = (None, 200)
        response = self.client.post(self.url, {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        kwargs = mock_match.call_args.kwargs
        self.assertTrue(kwargs["reveal_phone_number"])
        self.assertEqual(
            kwargs["webhook_url"],
            (
                "https://api.example.com/api/v1/integrations/apollo/"
                f"phone-webhook/{self.lead.id}/"
            ),
        )
        self.assertTrue(response.data["phone_pending"])
        self.assertTrue(response.data["phone_reveal_requested"])
        self.assertEqual(response.data["email"], "jane@acme.com")
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.email, "jane@acme.com")
        self.assertFalse((self.lead.phone or "").strip())

    @patch("apps.leads.services.lead_scoring.recompute_and_persist_lead_scores")
    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_email_focus_persists_email_only(self, mock_match, mock_scores):
        mock_match.return_value = (self.apollo_person, 200)
        response = self.client.post(self.url, {"focus": "email"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        kwargs = mock_match.call_args.kwargs
        self.assertTrue(kwargs["reveal_personal_emails"])
        self.assertNotIn("reveal_phone_number", kwargs)
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.email, "jane@acme.com")
        self.assertFalse((self.lead.phone or "").strip())
        self.assertEqual(response.data["email"], "jane@acme.com")
        self.assertFalse((response.data.get("phone") or "").strip())
        self.assertFalse(response.data["phone_reveal_requested"])

    @override_settings(API_BASE_URL="https://api.example.com")
    @patch("apps.leads.services.lead_scoring.recompute_and_persist_lead_scores")
    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_phone_focus_persists_phone_only(self, mock_match, mock_scores):
        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save(update_fields=["apollo_reveal_phone_number"])
        mock_match.return_value = (self.apollo_person, 200)
        response = self.client.post(self.url, {"focus": "phone"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        kwargs = mock_match.call_args.kwargs
        self.assertNotIn("reveal_personal_emails", kwargs)
        self.assertTrue(kwargs["reveal_phone_number"])
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.phone, "+15551234567")
        self.assertFalse(self.lead.email)
        self.assertEqual(response.data["phone"], "+15551234567")
        self.assertFalse((response.data.get("email") or "").strip())
        self.assertFalse(response.data["email_reveal_requested"])

    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_email_focus_no_person_is_empty_email_not_404(self, mock_match):
        mock_match.return_value = (None, 200)
        response = self.client.post(self.url, {"focus": "email"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse((response.data.get("email") or "").strip())
        self.assertTrue(response.data["email_reveal_requested"])

    @override_settings(API_BASE_URL="https://api.example.com")
    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_phone_focus_no_person_is_pending_not_404(self, mock_match):
        self.workspace.apollo_reveal_phone_number = True
        self.workspace.save(update_fields=["apollo_reveal_phone_number"])
        mock_match.return_value = (None, 200)
        response = self.client.post(self.url, {"focus": "phone"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["phone_pending"])
        self.assertTrue(response.data["phone_reveal_requested"])
        self.assertFalse((response.data.get("phone") or "").strip())

    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_phone_focus_no_person_without_reveal_is_empty_not_404(self, mock_match):
        mock_match.return_value = (None, 200)
        response = self.client.post(self.url, {"focus": "phone"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(response.data["phone_pending"])
        self.assertFalse(response.data["phone_reveal_requested"])
        self.assertFalse((response.data.get("phone") or "").strip())

    @patch("apps.leads.services.enrichment.ApolloService.match_person_params")
    def test_returns_404_when_apollo_has_no_match(self, mock_match):
        mock_match.return_value = (None, 200)
        response = self.client.post(self.url, {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
