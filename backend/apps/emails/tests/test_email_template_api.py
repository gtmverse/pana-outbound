"""Tests for email template create/update validation."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.billing.models import WorkspacePlanOverride
from apps.emails.models import EmailTemplate
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EmailTemplateNameValidationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="email-template-api@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(
            name="Email Template WS",
            plan_tier="team_professional",
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name="Lead Welcome",
            category="lead",
            subject="Welcome",
            body_html="<p>Hello</p>",
            created_by=self.user,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.base_url = f"/api/v1/{self.workspace.id}/email-templates/"

    def test_create_duplicate_name_returns_400(self):
        response = self.client.post(
            self.base_url,
            {
                "name": "Lead Welcome",
                "category": "lead",
                "subject": "Duplicate",
                "body_html": "<p>Duplicate</p>",
                "is_active": True,
                "triggers": [],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("name", response.data)

    def test_update_default_template_allowed(self):
        self.template.is_default = True
        self.template.save(update_fields=["is_default"])

        response = self.client.patch(
            f"{self.base_url}{self.template.id}/",
            {"subject": "Updated subject"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.template.refresh_from_db()
        self.assertEqual(self.template.subject, "Updated subject")


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class EmailTemplatePlanGateTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="email-template-plan@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(
            name="Free Template WS",
            owner=self.user,
            plan_tier="free",
            plan_segment="team",
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.base_url = f"/api/v1/{self.workspace.id}/email-templates/"

    def _create_payload(self, name="Follow-up"):
        return {
            "name": name,
            "category": "lead",
            "subject": "Thanks for connecting",
            "body_html": "<p>Hello</p>",
            "is_active": True,
            "triggers": [],
        }

    def test_pay_as_you_go_allows_create(self):
        response = self.client.post(
            self.base_url,
            self._create_payload(),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

    def test_workspace_without_the_feature_cannot_create(self):
        WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            feature_overrides={"email_templates": False},
        )
        response = self.client.post(
            self.base_url,
            self._create_payload(),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "feature_not_entitled")
        self.assertEqual(response.data["feature"], "email_templates")
        self.assertEqual(
            EmailTemplate.objects.filter(workspace=self.workspace).count(),
            0,
        )

    def test_free_plan_still_allows_update(self):
        template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name="Existing",
            category="lead",
            subject="Hello",
            body_html="<p>Hello</p>",
            created_by=self.user,
        )
        response = self.client.patch(
            f"{self.base_url}{template.id}/",
            {"subject": "Updated"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        template.refresh_from_db()
        self.assertEqual(template.subject, "Updated")

    def test_paid_plan_allows_create(self):
        self.workspace.plan_tier = "team_professional"
        self.workspace.save(update_fields=["plan_tier"])

        response = self.client.post(
            self.base_url,
            self._create_payload("Paid template"),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            EmailTemplate.objects.filter(
                workspace=self.workspace, name="Paid template"
            ).exists()
        )
