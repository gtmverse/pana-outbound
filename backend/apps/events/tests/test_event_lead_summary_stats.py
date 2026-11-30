"""Tests for per-event lead summary KPIs (full set, not a table page)."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.services.event_lead_summary_stats import (
    compute_event_lead_summary_stats,
)
from apps.leads.models import DemoBooking, Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventLeadSummaryStatsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="lead-summary@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Summary WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-09-10",
            end_date="2026-09-11",
        )
        self.other_event = Event.objects.create(
            workspace=self.workspace,
            name="Other Summit",
            owner=self.user,
            start_date="2026-10-01",
            end_date="2026-10-02",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _make_lead(
        self,
        *,
        email,
        event=None,
        source="manual",
        lead_score=None,
        status="new",
        demo_booking_id="",
    ):
        person = Person.objects.create(primary_email=email, full_name=email)
        return Lead.objects.create(
            workspace=self.workspace,
            person=person,
            event=event if event is not None else self.event,
            first_name="Test",
            last_name="User",
            email=email,
            source=source,
            lead_score=lead_score,
            status=status,
            demo_booking_id=demo_booking_id,
            captured_by=self.user,
        )

    def test_aggregates_across_all_event_leads_not_a_page(self):
        """11 leads / 4 demos — same shape as the paginated Event Leads tab."""
        for i in range(11):
            booked = i in (0, 1, 2, 10)
            self._make_lead(
                email=f"lead{i}@example.com",
                lead_score=80 if i < 3 else 20,
                status="converted" if i < 2 else "new",
                demo_booking_id=str(i) if booked else "",
            )
        # A lead on a different event must not affect this event's cards.
        self._make_lead(
            email="other@example.com",
            event=self.other_event,
            lead_score=99,
            status="converted",
            demo_booking_id="other-demo",
        )

        stats = compute_event_lead_summary_stats(
            self.workspace.id, self.event.id
        )
        self.assertEqual(stats["lead_count"], 11)
        self.assertEqual(stats["hot_leads"], 3)
        self.assertEqual(stats["demo_bookings"], 4)
        self.assertEqual(stats["converted_count"], 2)
        self.assertEqual(stats["conversion_pct"], 18)
        # (80*3 + 20*8) / 11 = 36.36 → 36
        self.assertEqual(stats["avg_score"], 36)

    def test_counts_demo_booking_linked_via_related_booking(self):
        lead = self._make_lead(email="related-demo@example.com")
        DemoBooking.objects.create(
            workspace=self.workspace,
            lead=lead,
            workspace_event=self.event,
            lead_name="Related Demo",
            lead_email="related-demo@example.com",
            start_time=timezone.now() + timedelta(days=1),
            end_time=timezone.now() + timedelta(days=1, hours=1),
            created_by=self.user,
        )
        stats = compute_event_lead_summary_stats(
            self.workspace.id, self.event.id
        )
        self.assertEqual(stats["demo_bookings"], 1)

    def test_includes_leads_associated_via_attendance_history(self):
        lead = self._make_lead(
            email="history@example.com",
            event=self.other_event,
            lead_score=75,
            demo_booking_id="hist-demo",
        )
        LeadActivity.objects.create(
            lead=lead,
            user=self.user,
            action="event_attendance",
            changes={"event_id": str(self.event.id)},
        )
        stats = compute_event_lead_summary_stats(
            self.workspace.id, self.event.id
        )
        self.assertEqual(stats["lead_count"], 1)
        self.assertEqual(stats["hot_leads"], 1)
        self.assertEqual(stats["demo_bookings"], 1)

    def test_empty_event(self):
        stats = compute_event_lead_summary_stats(
            self.workspace.id, self.event.id
        )
        self.assertEqual(stats["lead_count"], 0)
        self.assertEqual(stats["hot_leads"], 0)
        self.assertEqual(stats["demo_bookings"], 0)
        self.assertEqual(stats["converted_count"], 0)
        self.assertEqual(stats["conversion_pct"], 0)
        self.assertEqual(stats["avg_score"], 0)

    def test_api_lead_summary_stats_endpoint(self):
        self._make_lead(
            email="api@example.com",
            lead_score=90,
            status="qualified",
            demo_booking_id="api-demo",
        )
        url = (
            f"/api/v1/{self.workspace.id}/events/{self.event.id}/lead-summary-stats/"
        )
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["lead_count"], 1)
        self.assertEqual(resp.data["hot_leads"], 1)
        self.assertEqual(resp.data["demo_bookings"], 1)
        self.assertEqual(resp.data["converted_count"], 1)
        self.assertEqual(resp.data["conversion_pct"], 100)
        self.assertEqual(resp.data["avg_score"], 90)

    def test_hot_leads_counts_lead_type_hot_and_high_score(self):
        """Hot = marked Hot as Lead Type OR score >= 70 (counted once if both)."""
        marked = self._make_lead(email="marked-hot@test.com", lead_score=10)
        marked.event_interest_level = "hot"
        marked.save(update_fields=["event_interest_level"])
        both = self._make_lead(email="both-hot@test.com", lead_score=90)
        both.event_interest_level = "hot"
        both.save(update_fields=["event_interest_level"])
        self._make_lead(email="scored-hot@test.com", lead_score=75)
        warm = self._make_lead(email="warm@test.com", lead_score=20)
        warm.event_interest_level = "warm"
        warm.save(update_fields=["event_interest_level"])

        stats = compute_event_lead_summary_stats(self.workspace.id, self.event.id)
        self.assertEqual(stats["hot_leads"], 3)
