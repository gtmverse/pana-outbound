"""Events pick an account-level ICP profile; scoring follows it."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.events.services.event_icp import resolve_effective_icp
from apps.leads.services.lead_scoring import ScoringContext, compute_icp_match_score
from apps.workspaces.models import (
    Workspace,
    WorkspaceICPConfig,
    WorkspaceICPProfile,
    WorkspaceMembership,
)

User = get_user_model()


class EventIcpProfileResolutionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="icp-ev@test.com", password="x")
        self.workspace = Workspace.objects.create(name="ICP Events")
        WorkspaceICPConfig.objects.create(
            workspace=self.workspace,
            target_job_titles=["Legacy Title"],
            preferred_regions=["Germany"],
        )
        self.default = WorkspaceICPProfile.objects.create(
            workspace=self.workspace,
            is_default=True,
            name="Default ICP",
            industries=["Cybersecurity"],
            job_titles=["CISO"],
        )
        self.enterprise = WorkspaceICPProfile.objects.create(
            workspace=self.workspace,
            name="Enterprise",
            industries=["Financial services"],
            company_types=["Bank"],
            job_titles=["CIO"],
            functions=["IT"],
            seniority=["VP", "C-level"],
            operating_markets=["United States"],
            technologies=["Salesforce"],
            employees_min=1001,
            revenue_min_musd=50,
        )
        self.event = Event.objects.create(
            workspace=self.workspace, name="Summit", owner=self.user
        )

    def test_event_without_profile_uses_workspace_default(self):
        effective = resolve_effective_icp(self.workspace, event=self.event)
        self.assertEqual(effective.icp_profile_id, str(self.default.id))
        self.assertEqual(effective.target_job_titles, ["CISO"])
        self.assertEqual(effective.target_industry_verticals, ["Cybersecurity"])

    def test_event_profile_overrides_default_and_merges_event_notes(self):
        self.event.icp_profile = self.enterprise
        self.event.target_icp = "Heads of Treasury"
        self.event.save()
        effective = resolve_effective_icp(self.workspace, event=self.event)
        self.assertEqual(effective.icp_profile_name, "Enterprise")
        self.assertEqual(effective.target_job_titles, ["Heads of Treasury", "CIO"])
        self.assertEqual(effective.company_size_range, {"min": 1001})
        self.assertEqual(effective.revenue_range_musd, {"min": 50.0})
        self.assertEqual(effective.target_locations, ["United States"])
        self.assertTrue(effective.uses_event_override)

    def test_falls_back_to_legacy_config_without_profiles(self):
        WorkspaceICPProfile.objects.filter(workspace=self.workspace).delete()
        self.event.refresh_from_db()
        effective = resolve_effective_icp(self.workspace, event=self.event)
        self.assertTrue(effective.uses_workspace_config)
        self.assertEqual(effective.icp_profile_id, "")
        self.assertEqual(effective.target_job_titles, ["Legacy Title"])

    def test_deleting_profile_falls_back_to_default(self):
        self.event.icp_profile = self.enterprise
        self.event.save()
        self.enterprise.delete()
        self.event.refresh_from_db()
        self.assertIsNone(self.event.icp_profile_id)
        effective = resolve_effective_icp(self.workspace, event=self.event)
        self.assertEqual(effective.icp_profile_id, str(self.default.id))

    def test_scoring_uses_profile_people_and_company_criteria(self):
        self.event.icp_profile = self.enterprise
        self.event.save()
        ctx = ScoringContext(
            job_title="VP Infrastructure",
            company="Northwind Bank",
            industry="Banking",
            employee_count=4000,
            annual_revenue="50m_plus",
            country="United States",
            department="IT",
            tech_stack="Salesforce, Slack",
            preferred_regions=["Germany"],
        )
        _, breakdown = compute_icp_match_score(
            ctx, workspace=self.workspace, event=self.event
        )
        self.assertEqual(breakdown["icp_profile_name"], "Enterprise")
        self.assertTrue(breakdown["industry"]["matched"])  # company type "Bank"
        self.assertTrue(breakdown["company_size"]["matched"])
        # ICP target locations win over event-preference regions.
        self.assertTrue(breakdown["geography"]["matched"])
        self.assertTrue(breakdown["department"]["matched"])
        self.assertTrue(breakdown["decision_role"]["target_seniority_matched"])
        self.assertEqual(breakdown["decision_role"]["score"], 10)
        self.assertTrue(breakdown["revenue"]["matched"])
        self.assertTrue(breakdown["tech_stack"]["matched"])

    def test_scoring_rejects_out_of_range_revenue_and_other_tech(self):
        self.event.icp_profile = self.enterprise
        self.event.save()
        ctx = ScoringContext(
            job_title="Manager",
            annual_revenue="1m_10m",
            tech_stack="HubSpot",
            country="Germany",
        )
        _, breakdown = compute_icp_match_score(
            ctx, workspace=self.workspace, event=self.event
        )
        self.assertFalse(breakdown["revenue"]["matched"])
        self.assertFalse(breakdown["tech_stack"]["matched"])
        self.assertFalse(breakdown["geography"]["matched"])
        self.assertFalse(breakdown["decision_role"]["target_seniority_matched"])

    def test_seniority_short_keywords_match_whole_words(self):
        self.event.icp_profile = self.enterprise
        self.event.save()
        # "associate" contains "cio" and "mvp" contains "vp", but neither is the word.
        ctx = ScoringContext(job_title="Associate, MVP Program")
        _, breakdown = compute_icp_match_score(
            ctx, workspace=self.workspace, event=self.event
        )
        self.assertFalse(breakdown["decision_role"]["target_seniority_matched"])

    def test_empty_profile_scores_as_not_configured(self):
        blank = WorkspaceICPProfile.objects.create(workspace=self.workspace, name="Blank")
        self.event.icp_profile = blank
        self.event.save()
        score, breakdown = compute_icp_match_score(
            ScoringContext(job_title="CISO"), workspace=self.workspace, event=self.event
        )
        self.assertEqual((score, breakdown), (50, {"reason": "no_icp_configured"}))

    def test_empty_profile_locations_fall_back_to_event_preferences(self):
        ctx = ScoringContext(country="Germany", preferred_regions=["Germany"])
        _, breakdown = compute_icp_match_score(
            ctx, workspace=self.workspace, event=self.event
        )
        self.assertTrue(breakdown["geography"]["matched"])


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class EventIcpProfileApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="icp-api@test.com", password="x")
        self.workspace = Workspace.objects.create(name="ICP API", owner=self.user)
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="admin", is_active=True
        )
        self.other_workspace = Workspace.objects.create(name="Elsewhere")
        self.profile = WorkspaceICPProfile.objects.create(
            workspace=self.workspace, name="Mid-market MSPs"
        )
        self.foreign = WorkspaceICPProfile.objects.create(
            workspace=self.other_workspace, name="Not yours"
        )
        self.event = Event.objects.create(
            workspace=self.workspace, name="Expo", owner=self.user
        )
        self.url = f"/api/v1/{self.workspace.id}/events/{self.event.id}/"
        self.client.force_authenticate(user=self.user)

    def test_patch_sets_and_clears_icp_profile(self):
        res = self.client.patch(
            self.url, {"icp_profile": str(self.profile.id)}, format="json"
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(str(res.data["icp_profile"]), str(self.profile.id))
        self.event.refresh_from_db()
        self.assertEqual(self.event.icp_profile_id, self.profile.id)

        res = self.client.patch(self.url, {"icp_profile": None}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.event.refresh_from_db()
        self.assertIsNone(self.event.icp_profile_id)

    def test_rejects_profile_from_another_workspace(self):
        res = self.client.patch(
            self.url, {"icp_profile": str(self.foreign.id)}, format="json"
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("icp_profile", res.data)
        self.event.refresh_from_db()
        self.assertIsNone(self.event.icp_profile_id)
