"""Tests for deduplicated lead list display."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.request import Request
from rest_framework.test import APIRequestFactory

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.services.lead_list_queryset import (
    deduplicate_leads_for_display,
    filter_workspace_leads_queryset,
    workspace_leads_queryset,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadListDeduplicationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="list-dedup@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="List Dedup WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.person = Person.objects.create(
            primary_email="gowtham@gridapps.ai",
            full_name="Gowtham Shankar",
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit 2026",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )

    def _lead(self, **kwargs):
        defaults = {
            "workspace": self.workspace,
            "person": self.person,
            "email": "gowtham@gridapps.ai",
            "first_name": "Gowtham",
            "last_name": "Shankar",
            "source": "manual",
            "captured_by": self.user,
        }
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    def test_list_shows_one_row_for_same_email_without_event(self):
        older = self._lead(
            first_name="thanav",
            last_name="dishi",
            display_name="thanav dishi",
            event=None,
        )
        newer = self._lead(
            first_name="Gowtham",
            last_name="shankar",
            display_name="Gowtham shankar",
            event=None,
        )
        Lead.objects.filter(pk=older.pk).update(
            captured_at=timezone.now() - timezone.timedelta(days=1),
        )
        Lead.objects.filter(pk=newer.pk).update(
            captured_at=timezone.now(),
        )

        qs = deduplicate_leads_for_display(
            workspace_leads_queryset(self.workspace.id),
        )
        visible_ids = set(qs.values_list("id", flat=True))

        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 2)
        self.assertEqual(len(visible_ids), 1)
        self.assertIn(newer.id, visible_ids)
        self.assertNotIn(older.id, visible_ids)

    def test_list_shows_one_row_for_same_email_across_events(self):
        lead_a = self._lead(event=self.event)
        other_event = Event.objects.create(
            workspace=self.workspace,
            name="Expo 2026",
            owner=self.user,
            start_date="2026-09-01",
            end_date="2026-09-02",
        )
        lead_b = self._lead(event=other_event)

        qs = deduplicate_leads_for_display(
            workspace_leads_queryset(self.workspace.id),
        )
        visible_ids = set(qs.values_list("id", flat=True))

        self.assertEqual(len(visible_ids), 1)
        self.assertIn(lead_b.id, visible_ids)
        self.assertNotIn(lead_a.id, visible_ids)

    def test_filter_workspace_leads_queryset_applies_dedup(self):
        self._lead(first_name="thanav", last_name="dishi", event=None)
        self._lead(first_name="Gowtham", last_name="shankar", event=None)

        factory = APIRequestFactory()
        request = Request(factory.get("/"))
        qs = filter_workspace_leads_queryset(
            workspace_leads_queryset(self.workspace.id),
            request,
            workspace_id=self.workspace.id,
        )
        self.assertEqual(qs.count(), 1)
