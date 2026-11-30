"""Tests for inline badge QR attachments in template emails."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.emails.models import EmailTemplate
from apps.emails.services.template_service import EmailTemplateService
from apps.workspaces.models import Workspace

User = get_user_model()


class BadgeEmailDeliveryTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Badge Email WS")
        self.template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name="Registration",
            category="event",
            subject="You're registered",
            body_html="<p>Hi</p>{badge_pass_html}",
            body_text="Hi",
        )

    @patch("apps.emails.services.template_service.resend.Emails.send")
    def test_send_attaches_inline_qr_when_badge_url_present(self, mock_send):
        mock_send.return_value = {"id": "email-1"}
        badge_url = "https://share.example.com/badge/sample-event-id/AB12CD34"
        context = {
            "badge_url": badge_url,
            "badge_qr_html": '<img src="cid:attendee-pass-qr" alt="Check-in QR code" />',
            "badge_pass_html": (
                '<img src="cid:attendee-pass-qr" alt="Check-in QR code" />'
                f'<a href="{badge_url}">View pass</a>'
            ),
        }

        EmailTemplateService.send_template_email(
            template=self.template,
            to_email="guest@example.com",
            context=context,
        )

        mock_send.assert_called_once()
        params = mock_send.call_args[0][0]
        self.assertIn("attachments", params)
        self.assertEqual(len(params["attachments"]), 1)
        self.assertEqual(params["attachments"][0]["content_id"], "attendee-pass-qr")
        self.assertIn("Your check-in pass:", params["text"])
        self.assertIn(badge_url, params["text"])


class MailboxBadgeQrTests(TestCase):
    """Mailbox sends carry no inline attachment, so the QR must be a hosted image."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name="Mailbox Badge WS")
        self.template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name="Registration",
            category="event",
            subject="You're registered",
            body_html="<p>Hi {attendee_name}</p>{badge_pass_html}",
            body_text="Hi {attendee_name}",
            is_active=True,
        )

    def test_mailbox_render_uses_hosted_qr_not_cid(self):
        from apps.emails.services.customer_delivery import (
            render_workspace_template_content,
        )
        from apps.leads.services.badge_qr import build_attendee_badge_email_fields

        badge_url = "https://share.example.com/badge/evt-1/AB12CD34"
        context = {
            "attendee_name": "Asha",
            **build_attendee_badge_email_fields(
                badge_url, badge_slug="AB12CD34", event_id="evt-1"
            ),
        }
        qr_url = context["badge_qr_url"]
        self.assertTrue(qr_url.endswith("/api/public/badges/evt-1/AB12CD34/qr/"))

        content = render_workspace_template_content(
            self.template, context, trigger_type="event_registration"
        )

        self.assertNotIn("cid:", content["html"])
        self.assertIn(f'src="{qr_url}"', content["html"])
        self.assertIn(badge_url, content["html"])
        self.assertIn(f"Your check-in pass: {badge_url}", content["text"])
