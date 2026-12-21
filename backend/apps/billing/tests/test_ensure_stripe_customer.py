"""Customer-restricted promotion codes need the matching Stripe customer."""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase
from stripe import InvalidRequestError

from apps.billing.services.stripe_service import ensure_stripe_customer


def _customer(cid):
    return SimpleNamespace(id=cid, deleted=False)


def _promo_list(has_code):
    data = [SimpleNamespace(id="promo_1")] if has_code else []
    return SimpleNamespace(data=data)


class EnsureStripeCustomerTests(SimpleTestCase):
    def setUp(self):
        self.workspace = SimpleNamespace(
            pk="ws-1",
            id="ws-1",
            name="Solo",
            stripe_customer_id="",
        )

    @patch("apps.billing.services.stripe_service._configure")
    @patch("apps.workspaces.models.Workspace")
    @patch("apps.billing.services.stripe_service.stripe")
    def test_reuses_existing_customer_for_email(self, stripe, Workspace, _cfg):
        stripe.Customer.list.return_value = SimpleNamespace(
            data=[_customer("cus_dashboard")]
        )
        stripe.Customer.create = MagicMock()
        cid = ensure_stripe_customer(
            workspace=self.workspace,
            billing_email="arun@gridapps.com",
            billing_name="Arun",
        )
        self.assertEqual(cid, "cus_dashboard")
        stripe.Customer.create.assert_not_called()
        Workspace.objects.filter.return_value.update.assert_called_once_with(
            stripe_customer_id="cus_dashboard"
        )

    @patch("apps.billing.services.stripe_service._configure")
    @patch("apps.workspaces.models.Workspace")
    @patch("apps.billing.services.stripe_service.stripe")
    def test_prefers_customer_the_coupon_is_assigned_to(
        self, stripe, Workspace, _cfg
    ):
        self.workspace.stripe_customer_id = "cus_checkout"
        stripe.Customer.list.return_value = SimpleNamespace(
            data=[_customer("cus_checkout"), _customer("cus_coupon")]
        )

        def promos(*, customer, active, limit):
            return _promo_list(customer == "cus_coupon")

        stripe.PromotionCode.list.side_effect = promos
        cid = ensure_stripe_customer(
            workspace=self.workspace,
            billing_email="arun@gridapps.com",
            billing_name="Arun",
        )
        self.assertEqual(cid, "cus_coupon")
        Workspace.objects.filter.return_value.update.assert_called_once_with(
            stripe_customer_id="cus_coupon"
        )

    @patch("apps.billing.services.stripe_service._configure")
    @patch("apps.billing.services.stripe_service.stripe")
    def test_creates_customer_when_email_is_new(self, stripe, _cfg):
        stripe.Customer.list.return_value = SimpleNamespace(data=[])
        stripe.Customer.create.return_value = _customer("cus_new")
        with patch("apps.workspaces.models.Workspace") as Workspace:
            cid = ensure_stripe_customer(
                workspace=self.workspace,
                billing_email="new@gridapps.com",
                billing_name="New",
            )
        self.assertEqual(cid, "cus_new")
        stripe.Customer.create.assert_called_once()
        Workspace.objects.filter.return_value.update.assert_called_once()

    @patch("apps.billing.services.stripe_service._configure")
    @patch("apps.billing.services.stripe_service.stripe")
    def test_replaces_stored_customer_missing_in_this_mode(self, stripe, _cfg):
        # Stored id from live mode; the API now runs on a test key.
        self.workspace.stripe_customer_id = "cus_live_only"
        stripe.Customer.list.return_value = SimpleNamespace(data=[])
        stripe.Customer.retrieve.side_effect = InvalidRequestError(
            "No such customer: 'cus_live_only'",
            param="id",
            code="resource_missing",
        )
        stripe.Customer.create.return_value = _customer("cus_test_new")
        with patch("apps.workspaces.models.Workspace") as Workspace:
            cid = ensure_stripe_customer(
                workspace=self.workspace,
                billing_email="arun@gridapps.com",
                billing_name="Arun",
            )
        self.assertEqual(cid, "cus_test_new")
        stripe.Customer.create.assert_called_once()
        Workspace.objects.filter.return_value.update.assert_called_once_with(
            stripe_customer_id="cus_test_new"
        )

    @patch("apps.billing.services.stripe_service._configure")
    @patch("apps.billing.services.stripe_service.stripe")
    def test_keeps_stored_customer_that_exists(self, stripe, _cfg):
        self.workspace.stripe_customer_id = "cus_stored"
        stripe.Customer.list.return_value = SimpleNamespace(data=[])
        stripe.Customer.retrieve.return_value = _customer("cus_stored")
        cid = ensure_stripe_customer(
            workspace=self.workspace,
            billing_email="other@gridapps.com",
            billing_name="Arun",
        )
        self.assertEqual(cid, "cus_stored")
        stripe.Customer.create.assert_not_called()
