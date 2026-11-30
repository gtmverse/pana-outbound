"""Tests for per-event lead follow-up email enable flags."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.emails.models import EmailTemplate, EmailTrigger
from apps.emails.services.trigger_service import EmailTriggerService
from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventLeadEmailEnabledTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="event-lead-email-enabled@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Lead Email Enabled WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="SaaStr 2026",
            owner=self.user,
            start_date="2026-08-01",
            external_lead_email_enabled=False,
            internal_lead_email_enabled=False,
        )
        self.person = Person.objects.create(
            primary_email="lead@example.com",
            full_name="Lead Example",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            first_name="Lead",
            last_name="Example",
            email="lead@example.com",
            source="manual",
            captured_by=self.user,
        )
        self.external_template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name="External follow-up",
            category="lead",
            subject="Hi {lead_name}",
            body_html="<p>Hello</p>",
            is_active=True,
        )
        EmailTrigger.objects.create(
            template=self.external_template,
            trigger_type="lead_created",
            is_enabled=True,
        )
        self.internal_template = EmailTemplate.objects.create(
            workspace=self.workspace,
            name="Internal follow-up",
            category="lead",
            subject="New lead {lead_name}",
            body_html="<p>Team alert</p>",
            is_active=True,
        )
        EmailTrigger.objects.create(
            template=self.internal_template,
            trigger_type="lead_created_internal",
            is_enabled=True,
        )

    @patch("apps.emails.services.trigger_service.send_customer_template_email")
    def test_external_disabled_skips_lead_created(self, mock_send):
        results = EmailTriggerService.trigger_lead_emails(
            trigger_type="lead_created",
            lead=self.lead,
            workspace=self.workspace,
        )

        self.assertEqual(results, [])
        mock_send.assert_not_called()

    @patch("apps.emails.services.trigger_service.send_workspace_template_email")
    def test_internal_disabled_skips_lead_created_internal(self, mock_send):
        results = EmailTriggerService.trigger_internal_lead_emails(
            trigger_type="lead_created_internal",
            lead=self.lead,
            workspace=self.workspace,
        )

        self.assertEqual(results, [])
        mock_send.assert_not_called()

    @patch("apps.emails.services.trigger_service.send_customer_template_email")
    def test_enabled_event_still_sends(self, mock_send):
        mock_send.return_value = {"id": "email-1"}
        self.event.external_lead_email_enabled = True
        self.event.save(update_fields=["external_lead_email_enabled"])

        results = EmailTriggerService.trigger_lead_emails(
            trigger_type="lead_created",
            lead=self.lead,
            workspace=self.workspace,
        )

        self.assertEqual(len(results), 1)
        mock_send.assert_called_once()

    @patch("apps.emails.services.trigger_service.send_workspace_template_email")
    @patch("apps.emails.services.trigger_service.send_customer_template_email")
    def test_internal_still_uses_resend_path(self, mock_customer, mock_internal):
        mock_internal.return_value = {"id": "internal-1"}
        self.event.internal_lead_email_enabled = True
        self.event.save(update_fields=["internal_lead_email_enabled"])
        trigger = EmailTrigger.objects.get(
            template=self.internal_template,
            trigger_type="lead_created_internal",
        )
        trigger.conditions = {"internal_cc": ["ops@example.com"]}
        trigger.save(update_fields=["conditions"])

        results = EmailTriggerService.trigger_internal_lead_emails(
            trigger_type="lead_created_internal",
            lead=self.lead,
            workspace=self.workspace,
        )

        self.assertEqual(len(results), 1)
        mock_internal.assert_called()
        mock_customer.assert_not_called()
        self.assertEqual(results[0]["recipient"], "ops@example.com")
