"""Tests for template test-send sample context (no leaked check-in pass)."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.emails.models import EmailTemplate, EmailTrigger
from apps.emails.services.sample_context import build_email_template_test_context
from apps.emails.services.template_service import EmailTemplateService
from apps.workspaces.models import Workspace

User = get_user_model()


class EmailTemplateTestContextTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="gowtham@test.com",
            password="secret123",
            name="gowtham",
        )
        self.workspace = Workspace.objects.create(name="Demo account")

    def test_lead_created_test_context_omits_checkin_pass(self):
        template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name="New Lead Welcome",
            category="lead",
            subject="Welcome, {lead_name}! Let's connect",
            body_html="<h1>Welcome!</h1><p>Hi {lead_name},</p>",
            body_text="Hi {lead_name}",
        )
        EmailTrigger.objects.create(
            template=template,
            trigger_type="lead_created",
            is_enabled=True,
        )

        context, trigger_type = build_email_template_test_context(
            template,
            self.workspace,
            self.user,
            "tester@example.com",
        )

        self.assertEqual(trigger_type, "lead_created")
        self.assertNotIn("badge_url", context)
        self.assertNotIn("badge_pass_html", context)
        self.assertFalse(context.get("auto_append_badge_pass"))

        rendered = EmailTemplateService.render_template(template, context)
        self.assertNotIn("Your check-in pass", rendered["body_html"])
        self.assertNotIn("View your check-in pass", rendered["body_html"])
        self.assertIn("Sample Lead", rendered["body_html"])

    # send_email returns early without an API key, before it reaches Resend.
    @override_settings(RESEND_API_KEY="re_test_key")
    @patch("apps.emails.services.template_service.resend.Emails.send")
    def test_lead_created_test_send_does_not_append_pass_text(self, mock_send):
        mock_send.return_value = {"id": "email-1"}
        template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name="Lead Welcome Send",
            category="lead",
            subject="Welcome, {lead_name}!",
            body_html="<p>Hi {lead_name},</p>",
            body_text="Hi {lead_name}",
        )
        EmailTrigger.objects.create(
            template=template,
            trigger_type="lead_created",
            is_enabled=True,
        )
        context, _ = build_email_template_test_context(
            template,
            self.workspace,
            self.user,
            "tester@example.com",
        )

        EmailTemplateService.send_template_email(
            template=template,
            to_email="tester@example.com",
            context=context,
        )

        params = mock_send.call_args[0][0]
        self.assertNotIn("Your check-in pass", params.get("html") or "")
        self.assertNotIn("Your check-in pass", params.get("text") or "")
        self.assertNotIn("attachments", params)
