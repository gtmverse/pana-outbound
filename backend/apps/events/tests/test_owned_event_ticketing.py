"""Ticketing for owned events: payouts, pricing, checkout, payment confirmation and refunds."""

import hashlib
import hmac
import json
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.models.hosting import (
    EventHostingSettings,
    EventParticipant,
    EventPayoutAccount,
    EventTicketOrder,
    EventTicketType,
)
from apps.events.services import ticketing
from apps.forms.services.form_templates import create_form_from_template
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

EMAIL = "common.platform_email.send_platform_email"
TEST_MODE = dict(RATELIMIT_ENABLE=False, EVENT_TICKETS_PAYMENTS_MODE="test", EVENT_TICKET_FEE_PERCENT=5.0, EVENT_TICKET_FEE_FIXED_MINOR=0)


@override_settings(**TEST_MODE)
class TicketingTestBase(TestCase):
    """Setup and helpers shared by the ticketing test modules (no tests of its own)."""

    def setUp(self):
        self.user = User.objects.create_user(email="host@example.com", password="password")
        self.workspace = Workspace.objects.create(name="Host WS", owner=self.user)
        WorkspaceMembership.objects.create(user=self.user, workspace=self.workspace, role="admin", is_active=True)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Summit",
            start_date=(timezone.now() + timedelta(days=30)).date(),
            custom_fields_data={"event_participation": "owned"},
        )
        EventHostingSettings.objects.create(event=self.event, currency="USD")
        self.api = APIClient()
        self.api.force_authenticate(user=self.user)
        self.ws = f"/api/v1/{self.workspace.id}/events"
        self.base = f"{self.ws}/{self.event.id}"
        self.public = APIClient()

    # ── helpers ───────────────────────────────────────────────────────────

    def _payouts(self, gateway="stripe", **extra):
        body = {"gateway": gateway, "business_name": "Host Co", "contact_email": "pay@host.com", **extra}
        resp = self.api.post(f"{self.ws}/payouts/", body, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        return resp

    def _ticket(self, name="General", price=10000, **extra):
        resp = self.api.post(f"{self.base}/ticket-types/", {"name": name, "price_cents": price, **extra}, format="json")
        self.assertEqual(resp.status_code, 201, resp.data)
        return EventTicketType.objects.get(id=resp.data["id"])

    def _order(self, ticket, qty=1, expect=201, **extra):
        attendees = [
            {"first_name": f"Guest{i}", "email": f"guest{i}@example.com"} for i in range(qty)
        ]
        body = {
            "items": [{"ticket_type_id": str(ticket.id), "quantity": qty}],
            "buyer": {"first_name": "Asha", "last_name": "Rao", "email": "guest0@example.com"},
            "attendees": attendees,
            **extra,
        }
        with patch(EMAIL), self.captureOnCommitCallbacks(execute=True):
            resp = self.public.post(f"/api/public/events/{self.event.id}/orders/", body, format="json")
        self.assertEqual(resp.status_code, expect, resp.data)
        return resp

    def _test_pay(self, resp, outcome="paid"):
        number = resp.data["order"]["number"]
        with patch(EMAIL) as send, self.captureOnCommitCallbacks(execute=True):
            paid = self.public.post(
                f"/api/public/orders/{number}/test-pay/",
                {"token": resp.data["access_token"], "outcome": outcome},
                format="json",
            )
        return paid, send


@override_settings(**TEST_MODE)
class TicketingTest(TicketingTestBase):
    # ── payouts and ticket setup ──────────────────────────────────────────

    def test_paid_tickets_need_payouts_but_free_ones_do_not(self):
        blocked = self.api.post(f"{self.base}/ticket-types/", {"name": "VIP", "price_cents": 5000}, format="json")
        free = self.api.post(f"{self.base}/ticket-types/", {"name": "Free", "price_cents": 0}, format="json")

        self.assertEqual(blocked.status_code, 409)
        self.assertEqual(free.status_code, 201)

    def test_stripe_payouts_activate_in_test_mode(self):
        resp = self._payouts("stripe")
        self.assertEqual(resp.data["status"], "active")
        self.assertTrue(resp.data["is_test_mode"])
        self.assertIsNone(resp.data["onboarding_url"])

    def test_disconnecting_payouts_removes_the_account(self):
        self._payouts()

        resp = self.api.delete(f"{self.ws}/payouts/")

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data["status"], "not_started")
        self.assertFalse(EventPayoutAccount.objects.filter(workspace=self.workspace).exists())

    def test_test_placeholder_account_is_reset_once_keys_are_live(self):
        from unittest import mock

        self._payouts()  # no keys in tests → test-mode placeholder
        account = EventPayoutAccount.objects.get(workspace=self.workspace)
        self.assertTrue(account.is_test_mode)

        with mock.patch("apps.events.api.ticketing_views.payments.gateway_is_live", return_value=True), mock.patch(
            "apps.events.api.ticketing_views.payments.stripe_onboarding_link", return_value="https://connect.stripe.test/x"
        ) as link:
            resp = self.api.post(
                f"{self.ws}/payouts/",
                {"gateway": "stripe", "business_name": "Host Co", "contact_email": "pay@host.com"},
                format="json",
            )

        self.assertEqual(resp.status_code, 200, resp.data)
        onboarded = link.call_args.args[0]
        self.assertFalse(onboarded.is_test_mode)
        self.assertEqual(onboarded.external_account_id, "")

    def test_razorpay_rejects_malformed_kyc_before_calling_razorpay(self):
        resp = self.api.post(
            f"{self.ws}/payouts/",
            {
                "gateway": "razorpay", "business_name": "Host", "contact_email": "a@b.com",
                "phone": "98765", "business_type": "proprietorship", "contact_name": "Asha",
                "street": "1 MG Road", "city": "Chennai", "state": "Tamil Nadu", "postal_code": "60001",
                "pan": "CDUPN987W", "account_number": "12ab", "ifsc": "SBIN008717", "beneficiary_name": "Asha",
            },
            format="json",
        )

        self.assertEqual(resp.status_code, 400)
        self.assertEqual(set(resp.data), {"pan", "ifsc", "account_number", "postal_code", "phone"})
        self.assertFalse(EventPayoutAccount.objects.filter(workspace=self.workspace).exists())

    def test_razorpay_needs_bank_details_and_masks_them(self):
        missing = self.api.post(
            f"{self.ws}/payouts/",
            {"gateway": "razorpay", "business_name": "Host", "contact_email": "a@b.com"},
            format="json",
        )
        ok = self._payouts(
            "razorpay", phone="9000000000", business_type="proprietorship", contact_name="Asha",
            street="1 MG Road", city="Bengaluru", state="KA", postal_code="560001",
            pan="ABCDE1234F", account_number="123456789012", ifsc="HDFC0000001", beneficiary_name="Asha",
        )
        account = EventPayoutAccount.objects.get(workspace=self.workspace)

        self.assertEqual(missing.status_code, 400)
        self.assertEqual(ok.data["gateway"], "razorpay")
        self.assertEqual(ok.data["currencies"], ["INR"])
        self.assertEqual(account.details["account_number"], "••••9012")
        self.assertNotIn("123456789012", json.dumps(account.details))

    def test_razorpay_only_sells_in_inr(self):
        self._payouts(
            "razorpay", phone="9000000000", business_type="proprietorship", contact_name="Asha",
            street="x", city="x", state="x", postal_code="560001", pan="ABCDE1234F",
            account_number="123456789012", ifsc="HDFC0000001", beneficiary_name="Asha",
        )
        ticket = self._ticket()
        resp = self._order(ticket, expect=400)
        self.assertEqual(resp.data["code"], "currency_unsupported")

    def test_price_locks_after_sales_and_sold_types_cannot_be_deleted(self):
        self._payouts()
        ticket = self._ticket()
        self._test_pay(self._order(ticket))

        price = self.api.patch(f"{self.base}/ticket-types/{ticket.id}/", {"price_cents": 1}, format="json")
        delete = self.api.delete(f"{self.base}/ticket-types/{ticket.id}/")

        self.assertEqual(price.status_code, 400)
        self.assertEqual(delete.status_code, 409)

    def test_form_registration_is_closed_once_tickets_are_on_sale(self):
        self._ticket(price=0)
        form = create_form_from_template(self.workspace, "event_registration_full", event=self.event, created_by=self.user)
        resp = self.public.post(
            f"/api/public/forms/{form.id}/submit/",
            {"data": {"f_first_name": "X", "f_email": "x@example.com", "f_phone": "+14155550101"}, "event_id": str(self.event.id)},
            format="json",
        )
        self.assertEqual(resp.status_code, 403)

    # ── pricing ───────────────────────────────────────────────────────────

    def test_quote_applies_promo_and_fee_modes(self):
        self._payouts()
        ticket = self._ticket(price=10000)
        self.api.post(f"{self.base}/promo-codes/", {"code": "early20", "percent_off": 20}, format="json")
        url = f"/api/public/events/{self.event.id}/tickets/quote/"
        items = [{"ticket_type_id": str(ticket.id), "quantity": 2}]

        absorb = self.public.post(url, {"items": items, "promo_code": "EARLY20"}, format="json")
        EventHostingSettings.objects.filter(event=self.event).update(fee_mode="pass")
        passed = self.public.post(url, {"items": items, "promo_code": "early20"}, format="json")
        bad = self.public.post(url, {"items": items, "promo_code": "nope"}, format="json")

        self.assertEqual(absorb.data["discount_cents"], 4000)
        self.assertEqual(absorb.data["total_cents"], 16000)
        self.assertEqual(absorb.data["fee_cents"], 0)
        self.assertEqual(passed.data["fee_cents"], 800)
        self.assertEqual(passed.data["total_cents"], 16800)
        self.assertEqual(bad.data["code"], "invalid_promo")

    def test_quantity_limits_capacity_and_sold_out(self):
        self._payouts()
        EventHostingSettings.objects.filter(event=self.event).update(capacity=2)
        ticket = self._ticket(quantity=5, max_per_order=3)
        url = f"/api/public/events/{self.event.id}/tickets/quote/"

        too_many = self.public.post(url, {"items": [{"ticket_type_id": str(ticket.id), "quantity": 4}]}, format="json")
        over_capacity = self.public.post(url, {"items": [{"ticket_type_id": str(ticket.id), "quantity": 3}]}, format="json")

        self.assertEqual(too_many.data["code"], "quantity_out_of_range")
        self.assertEqual(over_capacity.data["code"], "event_full")

    # ── checkout ──────────────────────────────────────────────────────────

    def test_free_order_issues_tickets_immediately(self):
        ticket = self._ticket(price=0)
        with patch(EMAIL) as send, self.captureOnCommitCallbacks(execute=True):
            resp = self.public.post(
                f"/api/public/events/{self.event.id}/orders/",
                {
                    "items": [{"ticket_type_id": str(ticket.id), "quantity": 1}],
                    "buyer": {"first_name": "Asha", "email": "asha@example.com"},
                },
                format="json",
            )
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertEqual(resp.data["order"]["status"], "paid")
        participant = EventParticipant.objects.get(event=self.event, email="asha@example.com")
        self.assertEqual(participant.source, "ticket")
        self.assertEqual(participant.ticket_type, ticket)
        self.assertEqual(send.call_args[0][0], "ticket_order_confirmation")
        self.assertIn("/my/", resp.data["order"]["tickets"][0]["portal_url"])

    def test_paid_order_holds_seats_until_paid(self):
        self._payouts()
        ticket = self._ticket(quantity=3)
        resp = self._order(ticket, qty=2)

        self.assertEqual(resp.data["order"]["status"], "pending")
        self.assertEqual(resp.data["next"]["type"], "test")
        self.assertEqual(ticketing.tickets_remaining(ticket), 1)
        self.assertFalse(EventParticipant.objects.filter(event=self.event).exists())

        paid, send = self._test_pay(resp)

        self.assertEqual(paid.data["order"]["status"], "paid")
        self.assertEqual(EventParticipant.objects.filter(event=self.event, order__isnull=False).count(), 2)
        self.assertEqual(ticketing.tickets_remaining(ticket), 1)
        send.assert_called_once()

    def test_expired_holds_release_tickets(self):
        self._payouts()
        ticket = self._ticket(quantity=1)
        self._order(ticket)
        EventTicketOrder.objects.update(expires_at=timezone.now() - timedelta(minutes=1))

        self.assertEqual(ticketing.expire_stale_orders(self.event), 1)
        self.assertEqual(ticketing.tickets_remaining(ticket), 1)

    def test_failed_test_payment_issues_nothing(self):
        self._payouts()
        ticket = self._ticket()
        paid, send = self._test_pay(self._order(ticket), outcome="fail")
        self.assertEqual(paid.data["order"]["status"], "failed")
        self.assertFalse(EventParticipant.objects.exists())
        send.assert_not_called()

    def test_promo_usage_counts_once_paid(self):
        self._payouts()
        ticket = self._ticket()
        self.api.post(f"{self.base}/promo-codes/", {"code": "ONE", "amount_off_cents": 500, "max_uses": 1}, format="json")
        first = self._order(ticket, promo_code="ONE")
        self._test_pay(first)
        again = self.public.post(
            f"/api/public/events/{self.event.id}/tickets/quote/",
            {"items": [{"ticket_type_id": str(ticket.id), "quantity": 1}], "promo_code": "ONE"},
            format="json",
        )
        self.assertEqual(first.data["order"]["discount_cents"], 500)
        self.assertEqual(again.data["code"], "invalid_promo")

    def test_people_with_a_ticket_cannot_buy_again_and_emails_must_differ(self):
        self._payouts()
        ticket = self._ticket()
        self._test_pay(self._order(ticket))
        again = self._order(ticket, expect=400)
        self.assertEqual(again.data["code"], "already_registered")
        dup = self.public.post(
            f"/api/public/events/{self.event.id}/orders/",
            {
                "items": [{"ticket_type_id": str(ticket.id), "quantity": 2}],
                "buyer": {"first_name": "A", "email": "new@example.com"},
                "attendees": [{"first_name": "A", "email": "x@example.com"}, {"first_name": "B", "email": "x@example.com"}],
            },
            format="json",
        )
        self.assertEqual(dup.data["code"], "duplicate_attendee")

    def test_order_page_needs_the_token(self):
        self._payouts()
        resp = self._order(self._ticket())
        number = resp.data["order"]["number"]
        self.assertEqual(self.public.get(f"/api/public/orders/{number}/", {"token": "wrong"}).status_code, 404)
        self.assertEqual(
            self.public.get(f"/api/public/orders/{number}/", {"token": resp.data["access_token"]}).status_code, 200
        )

    # ── refunds and reporting ─────────────────────────────────────────────

    def test_partial_then_full_refund_cancels_tickets(self):
        self._payouts()
        ticket = self._ticket(price=10000)
        self._test_pay(self._order(ticket))
        order = EventTicketOrder.objects.get()
        url = f"{self.base}/orders/{order.id}/refund/"

        partial = self.api.post(url, {"amount_cents": 4000}, format="json")
        too_much = self.api.post(url, {"amount_cents": 9000}, format="json")
        full = self.api.post(url, {}, format="json")

        self.assertEqual(partial.data["status"], "partially_refunded")
        self.assertEqual(too_much.status_code, 400)
        self.assertEqual(full.data["status"], "refunded")
        self.assertEqual(EventParticipant.objects.get().status, "cancelled")

    def test_sales_summary(self):
        self._payouts()
        ticket = self._ticket(price=10000)
        self._test_pay(self._order(ticket, qty=2))

        resp = self.api.get(f"{self.base}/tickets/summary/")

        self.assertEqual(resp.data["gross_cents"], 20000)
        self.assertEqual(resp.data["platform_fee_cents"], 1000)
        self.assertEqual(resp.data["net_cents"], 19000)
        self.assertEqual(resp.data["tickets_sold"], 2)
        self.assertEqual(resp.data["payouts"]["status"], "active")


@override_settings(
    RATELIMIT_ENABLE=False,
    EVENT_TICKETS_PAYMENTS_MODE="live",
    RAZORPAY_KEY_ID="rzp_test_key",
    RAZORPAY_KEY_SECRET="rzp_secret",
    RAZORPAY_WEBHOOK_SECRET="rzp_hook",
    STRIPE_SECRET_KEY="sk_test_x",
    STRIPE_CONNECT_WEBHOOK_SECRET="whsec_x",
    EVENT_TICKET_FEE_PERCENT=5.0,
)
class LiveGatewayTest(TestCase):
    """Gateway calls are mocked; this checks the wiring, signatures and webhooks."""

    def setUp(self):
        self.user = User.objects.create_user(email="live@example.com", password="password")
        self.workspace = Workspace.objects.create(name="Live WS", owner=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Live Summit",
            custom_fields_data={"event_participation": "owned"},
        )
        self.public = APIClient()

    def _setup(self, gateway, currency):
        EventHostingSettings.objects.create(event=self.event, currency=currency)
        EventPayoutAccount.objects.create(
            workspace=self.workspace, gateway=gateway, external_account_id="acc_live1",
            status="active", charges_enabled=True,
        )
        return EventTicketType.objects.create(event=self.event, name="GA", price_cents=10000, currency=currency)

    def _create(self, ticket):
        return self.public.post(
            f"/api/public/events/{self.event.id}/orders/",
            {
                "items": [{"ticket_type_id": str(ticket.id), "quantity": 1}],
                "buyer": {"first_name": "Ravi", "email": "ravi@example.com", "phone": ""},
            },
            format="json",
        )

    def test_razorpay_order_transfers_the_organiser_share_and_verifies_signature(self):
        ticket = self._setup("razorpay", "INR")
        with patch("apps.events.services.payments._razorpay", return_value={"id": "order_rzp1"}) as rzp:
            resp = self._create(ticket)
        self.assertEqual(resp.status_code, 201, resp.data)
        body = rzp.call_args[0][2]
        self.assertEqual(body["amount"], 10000)
        self.assertEqual(body["transfers"][0], {"account": "acc_live1", "amount": 9500, "currency": "INR", "on_hold": 0})
        self.assertEqual(resp.data["next"]["type"], "razorpay")
        self.assertEqual(resp.data["next"]["order_id"], "order_rzp1")

        number, token = resp.data["order"]["number"], resp.data["access_token"]
        url = f"/api/public/orders/{number}/razorpay/"
        bad = self.public.post(url, {"token": token, "razorpay_order_id": "order_rzp1", "razorpay_payment_id": "pay_1", "razorpay_signature": "nope"}, format="json")
        good_sig = hmac.new(b"rzp_secret", b"order_rzp1|pay_1", hashlib.sha256).hexdigest()
        with patch(EMAIL):
            good = self.public.post(url, {"token": token, "razorpay_order_id": "order_rzp1", "razorpay_payment_id": "pay_1", "razorpay_signature": good_sig}, format="json")

        self.assertEqual(bad.status_code, 400)
        self.assertEqual(good.data["order"]["status"], "paid")
        self.assertEqual(EventTicketOrder.objects.get().razorpay_payment_id, "pay_1")

    def test_razorpay_webhook_needs_a_valid_signature(self):
        ticket = self._setup("razorpay", "INR")
        with patch("apps.events.services.payments._razorpay", return_value={"id": "order_rzp2"}):
            self._create(ticket)
        payload = json.dumps({"event": "order.paid", "payload": {"payment": {"entity": {"id": "pay_9", "order_id": "order_rzp2"}}}}).encode()
        url = "/api/public/payments/razorpay/webhook/"

        forged = self.public.post(url, payload, content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE="bad")
        sig = hmac.new(b"rzp_hook", payload, hashlib.sha256).hexdigest()
        with patch(EMAIL):
            real = self.public.post(url, payload, content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE=sig)

        self.assertEqual(forged.status_code, 400)
        self.assertEqual(real.status_code, 200)
        self.assertEqual(EventTicketOrder.objects.get().status, "paid")

    def test_stripe_checkout_uses_destination_charge_and_webhook_confirms(self):
        ticket = self._setup("stripe", "USD")
        session = {"id": "cs_1", "url": "https://checkout.stripe.com/c/cs_1"}
        with patch("stripe.checkout.Session.create", return_value=session) as create:
            resp = self._create(ticket)
        self.assertEqual(resp.data["next"], {"type": "redirect", "url": session["url"]})
        intent = create.call_args.kwargs["payment_intent_data"]
        self.assertEqual(intent["application_fee_amount"], 500)
        self.assertEqual(intent["transfer_data"], {"destination": "acc_live1"})

        hook = {"type": "checkout.session.completed", "data": {"object": {"id": "cs_1", "payment_status": "paid", "payment_intent": "pi_1"}}}
        with patch("apps.events.services.payments.stripe_parse_webhook", return_value=hook), patch(EMAIL):
            done = self.public.post("/api/public/payments/stripe/webhook/", b"{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="t=1")

        order = EventTicketOrder.objects.get()
        self.assertEqual(done.status_code, 200)
        self.assertEqual(order.status, "paid")
        self.assertEqual(order.stripe_payment_intent_id, "pi_1")
        self.assertEqual(EventParticipant.objects.filter(order=order).count(), 1)

    def test_stripe_refund_reverses_transfer_and_fee(self):
        ticket = self._setup("stripe", "USD")
        with patch("stripe.checkout.Session.create", return_value={"id": "cs_2", "url": "https://x"}):
            self._create(ticket)
        order = EventTicketOrder.objects.get()
        with patch(EMAIL):
            ticketing.mark_paid(order, stripe_payment_intent="pi_2")
        with patch("stripe.Refund.create") as refund:
            ticketing.refund(order, 2500)
        kwargs = refund.call_args.kwargs
        self.assertEqual(kwargs["payment_intent"], "pi_2")
        self.assertEqual(kwargs["amount"], 2500)
        self.assertTrue(kwargs["reverse_transfer"])
        self.assertTrue(kwargs["refund_application_fee"])
