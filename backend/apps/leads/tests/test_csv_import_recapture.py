"""Tests for CSV import re-capture of existing leads."""

import io

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.leads.services.csv_import import run_bulk_lead_import
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CsvImportRecaptureTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="csv-recapture@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="CSV Recapture WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit 2026",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.person = Person.objects.create(
            primary_email="repeat@example.com",
            full_name="Repeat User",
        )
        self.existing = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            event=self.event,
            email="repeat@example.com",
            first_name="Repeat",
            last_name="User",
            company="Old Co",
            source="manual",
            captured_by=self.user,
        )

    def test_recaptures_duplicate_csv_row_for_same_event(self):
        rows = [
            {
                "Email": "other@example.com",
                "Company": "old co",
                "First Name": "Repeat",
                "Last Name": "User",
                "Job Title": "CTO",
            }
        ]
        mapping = {
            "Email": "email",
            "Company": "company",
            "First Name": "first_name",
            "Last Name": "last_name",
            "Job Title": "job_title",
        }

        result = run_bulk_lead_import(
            rows,
            mapping,
            event=self.event,
            user=self.user,
            workspace_id=self.workspace.id,
        )

        self.assertEqual(result["created_count"], 0)
        self.assertEqual(result["recaptured_count"], 1)
        self.assertEqual(Lead.objects.filter(event=self.event).count(), 1)

        # Matched on First Name + Company, not email: the row's other email
        # is kept beside the lead's own, and the stored spelling stays.
        self.existing.refresh_from_db()
        self.assertEqual(self.existing.company, "Old Co")
        self.assertEqual(self.existing.job_title, "CTO")
        self.assertEqual(self.existing.email, "repeat@example.com")
        self.assertEqual(
            [e["value"] for e in self.existing.additional_emails], ["other@example.com"]
        )
        self.assertTrue(
            LeadActivity.objects.filter(
                lead=self.existing,
                action="lead_recaptured",
            ).exists()
        )
