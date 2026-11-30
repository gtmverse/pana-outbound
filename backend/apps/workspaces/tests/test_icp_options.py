"""ICP dropdown options: one table for every dropdown, get-or-create, search."""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.users.models import User
from apps.workspaces.models import (
    Workspace,
    WorkspaceICPOption,
    WorkspaceMembership,
)
from apps.workspaces.services.icp_options import (
    register_values,
    seed_system_options,
)


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class IcpOptionsApiTests(TestCase):
    def setUp(self):
        seed_system_options()
        self.client = APIClient()
        self.admin = User.objects.create_user(
            email="admin@opts.com", password="SecurePass123!", name="Admin"
        )
        self.viewer = User.objects.create_user(
            email="viewer@opts.com", password="SecurePass123!", name="Viewer"
        )
        self.workspace = Workspace.objects.create(name="Opts Co", owner=self.admin)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.admin, role="admin", is_active=True
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.viewer, role="viewer", is_active=True
        )
        self.base = f"/api/v1/workspaces/{self.workspace.id}"
        self.url = f"{self.base}/icp-options/"
        self.client.force_authenticate(user=self.admin)

    def _values(self, option_type, **params):
        res = self.client.get(self.url, {"type": option_type, **params})
        self.assertEqual(res.status_code, 200, res.data)
        return [o["value"] for o in res.data]

    def test_seed_is_idempotent(self):
        self.assertEqual(seed_system_options(), 0)
        self.assertEqual(
            WorkspaceICPOption.objects.filter(workspace__isnull=True, type="industry").count(),
            10,
        )

    def test_lists_system_defaults_in_order(self):
        values = self._values("seniority")
        self.assertEqual(values[:3], ["Owner", "Founder", "C-level"])

    def test_range_presets_carry_bounds(self):
        res = self.client.get(self.url, {"type": "company_size"})
        first = res.data[0]
        self.assertEqual(first["value"], "1–10")
        self.assertEqual(first["metadata"], {"min": 1, "max": 10})
        self.assertTrue(first["is_system"])

    def test_grouped_listing(self):
        res = self.client.get(self.url, {"types": "industry,gender"})
        self.assertEqual(set(res.data), {"industry", "gender"})
        self.assertIn("Woman", [o["value"] for o in res.data["gender"]])

    def test_unknown_type_rejected(self):
        self.assertEqual(self.client.get(self.url, {"type": "nope"}).status_code, 400)
        res = self.client.post(self.url, {"type": "nope", "value": "x"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_create_new_value_then_reuse(self):
        res = self.client.post(self.url, {"type": "industry", "value": "  Fin   Tech "}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertTrue(res.data["created"])
        self.assertEqual(res.data["value"], "Fin Tech")
        self.assertFalse(res.data["is_system"])

        again = self.client.post(self.url, {"type": "industry", "value": "fin tech"}, format="json")
        self.assertEqual(again.status_code, 200)
        self.assertFalse(again.data["created"])
        self.assertEqual(again.data["id"], res.data["id"])
        self.assertEqual(
            WorkspaceICPOption.objects.filter(type="industry", normalized_value="fin tech").count(),
            1,
        )
        self.assertIn("Fin Tech", self._values("industry"))

    def test_existing_system_value_is_reused_not_duplicated(self):
        res = self.client.post(
            self.url, {"type": "industry", "value": "managed it SERVICES"}, format="json"
        )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["is_system"])
        self.assertEqual(res.data["value"], "Managed IT services")
        self.assertFalse(
            WorkspaceICPOption.objects.filter(workspace=self.workspace).exists()
        )

    def test_same_value_in_different_types_stays_separate(self):
        self.client.post(self.url, {"type": "keyword", "value": "Security"}, format="json")
        self.assertIn("Security", self._values("keyword"))
        self.assertIn("Security", self._values("function"))  # system function value
        self.assertEqual(WorkspaceICPOption.objects.filter(normalized_value="security").count(), 2)

    def test_values_are_private_to_the_workspace(self):
        self.client.post(self.url, {"type": "technology", "value": "Secret CRM"}, format="json")
        other_owner = User.objects.create_user(
            email="other@opts.com", password="SecurePass123!", name="Other"
        )
        other = Workspace.objects.create(name="Other Co", owner=other_owner)
        WorkspaceMembership.objects.create(
            workspace=other, user=other_owner, role="admin", is_active=True
        )
        self.client.force_authenticate(user=other_owner)
        res = self.client.get(f"/api/v1/workspaces/{other.id}/icp-options/", {"type": "technology"})
        self.assertNotIn("Secret CRM", [o["value"] for o in res.data])

    def test_search_ranks_prefix_matches_first(self):
        self.client.post(self.url, {"type": "industry", "value": "Retail banking"}, format="json")
        values = self._values("industry", q="retail")
        self.assertEqual(values[:2], ["Retail", "Retail banking"])
        self.assertNotIn("Healthcare", values)

    def test_domain_values_are_normalized_and_validated(self):
        res = self.client.post(
            self.url, {"type": "domain", "value": "https://www.Example.com/about"}, format="json"
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["value"], "example.com")
        bad = self.client.post(self.url, {"type": "domain", "value": "not a domain"}, format="json")
        self.assertEqual(bad.status_code, 400)

    def test_range_presets_cannot_be_created(self):
        res = self.client.post(self.url, {"type": "company_size", "value": "9-99"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_blank_value_rejected(self):
        res = self.client.post(self.url, {"type": "industry", "value": "   "}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_viewer_can_read_but_not_create(self):
        self.client.force_authenticate(user=self.viewer)
        self.assertEqual(self.client.get(self.url, {"type": "industry"}).status_code, 200)
        res = self.client.post(self.url, {"type": "industry", "value": "Fintech"}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_delete_workspace_value_but_not_system(self):
        created = self.client.post(
            self.url, {"type": "job_title", "value": "Head of Events"}, format="json"
        ).data
        res = self.client.delete(f"{self.url}{created['id']}/")
        self.assertEqual(res.status_code, 204)
        self.assertNotIn("Head of Events", self._values("job_title"))

        system = WorkspaceICPOption.objects.filter(workspace__isnull=True).first()
        res = self.client.delete(f"{self.url}{system.id}/")
        self.assertEqual(res.status_code, 400)

    def test_saving_profile_registers_typed_values(self):
        default_id = self.client.get(f"{self.base}/icp-profiles/").data[0]["id"]
        res = self.client.patch(
            f"{self.base}/icp-profiles/{default_id}/",
            {
                "industries": ["Cybersecurity", "Space tech"],
                "excluded_industries": ["space TECH"],
                "job_titles": ["Chief Events Officer"],
                "excluded_domains": ["rival.io"],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)
        mine = WorkspaceICPOption.objects.filter(workspace=self.workspace)
        self.assertEqual(
            sorted(mine.values_list("type", "value")),
            [
                ("domain", "rival.io"),
                ("industry", "Space tech"),
                ("job_title", "Chief Events Officer"),
            ],
        )

    def test_saving_company_profile_registers_values(self):
        res = self.client.patch(
            f"{self.base}/company-profile/",
            {"name": "Opts Co", "industry": "Agritech", "hq_country": "India"},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn("Agritech", self._values("industry"))
        # India is a system location, so no workspace copy is made.
        self.assertFalse(
            WorkspaceICPOption.objects.filter(workspace=self.workspace, type="location").exists()
        )

    def test_migration_backfills_existing_profile_values(self):
        import importlib

        from django.apps import apps as django_apps

        from apps.workspaces.models import WorkspaceCompanyProfile, WorkspaceICPProfile

        WorkspaceICPProfile.objects.create(
            workspace=self.workspace,
            name="Legacy",
            industries=["Cybersecurity", "Quantum computing"],
            technologies=["HubSpot", "hubspot"],
            excluded_domains=["old.example.com"],
        )
        WorkspaceCompanyProfile.objects.create(
            workspace=self.workspace, name="Opts Co", industry="Biotech"
        )
        migration = importlib.import_module("apps.workspaces.migrations.0031_seed_icp_options")
        migration.seed_and_backfill(django_apps, None)
        migration.seed_and_backfill(django_apps, None)  # safe to re-run

        mine = WorkspaceICPOption.objects.filter(workspace=self.workspace)
        self.assertEqual(
            sorted(mine.values_list("type", "value")),
            [
                ("domain", "old.example.com"),
                ("industry", "Biotech"),
                ("industry", "Quantum computing"),
                ("technology", "HubSpot"),
            ],
        )

    def test_register_values_skips_invalid_and_duplicates(self):
        created = register_values(
            self.workspace.id,
            [
                ("industry", "Agritech"),
                ("industry", "AGRITECH"),
                ("industry", ""),
                ("domain", "bad domain"),
                ("company_size", "9-99"),
            ],
        )
        self.assertEqual(created, 1)
        self.assertEqual(register_values(self.workspace.id, [("industry", "agritech")]), 0)
