"""Dashboard KPI tests."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.lifecycle_choices import PANA_LIFECYCLE_DEMO_BOOKED
from apps.leads.models import Lead, Person
from apps.leads.models.workspace_contact import WorkspaceContact
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DashboardKpisEventlessLeadsTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="dashboard-kpi@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Dashboard WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.person = Person.objects.create(
            primary_email="eventless@example.com",
            full_name="Eventless Lead",
        )
        self.captured_at = timezone.now()
        Lead.objects.create(
            workspace=self.workspace,
            event=None,
            person=self.person,
            source="manual",
            first_name="Eventless",
            last_name="Lead",
            display_name="Eventless Lead",
            email="eventless@example.com",
            captured_by=self.user,
            captured_at=self.captured_at,
        )
        WorkspaceContact.objects.create(
            workspace=self.workspace,
            person=self.person,
            contact_origin="pana",
            acquisition_source="manual",
        )
        self.client.force_authenticate(user=self.user)

    def test_kpis_include_leads_without_event(self):
        today = timezone.localdate()
        start = (today - timedelta(days=29)).isoformat()
        end = today.isoformat()
        url = f"/api/v1/{self.workspace.id}/dashboard/kpis/"
        resp = self.client.get(url, {"start": start, "end": end})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["leads_captured"], 1)
        self.assertEqual(resp.data["total_contacts"], 1)

    def test_kpi_contact_count_preserved_after_scheduling_demo(self):
        from apps.leads.models import DemoBooking
        from apps.leads.services.demo_booking_conversion import (
            apply_demo_engagement_to_lead,
        )

        lead = Lead.objects.get(email="eventless@example.com")
        self.assertEqual(lead.source, "manual")

        now = timezone.now()
        booking = DemoBooking.objects.create(
            workspace=self.workspace,
            lead=lead,
            lead_name="Eventless Lead",
            lead_email="eventless@example.com",
            start_time=now,
            end_time=now + timedelta(minutes=30),
            source="calendly",
            mode="calendly",
        )
        apply_demo_engagement_to_lead(lead, booking)

        lead.refresh_from_db()
        self.assertEqual(lead.source, "manual")
        self.assertEqual(lead.demo_booking_id, str(booking.id))
        self.assertEqual(lead.latest_event_source, "meeting")
        contact = WorkspaceContact.objects.get(
            workspace=self.workspace, person=self.person
        )
        self.assertEqual(contact.pana_lifecycle_stage, PANA_LIFECYCLE_DEMO_BOOKED)

        today = timezone.localdate()
        start = (today - timedelta(days=29)).isoformat()
        end = today.isoformat()
        url = f"/api/v1/{self.workspace.id}/dashboard/kpis/"
        resp = self.client.get(url, {"start": start, "end": end})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["leads_captured"], 1)
        self.assertEqual(resp.data["total_contacts"], 1)
