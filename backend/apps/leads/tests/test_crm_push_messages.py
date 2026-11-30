"""Tests for CRM push user messages and skip classification."""

from django.test import SimpleTestCase

from apps.leads.services.crm_push_messages import (
    CRM_PUSH_SKIP_NO_EMAIL,
    classify_crm_push_skip_reason,
    crm_push_skip_user_message,
    format_crm_push_bulk_message,
)


class CrmPushMessagesTests(SimpleTestCase):
    def test_classify_no_email_skip(self):
        self.assertEqual(
            classify_crm_push_skip_reason("Email is required to create a HubSpot contact"),
            CRM_PUSH_SKIP_NO_EMAIL,
        )
        self.assertIsNone(classify_crm_push_skip_reason("Token expired"))

    def test_user_message(self):
        msg = crm_push_skip_user_message("hubspot")
        self.assertIn("email", msg.lower())
        self.assertIn("HubSpot", msg)

    def test_bulk_message_skipped_no_email(self):
        msg = format_crm_push_bulk_message(
            provider="hubspot",
            pushed=2,
            failed=0,
            skipped=3,
            skipped_no_email=3,
        )
        self.assertIn("Pushed 2", msg)
        self.assertIn("3 skipped (no email)", msg)

    def test_bulk_message_all_skipped(self):
        msg = format_crm_push_bulk_message(
            provider="hubspot",
            pushed=0,
            failed=0,
            skipped=1,
            skipped_no_email=1,
        )
        self.assertEqual(msg, "1 skipped (no email).")
