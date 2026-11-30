from django.test import TestCase

from apps.users.models import BusinessCard, BusinessCardTemplate, User
from apps.users.services.default_business_card_template import (
    ensure_workspace_default_business_card_template,
)
from apps.workspaces.models import Workspace
from apps.workspaces.services.workspace_provision import provision_workspace_for_user


class DefaultBusinessCardTemplateTests(TestCase):
    def test_provision_workspace_creates_default_template(self):
        user = User.objects.create(email="owner@acme.com", name="Owner")
        workspace, created = provision_workspace_for_user(user, "Acme Corp")

        self.assertTrue(created)
        templates = BusinessCardTemplate.objects.filter(workspace=workspace)
        self.assertEqual(templates.count(), 1)

        template = templates.first()
        self.assertEqual(template.name, "Default Template")
        self.assertEqual(template.layout_id, "template-13")
        self.assertTrue(template.is_active)
        self.assertIn("full_name", template.enabled_fields)
        self.assertIn("work_email", template.required_fields)

    def test_provision_workspace_creates_owner_card(self):
        user = User.objects.create(email="owner@acme.com", name="Owner")
        workspace, _created = provision_workspace_for_user(user, "Acme Corp")

        card = BusinessCard.objects.filter(user=user, workspace=workspace).first()
        self.assertIsNotNone(card)
        self.assertEqual(card.full_name, "Owner")
        self.assertEqual(card.work_email, "owner@acme.com")
        self.assertEqual(card.company_name, "Acme Corp")
        self.assertEqual(card.template.workspace_id, workspace.id)

    def test_ensure_is_idempotent(self):
        user = User.objects.create(email="owner@acme.com", name="Owner")
        workspace, _created = provision_workspace_for_user(user, "Acme Corp")

        template, created = ensure_workspace_default_business_card_template(workspace)
        self.assertIsNone(template)
        self.assertFalse(created)
        self.assertEqual(
            BusinessCardTemplate.objects.filter(workspace=workspace).count(),
            1,
        )

    def test_uses_workspace_logo_in_template_preview(self):
        user = User.objects.create(email="owner@acme.com", name="Owner")
        workspace = Workspace.objects.create(
            name="Logo Corp",
            owner=user,
            metadata={"logo": "https://cdn.example.com/logo.png"},
        )

        template = BusinessCardTemplate.objects.filter(workspace=workspace).first()
        self.assertIsNotNone(template)
        self.assertEqual(
            template.sample_company_logo_url,
            "https://cdn.example.com/logo.png",
        )
