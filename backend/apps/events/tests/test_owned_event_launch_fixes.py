"""Launch blockers: invite-only tokens, overselling, Razorpay retries, booth refunds,
door-staff link, gateway currency and buyer refund emails."""

import hashlib
import hmac
import json
from datetime import timedelta
from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone

from apps.events.models.exhibitors import EventExhibitor, ExhibitorMembership
from apps.events.models.hosting import (
    EventHostingSettings,
    EventParticipant,
    EventPayoutAccount,
    EventTicketOrder,
)
from apps.events.models.invitation import EventInvitation
from apps.events.services import hosting, ticketing
from apps.events.tests.test_owned_event_ticketing import EMAIL, TEST_MODE, TicketingTestBase

NOTIFY = "apps.notifications.emitters.emit_notification_event"


@override_settings(**TEST_MODE)
class InviteOnlyTest(TicketingTestBase):
    def setUp(self):
        super().setUp()
        EventHostingSettings.objects.filter(event=self.event).update(
            registration_mode=EventHostingSettings.RegistrationMode.INVITE_ONLY
        )

    def test_made_up_tokens_are_refused_and_real_ones_pass(self):
        invite = EventInvitation.objects.create(event=self.event, name="Asha", email="asha@example.com", channel="email")
        self.assertEqual(hosting.registration_gate_error(self.event), "This event is invite only.")
        self.assertEqual(hosting.registration_gate_error(self.event, invite_token="anything"), "This event is invite only.")
        self.assertIsNone(hosting.registration_gate_error(self.event, invite_token=invite.token))

        invite.status = "declined"
        invite.save(update_fields=["status"])
        self.assertEqual(hosting.registration_gate_error(self.event, invite_token=invite.token), "This event is invite only.")

    def test_a_token_for_another_event_is_refused(self):
        from apps.events.models.event import Event

        other = Event.objects.create(workspace=self.workspace, owner=self.user, name="Other")
        invite = EventInvitation.objects.create(event=other, name="Asha", email="asha@example.com", channel="email")
        self.assertEqual(hosting.registration_gate_error(self.event, invite_token=invite.token), "This event is invite only.")

    def test_adding_an_invited_person_emails_their_link(self):
        with patch(EMAIL, return_value={"id": "x"}) as send:
            resp = self.api.post(
                f"{self.base}/participants/",
                {"first_name": "Asha", "email": "Asha@Example.com", "status": "invited"},
                format="json",
            )
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertEqual(send.call_args[0][0], "event_invitation")
        invite = EventInvitation.objects.get(event=self.event)
        self.assertEqual(invite.email, "asha@example.com")
        self.assertIn(f"/e/{self.event.id}?invite={invite.token}", send.call_args[0][2]["invite_link"])

        # Resending reuses the same personal link.
        participant = EventParticipant.objects.get(event=self.event)
        with patch(EMAIL, return_value={"id": "y"}) as send:
            bulk = self.api.post(
                f"{self.base}/participants/bulk/",
                {"ids": [str(participant.id)], "action": "send_invite"},
                format="json",
            )
        self.assertEqual(bulk.data["updated"], 1, bulk.data)
        self.assertEqual(EventInvitation.objects.filter(event=self.event).count(), 1)
        self.assertIn(invite.token, send.call_args[0][2]["invite_link"])


@override_settings(**TEST_MODE)
class OversellTest(TicketingTestBase):
    def test_paying_after_the_hold_ran_out_with_no_seats_left_is_refunded(self):
        self._payouts()
        ticket = self._ticket(quantity=1)
        late = self._order(ticket)
        EventTicketOrder.objects.update(expires_at=timezone.now() - timedelta(minutes=1))
        ticketing.expire_stale_orders(self.event)

        # Someone else buys the released seat.
        other = self._order(ticket, extra_buyer="b")
        with patch(NOTIFY):
            self._test_pay(other)

        with patch(NOTIFY):
            paid, send = self._test_pay(late)
        order = EventTicketOrder.objects.get(number=late.data["order"]["number"])
        self.assertEqual(order.status, EventTicketOrder.Status.REFUNDED)
        self.assertEqual(order.refunded_cents, order.total_cents)
        self.assertEqual(EventParticipant.objects.filter(event=self.event).count(), 1)
        self.assertEqual([c[0][0] for c in send.call_args_list], ["order_refunded"])

    def test_paying_late_is_fine_while_seats_remain(self):
        self._payouts()
        ticket = self._ticket(quantity=5)
        late = self._order(ticket)
        EventTicketOrder.objects.update(expires_at=timezone.now() - timedelta(minutes=1))
        ticketing.expire_stale_orders(self.event)
        with patch(NOTIFY):
            paid, _ = self._test_pay(late)
        self.assertEqual(paid.data["order"]["status"], "paid")
        self.assertEqual(EventParticipant.objects.filter(event=self.event).count(), 1)

    def _order(self, ticket, qty=1, expect=201, extra_buyer="", **extra):
        if not extra_buyer:
            return super()._order(ticket, qty=qty, expect=expect, **extra)
        body = {
            "items": [{"ticket_type_id": str(ticket.id), "quantity": 1}],
            "buyer": {"first_name": "Ben", "email": "ben@example.com"},
            "attendees": [{"first_name": "Ben", "email": "ben@example.com"}],
        }
        with patch(EMAIL), self.captureOnCommitCallbacks(execute=True):
            resp = self.public.post(f"/api/public/events/{self.event.id}/orders/", body, format="json")
        self.assertEqual(resp.status_code, expect, resp.data)
        return resp


@override_settings(**TEST_MODE)
class RefundsTest(TicketingTestBase):
    def test_organiser_refund_emails_the_buyer(self):
        self._payouts()
        ticket = self._ticket()
        resp = self._order(ticket)
        with patch(NOTIFY):
            self._test_pay(resp)
        order = EventTicketOrder.objects.get(number=resp.data["order"]["number"])
        with patch(EMAIL) as send, self.captureOnCommitCallbacks(execute=True):
            refunded = self.api.post(f"{self.base}/orders/{order.id}/refund/", {"amount_cents": 4000}, format="json")
        self.assertEqual(refunded.status_code, 200, refunded.data)
        refund_mail = [c for c in send.call_args_list if c[0][0] == "order_refunded"]
        self.assertEqual(len(refund_mail), 1)
        self.assertFalse(refund_mail[0][0][2]["full"])
        self.assertEqual(refund_mail[0][0][2]["amount"], ticketing.format_money(4000, order.currency))

    def test_full_booth_refund_removes_the_booth_team(self):
        self._payouts()
        resp = self.api.post(
            f"{self.base}/booth-packages/", {"name": "Gold", "tier": "gold", "price_cents": 50000, "quantity": 1}, format="json"
        )
        body = {
            "package_id": resp.data["id"],
            "buyer": {"first_name": "Ravi", "email": "sales@kumo.example.com"},
            "company": {"company_name": "Kumo Labs"},
        }
        with patch(EMAIL), self.captureOnCommitCallbacks(execute=True):
            booked = self.public.post(f"/api/public/events/{self.event.id}/booth-orders/", body, format="json")
        with patch(NOTIFY):
            self._test_pay(booked)
        exhibitor = EventExhibitor.objects.get(event=self.event)
        self.assertTrue(ExhibitorMembership.objects.filter(exhibitor=exhibitor).exists())

        order = EventTicketOrder.objects.get(number=booked.data["order"]["number"])
        with patch(EMAIL), self.captureOnCommitCallbacks(execute=True):
            self.api.post(f"{self.base}/orders/{order.id}/refund/", {}, format="json")
        self.assertFalse(ExhibitorMembership.objects.filter(exhibitor=exhibitor).exists())
        exhibitor.refresh_from_db()
        self.assertIn(order.number, exhibitor.internal_notes)


@override_settings(**TEST_MODE)
class SettingsTest(TicketingTestBase):
    def test_organisers_get_the_door_staff_link_and_can_rotate_it(self):
        data = self.api.get(f"{self.base}/hosting/settings/").data
        code = data["checkin_code"]
        self.assertTrue(code)
        self.assertTrue(data["staff_checkin_url"].endswith(f"/staff/{code}"))
        rotated = self.api.post(f"{self.base}/hosting/checkin-code/").data
        self.assertNotEqual(rotated["checkin_code"], code)
        # Read-only: it can't be set to something guessable.
        self.api.patch(f"{self.base}/hosting/settings/", {"checkin_code": "abc"}, format="json")
        self.assertEqual(EventHostingSettings.objects.get(event=self.event).checkin_code, rotated["checkin_code"])

    def test_razorpay_events_cannot_be_saved_in_another_currency(self):
        EventPayoutAccount.objects.create(workspace=self.workspace, gateway="razorpay", external_account_id="acc_1")
        bad = self.api.patch(f"{self.base}/hosting/settings/", {"currency": "USD"}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.assertIn("INR", str(bad.data["currency"]))
        good = self.api.patch(f"{self.base}/hosting/settings/", {"currency": "INR"}, format="json")
        self.assertEqual(good.status_code, 200, good.data)


@override_settings(
    RATELIMIT_ENABLE=False,
    EVENT_TICKETS_PAYMENTS_MODE="live",
    RAZORPAY_KEY_ID="rzp_test_key",
    RAZORPAY_KEY_SECRET="rzp_secret",
    RAZORPAY_WEBHOOK_SECRET="rzp_hook",
    EVENT_TICKET_FEE_PERCENT=5.0,
)
class RazorpayRetryTest(TicketingTestBase):
    def test_a_failed_attempt_keeps_the_order_open_and_checkout_closes_with_the_hold(self):
        EventHostingSettings.objects.filter(event=self.event).update(currency="INR")
        EventPayoutAccount.objects.create(
            workspace=self.workspace, gateway="razorpay", external_account_id="acc_live1",
            status="active", charges_enabled=True,
        )
        ticket = self._ticket()
        ticket.currency = "INR"
        ticket.save(update_fields=["currency"])
        with patch("apps.events.services.payments._razorpay", return_value={"id": "order_rzp3"}):
            resp = self._order(ticket)
        self.assertEqual(resp.data["next"]["type"], "razorpay")
        self.assertTrue(0 < resp.data["next"]["timeout"] <= 15 * 60)

        payload = json.dumps(
            {"event": "payment.failed", "payload": {"payment": {"entity": {"id": "pay_x", "order_id": "order_rzp3"}}}}
        ).encode()
        sig = hmac.new(b"rzp_hook", payload, hashlib.sha256).hexdigest()
        self.public.post(
            "/api/public/payments/razorpay/webhook/", payload,
            content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE=sig,
        )
        self.assertEqual(EventTicketOrder.objects.get().status, EventTicketOrder.Status.PENDING)


@override_settings(
    STRIPE_SECRET_KEY="sk_test_x",
    STRIPE_CONNECT_WEBHOOK_SECRET="whsec_connect",
    STRIPE_TICKETS_WEBHOOK_SECRET="whsec_platform",
)
class StripeWebhookSecretsTest(TicketingTestBase):
    def _signed(self, secret: str, payload: str) -> str:
        import time

        ts = int(time.time())
        sig = hmac.new(secret.encode(), f"{ts}.{payload}".encode(), hashlib.sha256).hexdigest()
        return f"t={ts},v1={sig}"

    def test_both_endpoint_secrets_are_accepted(self):
        from apps.events.services import payments

        payload = json.dumps({"id": "evt_1", "object": "event", "type": "ping", "data": {"object": {}}})
        for secret in ("whsec_connect", "whsec_platform"):
            event = payments.stripe_parse_webhook(payload.encode(), self._signed(secret, payload))
            self.assertEqual(event["id"], "evt_1")
        import stripe

        with self.assertRaises(stripe.error.SignatureVerificationError):
            payments.stripe_parse_webhook(payload.encode(), self._signed("whsec_other", payload))


@override_settings(**TEST_MODE)
class LastBoothAdminTest(TicketingTestBase):
    def test_organisers_cannot_remove_or_demote_the_last_admin(self):
        from apps.events.models.exhibitors import ExhibitorAccount

        exhibitor = EventExhibitor.objects.create(event=self.event, workspace=self.workspace, company_name="Kumo")
        admin = ExhibitorMembership.objects.create(
            exhibitor=exhibitor, account=ExhibitorAccount.objects.create(email="a@kumo.example.com"),
            role="admin", status="active",
        )
        url = f"{self.base}/exhibitors/{exhibitor.id}/team/{admin.id}/"
        self.assertEqual(self.api.delete(url).data["code"], "last_admin")
        self.assertEqual(self.api.patch(url, {"role": "staff"}, format="json").data["code"], "last_admin")

        ExhibitorMembership.objects.create(
            exhibitor=exhibitor, account=ExhibitorAccount.objects.create(email="b@kumo.example.com"),
            role="admin", status="active",
        )
        self.assertEqual(self.api.delete(url).status_code, 204)
