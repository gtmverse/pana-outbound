"""Business-card lead capture maps visitor fields onto Lead columns."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.custom_fields.models import CustomField
from apps.leads.models import Lead
from apps.users.models import BusinessCard
from apps.users.services.lead_capture import map_capture_values_to_lead
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class MapCaptureValuesToLeadTests(TestCase):
    def test_label_inference_maps_company_phone_job_title(self):
        config = {
            "enabled": True,
            "fields": [
                {"id": "name", "type": "text", "label": "Full name", "required": True},
                {"id": "email", "type": "email", "label": "Work email", "required": True},
                {"id": "f_abc12345", "type": "text", "label": "Company Name"},
                {"id": "f_def67890", "type": "text", "label": "Job Title"},
                {"id": "f_ghi11111", "type": "text", "label": "Mobile Number"},
            ],
        }
        normalized = {
            "name": "Jane Doe",
            "email": "jane@acme.com",
            "f_abc12345": "Acme Corp",
            "f_def67890": "Director",
            "f_ghi11111": "9876543210",
        }
        mapped = map_capture_values_to_lead(
            config,
            normalized,
            primary_email="jane@acme.com",
        )
        self.assertEqual(mapped["first_name"], "Jane")
        self.assertEqual(mapped["last_name"], "Doe")
        self.assertEqual(mapped["display_name"], "Jane Doe")
        self.assertEqual(mapped["email"], "jane@acme.com")
        self.assertEqual(mapped["company"], "Acme Corp")
        self.assertEqual(mapped["job_title"], "Director")
        self.assertEqual(mapped["phone"], "9876543210")

    def test_explicit_maps_to_wins_over_label(self):
        config = {
            "enabled": True,
            "fields": [
                {"id": "name", "type": "text", "label": "Full name", "maps_to": "display_name"},
                {"id": "email", "type": "email", "label": "Work email", "maps_to": "email"},
                {
                    "id": "f_xyz",
                    "type": "text",
                    "label": "Firm",
                    "maps_to": "company",
                },
            ],
        }
        mapped = map_capture_values_to_lead(
            config,
            {
                "name": "Ada Lovelace",
                "email": "ada@example.com",
                "f_xyz": "Analytical Engines",
            },
            primary_email="ada@example.com",
        )
        self.assertEqual(mapped["company"], "Analytical Engines")
        self.assertEqual(mapped["first_name"], "Ada")
        self.assertEqual(mapped["last_name"], "Lovelace")

    def test_unmapped_custom_stays_out_of_scalars(self):
        config = {
            "enabled": True,
            "fields": [
                {"id": "name", "type": "text", "label": "Full name"},
                {"id": "email", "type": "email", "label": "Email"},
                {"id": "f_custom", "type": "text", "label": "Favorite color"},
            ],
        }
        mapped = map_capture_values_to_lead(
            config,
            {
                "name": "Sam",
                "email": "sam@example.com",
                "f_custom": "Blue",
            },
            primary_email="sam@example.com",
        )
        self.assertEqual(mapped["company"], "")
        self.assertEqual(mapped["custom_fields_data"], {})

    def test_workspace_custom_field_by_label(self):
        workspace = Workspace.objects.create(name="Capture Map WS")
        CustomField.objects.create(
            workspace=workspace,
            category="lead",
            label="Industry",
            name="industry",
            type="short_text",
            is_active=True,
        )
        config = {
            "enabled": True,
            "fields": [
                {"id": "name", "type": "text", "label": "Full name"},
                {"id": "email", "type": "email", "label": "Email"},
                {"id": "f_ind", "type": "text", "label": "Industry"},
            ],
        }
        mapped = map_capture_values_to_lead(
            config,
            {
                "name": "Pat",
                "email": "pat@example.com",
                "f_ind": "SaaS",
            },
            workspace_id=workspace.id,
            primary_email="pat@example.com",
        )
        self.assertEqual(mapped["custom_fields_data"].get("industry"), "SaaS")


@override_settings(RATELIMIT_ENABLE=False)
class PublicBusinessCardLeadCaptureApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="owner@example.com",
            password="testpass123",
            name="Owner",
        )
        self.workspace = Workspace.objects.create(name="Public Lead WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="owner",
            is_active=True,
        )
        self.card = BusinessCard.objects.create(
            user=self.user,
            workspace=self.workspace,
            full_name="Owner",
            work_email="owner@example.com",
            lead_capture_config={
                "enabled": True,
                "fields": [
                    {
                        "id": "name",
                        "type": "text",
                        "label": "Full name",
                        "required": True,
                    },
                    {
                        "id": "email",
                        "type": "email",
                        "label": "Work email",
                        "required": True,
                    },
                    {
                        "id": "f_co",
                        "type": "text",
                        "label": "Company Name",
                    },
                    {
                        "id": "f_jt",
                        "type": "text",
                        "label": "Job Title",
                    },
                    {
                        "id": "f_mob",
                        "type": "text",
                        "label": "Mobile Number",
                    },
                ],
            },
        )
        self.client = APIClient()
        self.url = f"/api/public/business-cards/{self.card.id}/leads/"

    def test_submit_maps_extra_fields_onto_lead(self):
        response = self.client.post(
            self.url,
            {
                "values": {
                    "name": "Jane Doe",
                    "email": "jane@acme.com",
                    "f_co": "Acme Corp",
                    "f_jt": "Director",
                    "f_mob": "9876543210",
                }
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        lead = Lead.objects.get(id=response.data["lead_id"])
        self.assertEqual(lead.display_name, "Jane Doe")
        self.assertEqual(lead.email, "jane@acme.com")
        self.assertEqual(lead.company, "Acme Corp")
        self.assertEqual(lead.job_title, "Director")
        self.assertEqual(lead.phone, "9876543210")
        self.assertEqual(lead.raw_payload.get("f_co"), "Acme Corp")
        self.assertEqual(lead.raw_payload.get("name"), "Jane Doe")
