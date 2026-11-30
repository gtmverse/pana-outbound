"""Tests for GET /api/v1/<workspace_id>/dashboard/my-tasks/.

Covers the guarantees that matter most: a member only ever sees tasks on leads
they captured or are assigned to, or tasks assigned to them directly, in the
requested workspace; completed tasks never appear; and paging happens
server-side.
"""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.tasks.models import Task
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class DashboardMyTasksTests(TestCase):
    def setUp(self):
        self.client = APIClient()

        self.owner = User.objects.create_user(
            email="owner@my-tasks.test", password="secret123", name="Olive Owner"
        )
        self.teammate = User.objects.create_user(
            email="mate@my-tasks.test", password="secret123", name="Morgan Mate"
        )
        self.third = User.objects.create_user(
            email="third@my-tasks.test", password="secret123", name="Theo Third"
        )
        self.outsider = User.objects.create_user(
            email="outsider@my-tasks.test", password="secret123", name="Otto Outsider"
        )

        self.workspace = Workspace.objects.create(name="My Tasks WS")
        self.other_workspace = Workspace.objects.create(name="Other WS")
        for user in (self.owner, self.teammate, self.third):
            WorkspaceMembership.objects.create(
                workspace=self.workspace, user=user, is_active=True
            )
        WorkspaceMembership.objects.create(
            workspace=self.other_workspace, user=self.owner, is_active=True
        )

        self.now = timezone.now()
        self.url = reverse(
            "dashboard-my-tasks", kwargs={"workspace_id": self.workspace.id}
        )

    # -- helpers ---------------------------------------------------------
    def _lead(
        self, name, assigned_to, workspace=None, captured_by=None, source="manual"
    ):
        slug = name.lower().replace(" ", ".")
        person = Person.objects.create(
            primary_email=slug + "@example.com",
            full_name=name,
        )
        first, _, last = name.partition(" ")
        return Lead.objects.create(
            workspace=workspace or self.workspace,
            person=person,
            source=source,
            first_name=first,
            last_name=last,
            display_name=name,
            email=person.primary_email,
            assigned_to=assigned_to,
            captured_by=captured_by,
        )

    def _task(
        self,
        lead,
        title,
        due_date=None,
        task_status="OPEN",
        assignee=None,
        priority="MEDIUM",
    ):
        return Task.objects.create(
            workspace=lead.workspace,
            module_type="lead",
            module_id=lead.id,
            title=title,
            status=task_status,
            due_date=due_date,
            assignee=assignee,
            priority=priority,
        )

    def _get(self, **params):
        return self.client.get(self.url, params).json()

    def _titles(self, payload):
        return {row["title"] for row in payload["results"]}

    # -- access ----------------------------------------------------------
    def test_requires_authentication(self):
        response = self.client.get(self.url)
        self.assertIn(
            response.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )

    def test_non_member_is_forbidden(self):
        self.client.force_authenticate(user=self.outsider)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    # -- scoping ---------------------------------------------------------
    def test_excludes_leads_the_user_has_no_stake_in(self):
        mine = self._lead("Mine Lead", self.owner)
        theirs = self._lead("Theirs Lead", self.teammate)
        unassigned = self._lead("Nobody Lead", None)
        self._task(mine, "Call mine", due_date=self.now)
        self._task(theirs, "Call theirs", due_date=self.now)
        self._task(unassigned, "Call nobody", due_date=self.now)

        self.client.force_authenticate(user=self.owner)
        payload = self._get()

        self.assertEqual(payload["summary"]["leads_count"], 1)
        self.assertEqual(self._titles(payload), {"Call mine"})
        self.assertEqual(payload["results"][0]["lead_name"], "Mine Lead")

    def _titles_for(self, user, **params):
        self.client.force_authenticate(user=user)
        return self._titles(self._get(bucket="all", **params))

    # Visibility rules: lead capturer, lead assignee and task assignee all see
    # the task.
    def test_lead_assignee_and_task_assignee_both_see_task(self):
        lead = self._lead("Split Lead", self.owner)
        self._task(lead, "Split task", due_date=self.now, assignee=self.teammate)

        self.assertEqual(self._titles_for(self.owner), {"Split task"})
        self.assertEqual(self._titles_for(self.teammate), {"Split task"})
        self.assertEqual(self._titles_for(self.third), set())

    def test_lead_and_task_assigned_to_same_user(self):
        lead = self._lead("Solo Lead", self.owner)
        self._task(lead, "Solo task", due_date=self.now, assignee=self.owner)

        self.assertEqual(self._titles_for(self.owner), {"Solo task"})
        self.assertEqual(self._titles_for(self.teammate), set())

    def test_unassigned_task_shows_to_lead_assignee(self):
        lead = self._lead("Owned Lead", self.owner)
        self._task(lead, "Unassigned task", due_date=self.now)

        self.assertEqual(self._titles_for(self.owner), {"Unassigned task"})
        self.assertEqual(self._titles_for(self.teammate), set())

    def test_unassigned_lead_shows_task_to_capturer(self):
        lead = self._lead("Captured Lead", None, captured_by=self.teammate)
        self._task(lead, "Capturer task", due_date=self.now)

        self.assertEqual(self._titles_for(self.teammate), {"Capturer task"})
        self.assertEqual(self._titles_for(self.owner), set())

    def test_capturer_lead_assignee_and_task_assignee_all_see_task(self):
        lead = self._lead("Trio Lead", self.teammate, captured_by=self.owner)
        self._task(lead, "Trio task", due_date=self.now, assignee=self.third)

        for user in (self.owner, self.teammate, self.third):
            self.assertEqual(self._titles_for(user), {"Trio task"})

    # CRM imports set captured_by to the importer, so on CRM-imported leads the
    # capturer only sees tasks until the lead is assigned.
    def test_crm_importer_loses_tasks_once_lead_is_assigned(self):
        lead = self._lead(
            "Crm Lead", self.teammate, captured_by=self.owner, source="hubspot"
        )
        self._task(lead, "Crm task", due_date=self.now)

        self.assertEqual(self._titles_for(self.teammate), {"Crm task"})
        self.assertEqual(self._titles_for(self.owner), set())

    def test_crm_importer_sees_tasks_while_lead_is_unassigned(self):
        lead = self._lead("Crm Lead", None, captured_by=self.owner, source="crm")
        self._task(lead, "Crm task", due_date=self.now)

        self.assertEqual(self._titles_for(self.owner), {"Crm task"})
        self.assertEqual(self._titles_for(self.teammate), set())

    def test_crm_importer_still_sees_tasks_assigned_to_them(self):
        lead = self._lead(
            "Crm Lead", self.teammate, captured_by=self.owner, source="salesforce"
        )
        self._task(lead, "Mine", due_date=self.now, assignee=self.owner)
        self._task(lead, "Not mine", due_date=self.now)

        self.assertEqual(self._titles_for(self.owner), {"Mine"})

    def test_captured_lead_synced_back_from_crm_keeps_capturer(self):
        # A booth lead pushed to the CRM, then matched by a later sync, picks up
        # CRM sync flags — but it was still captured in person.
        lead = self._lead("Booth Lead", self.teammate, captured_by=self.owner)
        lead.matched_crm_id = "hs-123"
        lead.raw_payload = {"crm_sync": True, "hubspot_sync": True}
        lead.save(update_fields=["matched_crm_id", "raw_payload"])
        self._task(lead, "Booth task", due_date=self.now)

        self.assertEqual(self._titles_for(self.owner), {"Booth task"})
        self.assertEqual(self._titles_for(self.teammate), {"Booth task"})

    def test_task_assignee_sees_only_their_task_on_someone_elses_lead(self):
        lead = self._lead("Mate Lead", self.teammate)
        self._task(lead, "For owner", due_date=self.now, assignee=self.owner)
        self._task(lead, "For mate", due_date=self.now, assignee=self.teammate)
        self._task(lead, "For nobody", due_date=self.now)

        self.assertEqual(self._titles_for(self.owner), {"For owner"})
        self.assertEqual(
            self._titles_for(self.teammate), {"For owner", "For mate", "For nobody"}
        )

    def test_task_assignee_path_stays_in_requested_workspace(self):
        elsewhere = self._lead("Far Lead", None, self.other_workspace)
        self._task(elsewhere, "Far task", due_date=self.now, assignee=self.owner)

        self.assertEqual(self._titles_for(self.owner), set())

    def test_leads_count_includes_captured_and_assigned_leads(self):
        self._lead("Assigned Lead", self.owner)
        self._lead("Captured Lead", self.teammate, captured_by=self.owner)
        self._lead("Other Lead", self.teammate)
        self._lead("Imported Lead", self.teammate, captured_by=self.owner, source="crm")

        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self._get()["summary"]["leads_count"], 2)

    def test_scoped_to_requested_workspace(self):
        here = self._lead("Here Lead", self.owner)
        elsewhere = self._lead("Elsewhere Lead", self.owner, self.other_workspace)
        self._task(here, "Task here", due_date=self.now)
        self._task(elsewhere, "Task elsewhere", due_date=self.now)

        self.client.force_authenticate(user=self.owner)
        payload = self._get()

        self.assertEqual(payload["summary"]["leads_count"], 1)
        self.assertEqual(self._titles(payload), {"Task here"})

    def test_teammate_sees_only_their_own_feed(self):
        mine = self._lead("Owner Lead", self.owner)
        theirs = self._lead("Mate Lead", self.teammate)
        self._task(mine, "Owner task", due_date=self.now)
        self._task(theirs, "Mate task", due_date=self.now)

        self.client.force_authenticate(user=self.teammate)
        self.assertEqual(self._titles(self._get()), {"Mate task"})

    def test_excludes_completed_tasks(self):
        lead = self._lead("Busy Lead", self.owner)
        self._task(lead, "Open task", due_date=self.now)
        self._task(lead, "Finished task", due_date=self.now, task_status="DONE")

        self.client.force_authenticate(user=self.owner)
        payload = self._get()

        self.assertEqual(payload["summary"]["tasks_count"], 1)
        self.assertEqual(self._titles(payload), {"Open task"})

    def test_event_tasks_are_not_included(self):
        lead = self._lead("Event Lead", self.owner)
        Task.objects.create(
            workspace=self.workspace,
            module_type="event",
            module_id=lead.id,
            title="Event-scoped task",
            status="OPEN",
        )

        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self._get()["summary"]["tasks_count"], 0)

    # -- buckets ---------------------------------------------------------
    def test_buckets_current_upcoming_and_pending(self):
        lead = self._lead("Bucket Lead", self.owner)
        self._task(lead, "Due today", due_date=self.now)
        self._task(lead, "Due next week", due_date=self.now + timedelta(days=7))
        self._task(lead, "Was due last week", due_date=self.now - timedelta(days=7))
        self._task(lead, "No due date", due_date=None)

        self.client.force_authenticate(user=self.owner)

        self.assertEqual(self._titles(self._get(bucket="current")), {"Due today"})
        self.assertEqual(self._titles(self._get(bucket="upcoming")), {"Due next week"})
        pending = self._get(bucket="pending")
        self.assertEqual(
            self._titles(pending), {"Was due last week", "No due date"}
        )

        summary = pending["summary"]
        self.assertEqual(summary["current_count"], 1)
        self.assertEqual(summary["upcoming_count"], 1)
        self.assertEqual(summary["pending_count"], 2)
        self.assertEqual(summary["overdue_count"], 1)

        rows = {row["title"]: row for row in pending["results"]}
        self.assertTrue(rows["Was due last week"]["is_overdue"])
        self.assertFalse(rows["No due date"]["is_overdue"])
        # Overdue work sorts above unscheduled work.
        self.assertEqual(pending["results"][0]["title"], "Was due last week")

    def test_defaults_to_current_bucket_and_ignores_unknown_bucket(self):
        lead = self._lead("Default Lead", self.owner)
        self._task(lead, "Due today", due_date=self.now)
        self._task(lead, "Due next week", due_date=self.now + timedelta(days=7))

        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self._get()["bucket"], "current")
        self.assertEqual(self._get(bucket="nonsense")["bucket"], "current")
        self.assertEqual(self._titles(self._get(bucket="nonsense")), {"Due today"})

    # -- pagination ------------------------------------------------------
    def test_paginates_server_side(self):
        lead = self._lead("Paged Lead", self.owner)
        for i in range(12):
            self._task(lead, f"Task {i:02d}", due_date=self.now)

        self.client.force_authenticate(user=self.owner)

        first = self._get(bucket="current", page=1, page_size=5)
        self.assertEqual(first["count"], 12)
        self.assertEqual(first["page"], 1)
        self.assertEqual(first["page_size"], 5)
        self.assertEqual(first["total_pages"], 3)
        self.assertTrue(first["has_next"])
        self.assertFalse(first["has_previous"])
        self.assertEqual(len(first["results"]), 5)

        second = self._get(bucket="current", page=2, page_size=5)
        self.assertEqual(len(second["results"]), 5)
        self.assertTrue(second["has_next"])
        self.assertTrue(second["has_previous"])

        last = self._get(bucket="current", page=3, page_size=5)
        self.assertEqual(len(last["results"]), 2)
        self.assertFalse(last["has_next"])
        self.assertTrue(last["has_previous"])

        # Pages are disjoint and together cover every task exactly once.
        ids = [r["id"] for r in first["results"] + second["results"] + last["results"]]
        self.assertEqual(len(ids), 12)
        self.assertEqual(len(set(ids)), 12)

    def test_default_page_size_is_five(self):
        lead = self._lead("Default Size Lead", self.owner)
        for i in range(8):
            self._task(lead, f"Task {i:02d}", due_date=self.now)

        self.client.force_authenticate(user=self.owner)
        payload = self._get()
        self.assertEqual(payload["page_size"], 5)
        self.assertEqual(len(payload["results"]), 5)

    def test_out_of_range_page_clamps_to_last_page(self):
        lead = self._lead("Clamp Lead", self.owner)
        for i in range(6):
            self._task(lead, f"Task {i:02d}", due_date=self.now)

        self.client.force_authenticate(user=self.owner)
        payload = self._get(page=99, page_size=5)
        self.assertEqual(payload["page"], 2)
        self.assertEqual(len(payload["results"]), 1)
        self.assertFalse(payload["has_next"])

    def test_empty_bucket_reports_one_page(self):
        self._lead("Empty Lead", self.owner)

        self.client.force_authenticate(user=self.owner)
        payload = self._get(bucket="upcoming")
        self.assertEqual(payload["count"], 0)
        self.assertEqual(payload["page"], 1)
        self.assertEqual(payload["total_pages"], 1)
        self.assertFalse(payload["has_next"])
        self.assertFalse(payload["has_previous"])
        self.assertEqual(payload["results"], [])

    def test_page_size_is_clamped(self):
        lead = self._lead("Clamped Lead", self.owner)
        self._task(lead, "Only task", due_date=self.now)

        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self._get(page_size=9999)["page_size"], 100)
        self.assertEqual(self._get(page_size=0)["page_size"], 1)
        self.assertEqual(self._get(page_size="abc")["page_size"], 5)

    def test_summary_counts_cover_all_buckets_regardless_of_page(self):
        lead = self._lead("Summary Lead", self.owner)
        for i in range(7):
            self._task(lead, f"Today {i}", due_date=self.now)
        self._task(lead, "Later", due_date=self.now + timedelta(days=3))
        self._task(lead, "Late", due_date=self.now - timedelta(days=3))

        self.client.force_authenticate(user=self.owner)
        payload = self._get(bucket="current", page=2)

        summary = payload["summary"]
        self.assertEqual(summary["current_count"], 7)
        self.assertEqual(summary["upcoming_count"], 1)
        self.assertEqual(summary["pending_count"], 1)
        self.assertEqual(summary["tasks_count"], 9)
        self.assertEqual(summary["leads_count"], 1)
        self.assertEqual(summary["leads_with_open_tasks"], 1)

    # -- row shape -------------------------------------------------------
    def test_row_carries_lead_details_and_task_assignee(self):
        lead = self._lead("Detail Lead", self.owner)
        lead.company = "Acme Corp"
        lead.job_title = "Head of Ops"
        lead.save(update_fields=["company", "job_title"])
        self._task(lead, "Send proposal", due_date=self.now, assignee=self.teammate)

        self.client.force_authenticate(user=self.owner)
        row = self._get()["results"][0]

        self.assertEqual(row["lead_name"], "Detail Lead")
        self.assertEqual(row["lead"]["company"], "Acme Corp")
        self.assertEqual(row["lead"]["job_title"], "Head of Ops")
        self.assertEqual(str(row["lead"]["id"]), str(lead.id))
        self.assertEqual(row["assignee"]["email"], self.teammate.email)
        self.assertEqual(row["bucket"], "current")

    # -- all / overdue buckets -------------------------------------------
    def test_all_bucket_returns_every_open_task_with_its_own_bucket(self):
        lead = self._lead("All Lead", self.owner)
        self._task(lead, "Due today", due_date=self.now)
        self._task(lead, "Due next week", due_date=self.now + timedelta(days=7))
        self._task(lead, "Was due last week", due_date=self.now - timedelta(days=7))
        self._task(lead, "No due date", due_date=None)
        self._task(lead, "Finished", due_date=self.now, task_status="DONE")

        self.client.force_authenticate(user=self.owner)
        payload = self._get(bucket="all")

        self.assertEqual(payload["bucket"], "all")
        self.assertEqual(payload["count"], 4)
        rows = {row["title"]: row["bucket"] for row in payload["results"]}
        self.assertEqual(
            rows,
            {
                "Due today": "current",
                "Due next week": "upcoming",
                "Was due last week": "pending",
                "No due date": "pending",
            },
        )

    def test_overdue_bucket_excludes_undated_pending_tasks(self):
        lead = self._lead("Overdue Lead", self.owner)
        self._task(lead, "Was due last week", due_date=self.now - timedelta(days=7))
        self._task(lead, "No due date", due_date=None)

        self.client.force_authenticate(user=self.owner)
        payload = self._get(bucket="overdue")

        self.assertEqual(self._titles(payload), {"Was due last week"})
        self.assertEqual(payload["count"], 1)
        self.assertEqual(payload["summary"]["overdue_count"], 1)
        self.assertEqual(payload["summary"]["pending_count"], 2)

    # -- filters ---------------------------------------------------------
    def test_priority_filter_narrows_rows_and_counts(self):
        lead = self._lead("Priority Lead", self.owner)
        self._task(lead, "Urgent today", due_date=self.now, priority="CRITICAL")
        self._task(lead, "Relaxed today", due_date=self.now, priority="LOW")
        self._task(
            lead,
            "Urgent later",
            due_date=self.now + timedelta(days=2),
            priority="HIGH",
        )

        self.client.force_authenticate(user=self.owner)
        payload = self._get(bucket="all", priority="critical,HIGH")

        self.assertEqual(self._titles(payload), {"Urgent today", "Urgent later"})
        self.assertEqual(payload["summary"]["tasks_count"], 2)
        self.assertEqual(payload["summary"]["current_count"], 1)
        self.assertEqual(payload["summary"]["upcoming_count"], 1)
        self.assertEqual(payload["filters"]["priority"], ["HIGH", "CRITICAL"])

    def test_status_filter_never_reintroduces_done_tasks(self):
        lead = self._lead("Status Lead", self.owner)
        self._task(lead, "Started", due_date=self.now, task_status="IN_PROGRESS")
        self._task(lead, "Not started", due_date=self.now, task_status="OPEN")
        self._task(lead, "Finished", due_date=self.now, task_status="DONE")

        self.client.force_authenticate(user=self.owner)

        self.assertEqual(
            self._titles(self._get(bucket="all", status="IN_PROGRESS")), {"Started"}
        )
        done = self._get(bucket="all", status="DONE")
        self.assertEqual(done["filters"]["status"], [])
        self.assertEqual(self._titles(done), {"Started", "Not started"})

    def test_event_filter_uses_the_leads_event(self):
        event = Event.objects.create(
            workspace=self.workspace, owner=self.owner, name="Expo"
        )
        at_event = self._lead("Expo Lead", self.owner)
        at_event.event = event
        at_event.save(update_fields=["event"])
        elsewhere = self._lead("Other Lead", self.owner)
        self._task(at_event, "Expo follow-up", due_date=self.now)
        self._task(elsewhere, "Other follow-up", due_date=self.now)

        self.client.force_authenticate(user=self.owner)

        self.assertEqual(
            self._titles(self._get(bucket="all", event_id=str(event.id))),
            {"Expo follow-up"},
        )
        # Malformed ids are ignored rather than erroring.
        self.assertEqual(
            self._titles(self._get(bucket="all", event_id="not-a-uuid")),
            {"Expo follow-up", "Other follow-up"},
        )

    def test_search_matches_task_title_and_lead_fields(self):
        acme = self._lead("Alice Acme", self.owner)
        acme.company = "Acme Corp"
        acme.save(update_fields=["company"])
        other = self._lead("Bob Builder", self.owner)
        self._task(acme, "Send deck", due_date=self.now)
        self._task(other, "Book the proposal call", due_date=self.now)
        self._task(other, "Say hello", due_date=self.now)

        self.client.force_authenticate(user=self.owner)

        self.assertEqual(
            self._titles(self._get(bucket="all", q="acme corp")), {"Send deck"}
        )
        self.assertEqual(
            self._titles(self._get(bucket="all", q="PROPOSAL")),
            {"Book the proposal call"},
        )

    def test_search_cannot_reach_leads_assigned_to_others(self):
        mine = self._lead("Mine Lead", self.owner)
        theirs = self._lead("Shared Name", self.teammate)
        self._task(mine, "My task", due_date=self.now)
        self._task(theirs, "Their task", due_date=self.now)

        self.client.force_authenticate(user=self.owner)

        payload = self._get(bucket="all", q="Shared Name")
        self.assertEqual(payload["count"], 0)
