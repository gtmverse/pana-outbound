
from django.core.cache import cache
from django.test import RequestFactory, SimpleTestCase, TestCase
from django.test.utils import override_settings
from rest_framework.test import APIClient

from apps.users.services.signup_handoff import (
    issue_signup_handoff,
    marketing_site_request,
    redeem_signup_handoff,
)

LOC_MEM_CACHE = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "signup-handoff-tests",
    }
}

from apps.onboarding.models import OnboardingSession
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership


class SignupWorkspaceProvisionTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = "/api/v1/users/auth/signup/"

    @override_settings(PUBLIC_SIGNUP_ENABLED=True)
    def test_signup_creates_workspace_and_membership(self):
        response = self.client.post(
            self.url,
            {
                "name": "John Doe",
                "email": "john@acme.com",
                "password": "SecurePass123!",
                "company_name": "Acme Corp",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertIn("active_workspace", response.data)
        self.assertIn("memberships", response.data)
        self.assertEqual(response.data["active_workspace"]["name"], "Acme Corp")
        self.assertEqual(len(response.data["memberships"]), 1)

        user = User.objects.get(email="john@acme.com")
        self.assertEqual(user.metadata.get("company"), "Acme Corp")

        membership = WorkspaceMembership.objects.filter(
            user=user, is_active=True
        ).select_related("workspace").first()
        self.assertIsNotNone(membership)
        self.assertEqual(membership.workspace.name, "Acme Corp")
        self.assertEqual(membership.role, "admin")

        session = OnboardingSession.objects.get(user=user)
        self.assertEqual(session.company_name, "Acme Corp")

        self.assertEqual(Workspace.objects.filter(owner=user).count(), 1)
        self.assertEqual(user.metadata.get("plan_segment"), "team")
        self.assertEqual(
            membership.workspace.metadata.get("plan_segment"), "team"
        )
        self.assertEqual(membership.workspace.plan_segment, "team")

    @override_settings(PUBLIC_SIGNUP_ENABLED=True)
    def test_signup_plan_team_sets_team_segment(self):
        response = self.client.post(
            self.url,
            {
                "name": "Team User",
                "email": "team@acme.com",
                "password": "SecurePass123!",
                "company_name": "Acme Team",
                "plan": "team",
                "plan_segment": "team",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="team@acme.com")
        self.assertEqual(user.metadata.get("plan_segment"), "team")
        ws = Workspace.objects.get(owner=user)
        self.assertEqual(ws.metadata.get("plan_segment"), "team")


@override_settings(PUBLIC_SIGNUP_ENABLED=True, CACHES=LOC_MEM_CACHE)
class SignupHandoffTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.url = "/api/auth/signup/"
        self.redeem_url = "/api/auth/handoff/redeem/"

    def _signup(self, *, origin=None, plan_segment="team", email="ada@analytical.example"):
        body = {
            "name": "Ada Lovelace",
            "email": email,
            "password": "SecurePass123!",
            "company_name": "Analytical Engines",
            "plan_segment": plan_segment,
        }
        if plan_segment == "team":
            body["plan"] = "team"
        headers = {}
        if origin:
            headers["HTTP_ORIGIN"] = origin
        return self.client.post(self.url, body, format="json", **headers)

    def test_app_signup_returns_tokens_and_handoff_code(self):
        response = self._signup(email="ada-app@analytical.example")
        self.assertEqual(response.status_code, 201)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        self.assertTrue(response.data.get("handoff_code"))

    def test_marketing_origin_omits_tokens(self):
        response = self._signup(
            origin="https://pana.space",
            email="ada-site@analytical.example",
        )
        self.assertEqual(response.status_code, 201)
        self.assertNotIn("access", response.data)
        self.assertNotIn("refresh", response.data)
        self.assertTrue(response.data.get("handoff_code"))

    def test_redeem_once(self):
        response = self._signup(
            origin="https://pana.space",
            email="ada-redeem@analytical.example",
        )
        code = response.data["handoff_code"]

        redeemed = self.client.post(
            self.redeem_url,
            {"code": code, "app": "events"},
            format="json",
        )
        self.assertEqual(redeemed.status_code, 200)
        self.assertIn("access", redeemed.data)
        self.assertEqual(redeemed.data["user"]["email"], "ada-redeem@analytical.example")

        again = self.client.post(
            self.redeem_url,
            {"code": code, "app": "events"},
            format="json",
        )
        self.assertEqual(again.status_code, 400)
        self.assertEqual(again.data["code"], "HANDOFF_INVALID")


@override_settings(CACHES=LOC_MEM_CACHE)
class SignupHandoffServiceTests(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def test_code_works_once(self):
        code = issue_signup_handoff(user_id="user-1")
        payload, error = redeem_signup_handoff(code)
        self.assertIsNone(error)
        self.assertEqual(payload["user_id"], "user-1")

        payload, error = redeem_signup_handoff(code)
        self.assertIsNone(payload)
        self.assertEqual(error, "HANDOFF_INVALID")

    def test_unknown_code_is_invalid(self):
        payload, error = redeem_signup_handoff("nope")
        self.assertIsNone(payload)
        self.assertEqual(error, "HANDOFF_INVALID")

    def test_marketing_origin_detection(self):
        factory = RequestFactory()
        website = factory.post("/api/auth/signup/", HTTP_ORIGIN="https://pana.space")
        app = factory.post("/api/auth/signup/", HTTP_ORIGIN="https://app.example.test")
        self.assertTrue(marketing_site_request(website))
        self.assertFalse(marketing_site_request(app))
