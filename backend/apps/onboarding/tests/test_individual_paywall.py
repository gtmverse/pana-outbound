"""Individual onboarding cannot complete without an active subscription."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.onboarding.models import OnboardingSession
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(OLAI_FREE_PLAN_ENABLED=False)
class IndividualOnboardingPaywallTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="indiv@test.com",
            password="secret123",
            name="Indiv User",
            metadata={"plan_segment": "individual"},
        )
        self.workspace = Workspace.objects.create(
            name="Indiv WS",
            plan_segment="individual",
            metadata={"plan_segment": "individual"},
            subscription_status="",
            owner=self.user,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        OnboardingSession.objects.create(user=self.user, company_name="Indiv Co")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_complete_blocked_without_subscription(self):
        resp = self.client.post(
            "/api/v1/onboarding/",
            {
                "complete": True,
                "company": {"name": "Indiv Co"},
                "profile": {
                    "full_name": "Indiv User",
                    "job_title": "Rep",
                },
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 402)
        self.user.refresh_from_db()
        session = OnboardingSession.objects.get(user=self.user)
        self.assertFalse(session.is_completed)

    def test_complete_allowed_with_active_subscription(self):
        self.workspace.subscription_status = "active"
        self.workspace.save(update_fields=["subscription_status"])
        resp = self.client.post(
            "/api/v1/onboarding/",
            {
                "complete": True,
                "company": {"name": "Indiv Co"},
                "profile": {
                    "full_name": "Indiv User",
                    "job_title": "Rep",
                },
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        session = OnboardingSession.objects.get(user=self.user)
        self.assertTrue(session.is_completed)

    @override_settings(OLAI_FREE_PLAN_ENABLED=True)
    def test_free_plan_completes_without_subscription(self):
        resp = self.client.post(
            "/api/v1/onboarding/",
            {
                "complete": True,
                "company": {"name": "Indiv Co"},
                "profile": {
                    "full_name": "Indiv User",
                    "job_title": "Rep",
                },
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(resp.data["individual_requires_subscription"])
        session = OnboardingSession.objects.get(user=self.user)
        self.assertTrue(session.is_completed)

    def test_team_complete_without_subscription(self):
        self.user.metadata = {"plan_segment": "team"}
        self.user.save(update_fields=["metadata"])
        self.workspace.plan_segment = "team"
        self.workspace.subscription_status = ""
        self.workspace.save(update_fields=["plan_segment", "subscription_status"])
        resp = self.client.post(
            "/api/v1/onboarding/",
            {
                "complete": True,
                "company": {"name": "Team Co"},
                "profile": {
                    "full_name": "Team User",
                    "job_title": "PM",
                },
                "icp": {"target_roles": ["Buyer"], "target_company_sizes": ["SMB"]},
                "goals": {"primary_goals": ["Leads"]},
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        session = OnboardingSession.objects.get(user=self.user)
        self.assertTrue(session.is_completed)
