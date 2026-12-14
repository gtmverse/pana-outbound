"""Checkout return_path allowlist, skip_trial, catalog checkout keys."""

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import RequestFactory, SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing.api.views import _checkout_origin, _resolve_checkout_return_path
from apps.billing.services.stripe_service import is_checkoutable_lookup_key
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class CheckoutReturnPathTests(TestCase):
    def test_default_billing_path(self):
        ws = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        self.assertEqual(
            _resolve_checkout_return_path(ws, None),
            f"/w/{ws}/settings/billing",
        )

    def test_onboarding_allowed(self):
        ws = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        self.assertEqual(
            _resolve_checkout_return_path(ws, "/onboarding"),
            "/onboarding",
        )
        self.assertEqual(
            _resolve_checkout_return_path(ws, "/onboarding?step=2"),
            "/onboarding",
        )

    def test_rejects_external_urls(self):
        ws = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        default = f"/w/{ws}/settings/billing"
        self.assertEqual(
            _resolve_checkout_return_path(ws, "https://evil.example/x"),
            default,
        )
        self.assertEqual(
            _resolve_checkout_return_path(ws, "//evil.example"),
            default,
        )
        self.assertEqual(
            _resolve_checkout_return_path(ws, "/w/other/settings/billing"),
            default,
        )


class CatalogCheckoutKeyTests(TestCase):
    def test_old_team_plans_are_not_checkoutable(self):
        self.assertFalse(
            is_checkoutable_lookup_key("team_professional_usd_monthly")
        )
        self.assertFalse(is_checkoutable_lookup_key("team_growth_usd_monthly"))

    def test_removed_individual_plans_are_not_checkoutable(self):
        self.assertFalse(is_checkoutable_lookup_key("individual_solo_usd_monthly"))

    def test_addon_not_checkoutable_as_plan(self):
        self.assertFalse(is_checkoutable_lookup_key("addon_credits_1000_usd"))
        self.assertFalse(is_checkoutable_lookup_key("addon_credits_100_usd"))

    def test_plans_return_path_allowed(self):
        ws = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        self.assertEqual(
            _resolve_checkout_return_path(ws, f"/w/{ws}/settings/plans"),
            f"/w/{ws}/settings/plans",
        )




@override_settings(
    STRIPE_SECRET_KEY="sk_test_x",
    STRIPE_PUBLISHABLE_KEY="pk_test_x",
    APP_DOMAIN="https://app.test",
    FRONTEND_URL="https://app.test",
)
class CheckoutSkipTrialApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="admin@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(
            name="Pay WS",
            plan_segment="team",
            metadata={"plan_segment": "team"},
            owner=self.user,
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    @patch("apps.billing.services.stripe_service.create_checkout_session")
    @patch("apps.billing.services.stripe_service.is_stripe_configured", return_value=True)
    def test_skip_trial_and_onboarding_return_path(self, _cfg, mock_create):
        mock_create.return_value = {
            "ui_mode": "hosted",
            "checkout_url": "https://checkout.stripe.test/session",
            "session_id": "cs_test",
        }
        url = f"/api/v1/workspaces/{self.workspace.id}/billing/checkout/"
        resp = self.client.post(
            url,
            {
                "lookup_key": "team_professional_usd_monthly",
                "return_path": "/onboarding",
                "skip_trial": True,
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data.get("ui_mode"), "hosted")
        self.assertTrue(resp.data.get("checkout_url"))
        kwargs = mock_create.call_args.kwargs
        self.assertTrue(kwargs.get("skip_trial"))
        self.assertEqual(kwargs.get("ui_mode"), "hosted")
        self.assertTrue(
            kwargs.get("success_url", "").startswith("https://app.test/")
        )
        self.assertIn("/onboarding?checkout=success", kwargs.get("success_url"))
        self.assertIn("/onboarding?checkout=cancelled", kwargs.get("cancel_url"))

    @patch("apps.billing.services.stripe_service.create_checkout_session")
    @patch("apps.billing.services.stripe_service.is_stripe_configured", return_value=True)
    def test_embedded_checkout_returns_client_secret(self, _cfg, mock_create):
        mock_create.return_value = {
            "ui_mode": "embedded",
            "client_secret": "cs_test_secret",
            "session_id": "cs_test_emb",
            "publishable_key": "pk_test_x",
        }
        url = f"/api/v1/workspaces/{self.workspace.id}/billing/checkout/"
        resp = self.client.post(
            url,
            {
                "lookup_key": "team_business_usd_monthly",
                "return_path": "/onboarding",
                "skip_trial": True,
                "ui_mode": "embedded",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data.get("ui_mode"), "embedded")
        self.assertEqual(resp.data.get("client_secret"), "cs_test_secret")
        self.assertEqual(resp.data.get("publishable_key"), "pk_test_x")
        self.assertNotIn("checkout_url", resp.data)
        kwargs = mock_create.call_args.kwargs
        self.assertEqual(kwargs.get("ui_mode"), "embedded")
        self.assertIn("/onboarding?checkout=success", kwargs.get("return_url"))
        self.assertIn("{CHECKOUT_SESSION_ID}", kwargs.get("return_url"))
        self.assertIsNone(kwargs.get("success_url"))
        self.assertIsNone(kwargs.get("cancel_url"))


@override_settings(
    FRONTEND_URL="https://app.test",
    APP_DOMAIN="https://app.test",
)
class CheckoutOriginTests(SimpleTestCase):
    def setUp(self):
        self.factory = RequestFactory()

    def test_known_origin_is_kept(self):
        request = self.factory.post("/checkout/")
        request.data = {"return_origin": "https://app.test/"}
        self.assertEqual(_checkout_origin(request, object()), "https://app.test")

    def test_unknown_origin_falls_back_to_app(self):
        request = self.factory.post("/checkout/")
        request.data = {"return_origin": "https://evil.example"}
        self.assertEqual(_checkout_origin(request, object()), "https://app.test")
