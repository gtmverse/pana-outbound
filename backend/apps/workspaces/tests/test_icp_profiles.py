"""Account-level ICP profiles, company profile and competitors API."""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.users.models import User
from apps.workspaces.models import (
    Workspace,
    WorkspaceICPConfig,
    WorkspaceICPProfile,
    WorkspaceMembership,
)
from apps.workspaces.services.icp_profiles import normalize_domain


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class IcpProfilesApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            email="admin@icp.com", password="SecurePass123!", name="Admin"
        )
        self.viewer = User.objects.create_user(
            email="viewer@icp.com", password="SecurePass123!", name="Viewer"
        )
        self.workspace = Workspace.objects.create(name="ICP Co", owner=self.admin)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.admin, role="admin", is_active=True
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.viewer, role="viewer", is_active=True
        )
        self.base = f"/api/v1/workspaces/{self.workspace.id}"
        self.client.force_authenticate(user=self.admin)

    def test_list_seeds_default_from_legacy_config(self):
        WorkspaceICPConfig.objects.create(
            workspace=self.workspace,
            primary_industry="SaaS",
            target_industry_verticals=["FinTech"],
            target_job_titles=["VP Sales"],
            company_size_range={"min": 50, "max": 500},
        )
        res = self.client.get(f"{self.base}/icp-profiles/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data), 1)
        profile = res.data[0]
        self.assertTrue(profile["is_default"])
        self.assertEqual(profile["industries"], ["SaaS", "FinTech"])
        self.assertEqual(profile["job_titles"], ["VP Sales"])
        self.assertEqual(profile["employees_min"], 50)

    def test_default_profile_save_mirrors_legacy_config(self):
        default_id = self.client.get(f"{self.base}/icp-profiles/").data[0]["id"]
        res = self.client.patch(
            f"{self.base}/icp-profiles/{default_id}/",
            {"industries": ["Cybersecurity"], "job_titles": ["CISO"], "employees_max": 900},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)
        config = WorkspaceICPConfig.objects.get(workspace=self.workspace)
        self.assertEqual(config.primary_industry, "Cybersecurity")
        self.assertEqual(config.target_job_titles, ["CISO"])
        self.assertEqual(config.company_size_range, {"max": 900})

    def test_create_set_default_and_delete_promotes(self):
        first_id = self.client.get(f"{self.base}/icp-profiles/").data[0]["id"]
        res = self.client.post(
            f"{self.base}/icp-profiles/",
            {"name": "Enterprise", "job_titles": ["CIO"]},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertFalse(res.data["is_default"])
        second_id = res.data["id"]

        res = self.client.post(f"{self.base}/icp-profiles/{second_id}/set-default/")
        self.assertTrue(res.data["is_default"])
        self.assertFalse(WorkspaceICPProfile.objects.get(id=first_id).is_default)
        self.assertEqual(
            WorkspaceICPConfig.objects.get(workspace=self.workspace).target_job_titles,
            ["CIO"],
        )

        res = self.client.delete(f"{self.base}/icp-profiles/{second_id}/")
        self.assertEqual(res.status_code, 204)
        self.assertTrue(WorkspaceICPProfile.objects.get(id=first_id).is_default)

        res = self.client.delete(f"{self.base}/icp-profiles/{first_id}/")
        self.assertEqual(res.status_code, 400)

    def test_validation_rejects_inverted_ranges_and_bad_domains(self):
        res = self.client.post(
            f"{self.base}/icp-profiles/",
            {"name": "Bad", "age_min": 50, "age_max": 30},
            format="json",
        )
        self.assertEqual(res.status_code, 400)
        res = self.client.post(
            f"{self.base}/icp-profiles/",
            {"name": "Bad", "excluded_domains": ["not a domain"]},
            format="json",
        )
        self.assertEqual(res.status_code, 400)

    def test_viewer_can_read_but_not_write(self):
        self.client.force_authenticate(user=self.viewer)
        self.assertEqual(self.client.get(f"{self.base}/icp-profiles/").status_code, 200)
        res = self.client.post(
            f"{self.base}/icp-profiles/", {"name": "Nope"}, format="json"
        )
        self.assertEqual(res.status_code, 403)

    def test_competitor_domains_are_normalized_and_unique(self):
        res = self.client.post(
            f"{self.base}/competitors/",
            {
                "name": "Rival",
                "domain": "https://www.rival.com/pricing",
                "additional_domains": ["rival.io", "rival.com"],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["domain"], "rival.com")
        self.assertEqual(res.data["additional_domains"], ["rival.io"])

        res = self.client.post(
            f"{self.base}/competitors/",
            {"name": "Dup", "domain": "rival.io"},
            format="json",
        )
        self.assertEqual(res.status_code, 400)

    def test_company_profile_defaults_from_workspace(self):
        res = self.client.get(f"{self.base}/company-profile/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["name"], "ICP Co")
        res = self.client.patch(
            f"{self.base}/company-profile/",
            {"website": "pana.events", "products": "Event ROI"},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["products"], "Event ROI")


class NormalizeDomainTests(TestCase):
    def test_normalize(self):
        self.assertEqual(normalize_domain("https://www.Example.com/x"), "example.com")
        self.assertEqual(normalize_domain("sub.example.co.uk"), "sub.example.co.uk")
        self.assertEqual(normalize_domain("nope"), "")
        self.assertEqual(normalize_domain(""), "")


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class IcpProfileValidationAndSyncTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            email="sync@icp.com", password="SecurePass123!", name="Admin"
        )
        self.workspace = Workspace.objects.create(name="Sync Co", owner=self.admin)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.admin, role="admin", is_active=True
        )
        self.base = f"/api/v1/workspaces/{self.workspace.id}"
        self.client.force_authenticate(user=self.admin)
        self.default_id = self.client.get(f"{self.base}/icp-profiles/").data[0]["id"]

    def test_names_are_unique_per_workspace_case_insensitive(self):
        res = self.client.post(
            f"{self.base}/icp-profiles/", {"name": "default icp"}, format="json"
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("name", res.data)

        res = self.client.post(
            f"{self.base}/icp-profiles/", {"name": "Enterprise"}, format="json"
        )
        self.assertEqual(res.status_code, 201, res.data)
        res = self.client.patch(
            f"{self.base}/icp-profiles/{res.data['id']}/",
            {"name": "Default ICP"},
            format="json",
        )
        self.assertEqual(res.status_code, 400)

        # Re-saving a profile under its own name (any case) is fine.
        res = self.client.patch(
            f"{self.base}/icp-profiles/{self.default_id}/",
            {"name": "DEFAULT ICP"},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)

        # Another workspace may reuse the name.
        other = Workspace.objects.create(name="Other", owner=self.admin)
        WorkspaceMembership.objects.create(
            workspace=other, user=self.admin, role="admin", is_active=True
        )
        res = self.client.post(
            f"/api/v1/workspaces/{other.id}/icp-profiles/",
            {"name": "Enterprise"},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)

    def test_negative_revenue_rejected(self):
        res = self.client.patch(
            f"{self.base}/icp-profiles/{self.default_id}/",
            {"revenue_min_musd": -5},
            format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("revenue_min_musd", res.data)

    def test_event_preferences_save_does_not_touch_profile(self):
        self.client.patch(
            f"{self.base}/icp-profiles/{self.default_id}/",
            {"industries": ["SaaS"], "job_titles": ["CMO"]},
            format="json",
        )
        before = WorkspaceICPProfile.objects.get(id=self.default_id).updated_at
        res = self.client.patch(
            f"{self.base}/icp-config/",
            {"annual_event_budget": "50000", "preferred_regions": ["Europe"]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)
        profile = WorkspaceICPProfile.objects.get(id=self.default_id)
        self.assertEqual(profile.updated_at, before)
        self.assertEqual(profile.industries, ["SaaS"])

    def test_legacy_icp_edit_still_reaches_default_profile(self):
        res = self.client.patch(
            f"{self.base}/icp-config/",
            {"target_job_titles": ["Head of Events"]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)
        profile = WorkspaceICPProfile.objects.get(id=self.default_id)
        self.assertEqual(profile.job_titles, ["Head of Events"])
