from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.landing_pages.models import LandingPage, LandingPageStatus
from apps.landing_pages.services import ensure_workspace_default_landing_page
from apps.landing_pages.services.public_preview import build_public_landing_template_payload
from apps.workspaces.models import Workspace

User = get_user_model()


class PublicLandingTemplatePreviewTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Preview WS")
        ensure_workspace_default_landing_page(self.workspace)
        self.template = LandingPage.objects.create(
            workspace=self.workspace,
            name="Preview Only Template",
            status=LandingPageStatus.PUBLISHED,
            schema={
                "version": 1,
                "sections": [{"id": "s1", "type": "hero", "props": {"headline": "Hi"}}],
            },
        )

    def test_published_template_returns_preview_payload(self):
        payload = build_public_landing_template_payload(self.template)
        self.assertIsNotNone(payload)
        self.assertTrue(payload["landing_enabled"])
        self.assertTrue(payload["is_template_preview"])
        self.assertEqual(len(payload["landing_document"]["sections"]), 1)

    def test_draft_template_returns_none(self):
        self.template.status = LandingPageStatus.DRAFT
        self.template.save(update_fields=["status", "updated_at"])
        self.assertIsNone(build_public_landing_template_payload(self.template))

    def test_public_api_returns_published_template(self):
        url = f"/api/public/landing-pages/{self.template.id}/"
        r = self.client.get(url)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["template_name"], "Preview Only Template")
        self.assertTrue(r.data["is_template_preview"])
