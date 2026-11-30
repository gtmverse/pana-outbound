"""Tests for the seed_my_tasks_demo management command.

The command writes demo rows into a real database, so the round trip that
matters most is that --clear takes every seeded row back out and leaves
pre-existing leads and tasks alone.
"""

from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.test import TestCase
from django.utils import timezone

from apps.leads.models import Lead, Person
from apps.tasks.models import Task
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class SeedMyTasksDemoCommandTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="seed@my-tasks.test", password="secret123", name="Seed User"
        )
        self.workspace = Workspace.objects.create(name="Seed WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True
        )

        # Pre-existing real data the command must not touch.
        person = Person.objects.create(
            primary_email="real@example.com", full_name="Real Lead"
        )
        self.real_lead = Lead.objects.create(
            workspace=self.workspace,
            person=person,
            source="manual",
            first_name="Real",
            last_name="Lead",
            display_name="Real Lead",
            assigned_to=self.user,
        )
        self.real_task = Task.objects.create(
            workspace=self.workspace,
            module_type="lead",
            module_id=self.real_lead.id,
            title="Real task",
            status="OPEN",
            due_date=timezone.now(),
        )

    def _run(self, **kwargs):
        out = StringIO()
        call_command(
            "seed_my_tasks_demo",
            email=self.user.email,
            workspace_id=str(self.workspace.id),
            stdout=out,
            **kwargs,
        )
        return out.getvalue()

    def test_seeds_ten_tasks_per_bucket(self):
        self._run(count=10)

        seeded_leads = Lead.objects.filter(raw_payload__demo_seed="my-tasks-demo")
        self.assertEqual(seeded_leads.count(), 10)
        for lead in seeded_leads:
            self.assertEqual(lead.assigned_to_id, self.user.id)
            self.assertEqual(lead.workspace_id, self.workspace.id)

        seeded_tasks = Task.objects.filter(description__endswith="[seed:my-tasks-demo]")
        self.assertEqual(seeded_tasks.count(), 30)

        from apps.dashboard.services.my_tasks_data import build_my_tasks_payload

        payload = build_my_tasks_payload(self.workspace.id, self.user)
        summary = payload["summary"]
        # 10 seeded per bucket, plus the one pre-existing task due today.
        self.assertEqual(summary["current_count"], 11)
        self.assertEqual(summary["upcoming_count"], 10)
        self.assertEqual(summary["pending_count"], 10)
        self.assertEqual(summary["overdue_count"], 10)

    def test_clear_removes_only_seeded_rows(self):
        self._run(count=10)
        self._run(clear=True)

        self.assertEqual(
            Lead.objects.filter(raw_payload__demo_seed="my-tasks-demo").count(), 0
        )
        self.assertEqual(
            Task.objects.filter(description__endswith="[seed:my-tasks-demo]").count(), 0
        )
        # Real rows survive untouched.
        self.assertTrue(Lead.objects.filter(id=self.real_lead.id).exists())
        self.assertTrue(Task.objects.filter(id=self.real_task.id).exists())

    def test_reseeding_after_clear_is_stable(self):
        self._run(count=10)
        self._run(clear=True)
        self._run(count=10)

        self.assertEqual(
            Lead.objects.filter(raw_payload__demo_seed="my-tasks-demo").count(), 10
        )
        self.assertEqual(
            Task.objects.filter(description__endswith="[seed:my-tasks-demo]").count(), 30
        )

    def test_rejects_unknown_email(self):
        with self.assertRaises(CommandError):
            call_command("seed_my_tasks_demo", email="nobody@nowhere.test")

    def test_rejects_workspace_the_user_is_not_in(self):
        other = Workspace.objects.create(name="Not Mine")
        with self.assertRaises(CommandError):
            call_command(
                "seed_my_tasks_demo",
                email=self.user.email,
                workspace_id=str(other.id),
            )
