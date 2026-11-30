"""Discover ranks and searches for the ICP profile picked beside the prompt."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
from apps.events.services.discovery_jobs import (
    create_discovery_job,
    discovery_cache_key,
    execute_discovery_job,
)
from apps.events.services.event_discovery import run_prompt_discovery_for_workspace
from apps.workspaces.models import (
    Workspace,
    WorkspaceICPConfig,
    WorkspaceICPProfile,
    WorkspaceMembership,
)
from apps.workspaces.services.icp_profiles import discovery_icp_config

User = get_user_model()
LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


@override_settings(CACHES=LOCMEM, DISCOVER_INTENT_USE_LLM=False, PLAN_ENFORCEMENT_MODE="off")
class DiscoverIcpProfileTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="disc-icp@test.com", password="x")
        self.workspace = Workspace.objects.create(name="Discover ICP", owner=self.user)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="admin", is_active=True
        )
        self.config = WorkspaceICPConfig.objects.create(
            workspace=self.workspace,
            primary_industry="SaaS",
            target_industry_verticals=["SaaS"],
            target_job_titles=["VP Sales"],
            preferred_regions=["Europe"],
            annual_event_budget=50000,
        )
        self.default = WorkspaceICPProfile.objects.create(
            workspace=self.workspace,
            is_default=True,
            name="Default ICP",
            industries=["SaaS"],
            job_titles=["VP Sales"],
        )
        self.healthcare = WorkspaceICPProfile.objects.create(
            workspace=self.workspace,
            name="Healthcare",
            industries=["Healthcare", "MedTech"],
            job_titles=["CMIO"],
            employees_min=500,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_icp_config_overlays_profile_on_event_preferences(self):
        self.assertEqual(discovery_icp_config(self.workspace.id).pk, self.config.pk)
        self.assertEqual(
            discovery_icp_config(self.workspace.id, self.default).pk, self.config.pk
        )

        view = discovery_icp_config(self.workspace.id, self.healthcare)
        self.assertEqual(view.primary_industry, "Healthcare")
        self.assertEqual(view.target_industry_verticals, ["Healthcare", "MedTech"])
        self.assertEqual(view.target_job_titles, ["CMIO"])
        self.assertEqual(view.company_size_range, {"min": 500})
        # Event preferences stay the workspace's own.
        self.assertEqual(view.preferred_regions, ["Europe"])
        self.assertEqual(view.annual_event_budget, 50000)
        # The stored config is untouched.
        self.config.refresh_from_db()
        self.assertEqual(self.config.target_job_titles, ["VP Sales"])

    def test_profile_without_workspace_config(self):
        self.config.delete()
        view = discovery_icp_config(self.workspace.id, self.healthcare)
        self.assertEqual(view.target_job_titles, ["CMIO"])
        self.assertFalse(WorkspaceICPConfig.objects.filter(workspace=self.workspace).exists())

    @patch("apps.events.services.event_discovery.upsert_discovered_events", return_value=({"created": 0, "updated": 0}, []))
    @patch("apps.events.services.event_discovery.fetch_discovery_candidates", return_value=([], "test"))
    def test_prompt_discovery_searches_for_chosen_profile(self, fetch, _upsert):
        run_prompt_discovery_for_workspace(
            self.workspace.id, "health events", auto_submit=False, icp_profile=self.healthcare
        )
        icp = fetch.call_args.args[1]
        self.assertEqual(icp.target_job_titles, ["CMIO"])

        run_prompt_discovery_for_workspace(self.workspace.id, "health events", auto_submit=False)
        self.assertEqual(fetch.call_args.args[1].target_job_titles, ["VP Sales"])

    def test_jobs_are_reused_per_profile(self):
        with patch("apps.events.tasks.run_discovery_search_job.delay"):
            with self.captureOnCommitCallbacks(execute=True):
                plain = create_discovery_job(
                    workspace_id=self.workspace.id, user=None, prompt="health events"
                )
                health = create_discovery_job(
                    workspace_id=self.workspace.id,
                    user=None,
                    prompt="health events",
                    icp_profile=self.healthcare,
                )
                again = create_discovery_job(
                    workspace_id=self.workspace.id,
                    user=None,
                    prompt="Health  events",
                    icp_profile=self.healthcare,
                )
        self.assertNotEqual(plain.id, health.id)
        self.assertEqual(health.id, again.id)
        self.assertIsNone(plain.icp_profile_id)
        self.assertEqual(health.icp_profile_id, self.healthcare.id)
        self.assertNotEqual(
            discovery_cache_key("health events", self.workspace.id),
            discovery_cache_key("health events", self.workspace.id, self.healthcare.id),
        )

    @patch("apps.events.tasks.auto_submit_discovered_to_directory_task.delay")
    @patch("apps.events.services.event_discovery.run_prompt_discovery_for_workspace")
    def test_job_runs_with_its_profile(self, run, _delay):
        run.return_value = {"matched_ids": [], "provider": "test", "created": 0, "updated": 0}
        job = DiscoveryJob.objects.create(
            workspace=self.workspace,
            prompt="health events",
            icp_profile=self.healthcare,
            status=DiscoveryJobStatus.QUEUED,
            force=True,
        )
        execute_discovery_job(job.id)
        self.assertEqual(run.call_args.kwargs["icp_profile"], self.healthcare)

    def test_recommend_rejects_foreign_or_malformed_profile(self):
        other = Workspace.objects.create(name="Other")
        foreign = WorkspaceICPProfile.objects.create(workspace=other, name="Theirs")
        url = f"/api/v1/{self.workspace.id}/events/directory/recommend/"
        for bad in (str(foreign.id), "not-a-uuid"):
            res = self.client.get(url, {"icp_profile": bad})
            self.assertEqual(res.status_code, 400, bad)
            self.assertIn("icp_profile", res.data)

    @patch("apps.events.api.directory_views.recommend_directory_for_workspace", return_value=[])
    def test_recommend_passes_profile(self, recommend):
        url = f"/api/v1/{self.workspace.id}/events/directory/recommend/"
        res = self.client.get(url, {"icp_profile": str(self.healthcare.id)})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(recommend.call_args.kwargs["icp_profile"], self.healthcare)

    def test_search_rejects_foreign_profile(self):
        other = Workspace.objects.create(name="Other")
        foreign = WorkspaceICPProfile.objects.create(workspace=other, name="Theirs")
        res = self.client.post(
            f"/api/v1/{self.workspace.id}/events/discovered/search/",
            {"prompt": "health events", "icp_profile": str(foreign.id)},
            format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.assertFalse(DiscoveryJob.objects.filter(workspace=self.workspace).exists())
