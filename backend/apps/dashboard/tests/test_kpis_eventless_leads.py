"""Dashboard KPIs include event-less workspace leads."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DashboardKpisEventlessLeadTests(TestCase):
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
        self.person = Person.objects.create(
            primary_email="outside@example.com",
            full_name="Outside Event Lead",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=None,
            person=self.person,
            source="manual",
            first_name="Outside",
            last_name="Lead",
            display_name="Outside Lead",
            email="outside@example.com",
            captured_by=self.user,
            captured_at=timezone.now(),
        )
        self.client.force_authenticate(user=self.user)

    def test_kpis_count_eventless_lead(self):
        today = timezone.localdate()
        start = (today - timedelta(days=29)).isoformat()
        end = today.isoformat()
        url = f"/api/v1/{self.workspace.id}/dashboard/kpis/"
        resp = self.client.get(url, {"start": start, "end": end, "event_id": "all"})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(resp.data["leads_captured"], 1)
