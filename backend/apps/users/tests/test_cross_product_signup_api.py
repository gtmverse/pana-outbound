"""API run of the Olai / Events signup and login cases."""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.onboarding.models import OnboardingSession
from apps.users.models import User
from apps.workspaces.models import Workspace

PASSWORD = "SecurePass123!"
SIGNUP = "/api/v1/users/auth/signup/"
LOGIN = "/api/v1/users/auth/login/"
ELIGIBILITY = "/api/v1/users/auth/signup/eligibility/"


@override_settings(PUBLIC_SIGNUP_ENABLED=True)
class CrossProductSignupApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def _signup(self, **extra):
        payload = {
            "name": extra.pop("name", "Test User"),
            "email": extra.pop("email"),
            "password": PASSWORD,
            "company_name": extra.pop("company_name", ""),
        }
        payload.update(extra)
        return self.client.post(SIGNUP, payload, format="json")

    def _login(self, email, password=PASSWORD, **extra):
        payload = {"email": email, "password": password}
        payload.update(extra)
        return self.client.post(LOGIN, payload, format="json")

    def _finish_onboarding(self, email):
        user = User.objects.get(email=email)
        OnboardingSession.objects.filter(user=user).update(is_completed=True)
        return user

    def test_use_cases(self):
        events = self._signup(
            name="Arun",
            email="arun@crossproduct.example",
            company_name="Cross Product",
            plan="team",
            plan_segment="team",
        )
        self.assertEqual(events.status_code, 201, events.data)

        # Olai account created before the Events owner finishes onboarding.
        coworker = self._signup(
            name="Yash",
            email="yash@crossproduct.example",
            plan_segment="individual",
        )
        self.assertEqual(coworker.status_code, 201, coworker.data)

        self._finish_onboarding("arun@crossproduct.example")
        self.assertEqual(
            Workspace.objects.get(owner__email="arun@crossproduct.example").domain,
            "crossproduct.example",
        )

        # Case 1: Events email signs up for Olai. Website sends plan_segment only.
        olai_attempt = self._signup(
            name="Arun",
            email="arun@crossproduct.example",
            plan_segment="individual",
        )
        self.assertEqual(olai_attempt.status_code, 409, olai_attempt.data)
        self.assertEqual(olai_attempt.data["code"], "ACCOUNT_ON_EVENTS")
        self.assertEqual(olai_attempt.data["name"], "Arun")

        # New email on a domain that already has Events cannot sign up for Olai.
        blocked_olai = self._signup(
            name="New Hire",
            email="new@crossproduct.example",
            plan_segment="individual",
        )
        self.assertEqual(blocked_olai.status_code, 409, blocked_olai.data)
        self.assertEqual(blocked_olai.data["code"], "DOMAIN_CLAIMED")
        self.assertEqual(blocked_olai.data["workspace_name"], "Cross Product")

        # Case 3: that Olai account tries Events, and the domain already has Events.
        request_access = self._signup(
            name="Yash",
            email="yash@crossproduct.example",
            company_name="Cross Product",
            plan="team",
            plan_segment="team",
        )
        self.assertEqual(request_access.status_code, 409, request_access.data)
        self.assertEqual(request_access.data["code"], "REQUEST_ACCESS")
        self.assertEqual(request_access.data["workspace_name"], "Cross Product")

        # Case 4: Olai account whose domain has no Events workspace.
        solo = self._signup(
            name="Solo",
            email="solo@freshco.example",
            plan_segment="individual",
        )
        self.assertEqual(solo.status_code, 201, solo.data)
        coworker_open = self._signup(
            name="Ada",
            email="ada@freshco.example",
            plan_segment="individual",
        )
        self.assertEqual(coworker_open.status_code, 201, coworker_open.data)
        no_workspace = self._signup(
            name="Solo",
            email="solo@freshco.example",
            company_name="Fresh Co",
            plan="team",
        )
        self.assertEqual(no_workspace.status_code, 409, no_workspace.data)
        self.assertEqual(no_workspace.data["code"], "ACCOUNT_ON_OLAI")

        # Same product again.
        again = self._signup(
            name="Yash",
            email="yash@crossproduct.example",
            plan_segment="individual",
        )
        self.assertEqual(again.status_code, 409, again.data)
        self.assertEqual(again.data["code"], "EMAIL_ALREADY_EXISTS")

        # Events signup still blocks a new person on a claimed domain.
        blocked = self._signup(
            name="New Hire",
            email="new@crossproduct.example",
            company_name="Cross Product",
            plan="team",
            plan_segment="team",
        )
        self.assertEqual(blocked.status_code, 409, blocked.data)
        self.assertEqual(blocked.data["code"], "DOMAIN_CLAIMED")
        self.assertEqual(blocked.data["workspace_name"], "Cross Product")

        # Login uses the same codes. No tokens are issued on a conflict.
        events_on_olai = self._login(
            "arun@crossproduct.example", plan_segment="individual"
        )
        self.assertEqual(events_on_olai.status_code, 409, events_on_olai.data)
        self.assertEqual(events_on_olai.data["code"], "ACCOUNT_ON_EVENTS")
        self.assertEqual(events_on_olai.data["name"], "Arun")
        self.assertNotIn("access", events_on_olai.data)

        events_on_events = self._login(
            "arun@crossproduct.example", product="events"
        )
        self.assertEqual(events_on_events.status_code, 200, events_on_events.data)
        self.assertIn("access", events_on_events.data)

        olai_on_events = self._login(
            "yash@crossproduct.example", product="events"
        )
        self.assertEqual(olai_on_events.status_code, 409, olai_on_events.data)
        self.assertEqual(olai_on_events.data["code"], "REQUEST_ACCESS")
        self.assertEqual(olai_on_events.data["workspace_name"], "Cross Product")
        self.assertNotIn("access", olai_on_events.data)

        solo_on_events = self._login("solo@freshco.example", product="events")
        self.assertEqual(solo_on_events.status_code, 409, solo_on_events.data)
        self.assertEqual(solo_on_events.data["code"], "ACCOUNT_ON_OLAI")
        self.assertIsNone(solo_on_events.data["workspace_name"])

        olai_login = self._login("yash@crossproduct.example", product="olai")
        self.assertEqual(olai_login.status_code, 200, olai_login.data)
        self.assertIn("access", olai_login.data)

        # Clients that omit product still get tokens.
        omitted = self._login("arun@crossproduct.example")
        self.assertEqual(omitted.status_code, 200, omitted.data)

        wrong_password = self._login(
            "arun@crossproduct.example",
            password="wrong-password",
            product="olai",
        )
        self.assertEqual(wrong_password.status_code, 401, wrong_password.data)

        eligibility = self.client.post(
            ELIGIBILITY,
            {"email": "arun@crossproduct.example", "plan_segment": "individual"},
            format="json",
        )
        self.assertEqual(eligibility.status_code, 200, eligibility.data)
        self.assertFalse(eligibility.data["allowed"])
        self.assertEqual(eligibility.data["code"], "ACCOUNT_ON_EVENTS")
