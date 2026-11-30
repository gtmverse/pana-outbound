"""Tests for per-event target ICP helpers."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.events.models.event import Event
from apps.events.services.event_icp import (
    normalize_target_icp,
    resolve_effective_icp,
    target_icp_title_hints,
)
from apps.workspaces.models import Workspace, WorkspaceICPConfig

User = get_user_model()


class EventIcpServiceTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="ICP WS")
        self.user = User.objects.create_user(email="icp@test.com", password="x")
        WorkspaceICPConfig.objects.create(
            workspace=self.workspace,
            target_job_titles=["VP Sales"],
            primary_industry="SaaS",
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            target_icp="HR Director, CHRO; enterprise companies",
        )

    def test_normalize_target_icp(self):
        self.assertEqual(normalize_target_icp("  hello  "), "hello")
        self.assertEqual(normalize_target_icp(None), "")

    def test_title_hints_from_text(self):
        hints = target_icp_title_hints("VP Sales\nHR Director, CHRO")
        self.assertIn("VP Sales", hints)
        self.assertIn("HR Director", hints)
        self.assertIn("CHRO", hints)

    def test_resolve_merges_workspace_and_event(self):
        effective = resolve_effective_icp(self.workspace, event=self.event)
        self.assertTrue(effective.uses_event_override)
        self.assertTrue(effective.uses_workspace_config)
        self.assertIn("VP Sales", effective.target_job_titles)
        self.assertIn("HR Director", effective.target_job_titles)

    def test_resolve_workspace_only_when_event_blank(self):
        self.event.target_icp = ""
        self.event.save(update_fields=["target_icp"])
        effective = resolve_effective_icp(self.workspace, event=self.event)
        self.assertFalse(effective.uses_event_override)
        self.assertEqual(effective.target_job_titles, ["VP Sales"])
