"""Tests for lead post_save email signal behavior."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadEmailSignalTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="lead-email-signals@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Email Signal WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.person = Person.objects.create(
            primary_email="attendee@example.com",
            full_name="Attendee Example",
        )

    @patch("apps.emails.signals.on_lead_created_internal")
    @patch("apps.emails.signals.on_lead_created")
    def test_apollo_prospect_skips_external_lead_created(
        self, mock_lead_created, mock_lead_created_internal
    ):
        Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            first_name="Attendee",
            last_name="Example",
            email="attendee@example.com",
            source="apollo",
            captured_by=self.user,
        )

        mock_lead_created.assert_not_called()
        mock_lead_created_internal.assert_called_once()

    @patch("apps.emails.signals.on_lead_created_internal")
    @patch("apps.emails.signals.on_lead_created")
    def test_manual_capture_still_sends_external_lead_created(
        self, mock_lead_created, mock_lead_created_internal
    ):
        Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            first_name="Attendee",
            last_name="Example",
            email="attendee@example.com",
            source="manual",
            captured_by=self.user,
        )

        mock_lead_created.assert_called_once()
        mock_lead_created_internal.assert_called_once()

    @patch("apps.emails.signals.on_lead_created_internal")
    @patch("apps.emails.signals.on_lead_created")
    def test_autopilot_prospect_skips_external_lead_created(
        self, mock_lead_created, mock_lead_created_internal
    ):
        Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            first_name="Attendee",
            last_name="Example",
            email="attendee@example.com",
            source="autopilot",
            captured_by=self.user,
        )

        mock_lead_created.assert_not_called()
        mock_lead_created_internal.assert_called_once()
