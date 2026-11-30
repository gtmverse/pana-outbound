"""Tests for public signup gating."""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.onboarding.models import OnboardingSession
from apps.users.models import User


@override_settings(PUBLIC_SIGNUP_ENABLED=False, SIGNUP_ACCESS_KEY="sales-secret")
class SignupAccessGateTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = "/api/v1/users/auth/signup/"
        self.payload = {
            "name": "Jane Doe",
            "email": "jane@acme.com",
            "password": "SecurePass123!",
            "company_name": "Acme Corp",
        }

    def test_public_signup_blocked_without_access_key(self):
        # Individual self-serve is allowed even when PUBLIC_SIGNUP_ENABLED is off
        response = self.client.post(self.url, self.payload, format="json")

        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="jane@acme.com")
        self.assertEqual(user.metadata.get("plan_segment"), "individual")

    def test_signup_allowed_with_sales_allow_flag(self):
        response = self.client.post(
            self.url,
            {**self.payload, "sales_allow": True},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(OnboardingSession.objects.filter(user__email="jane@acme.com").exists())
        user = User.objects.get(email="jane@acme.com")
        self.assertEqual(user.metadata.get("plan_segment"), "team")

    def test_signup_allowed_with_plan_team(self):
        response = self.client.post(
            self.url,
            {**self.payload, "plan": "team", "plan_segment": "team"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="jane@acme.com")
        self.assertEqual(user.metadata.get("plan_segment"), "team")

    def test_signup_allowed_with_valid_access_key(self):
        response = self.client.post(
            self.url,
            {**self.payload, "access_key": "sales-secret"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(User.objects.filter(email="jane@acme.com").exists())
        user = User.objects.get(email="jane@acme.com")
        self.assertEqual(user.metadata.get("plan_segment"), "individual")


@override_settings(PUBLIC_SIGNUP_ENABLED=True)
class SignupAccessEnabledTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = "/api/v1/users/auth/signup/"

    def test_public_signup_allowed_when_flag_enabled(self):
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
        self.assertTrue(User.objects.filter(email="john@acme.com").exists())
