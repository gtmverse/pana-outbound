"""Ticketing extras: dashboard refunds, refund requests, transfers, expiry job, tax and
receipts, CRM leads for ticket holders, organiser alerts, booth packages and go-live checks."""

import json
from datetime import timedelta
from decimal import Decimal
from io import StringIO
from unittest.mock import patch

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.models.exhibitors import EventBoothPackage, EventExhibitor, ExhibitorMembership
from apps.events.models.hosting import (
    EventHostingSettings,
    EventParticipant,
    EventPayoutAccount,
    EventRefundRequest,
    EventTicketOrder,
    EventTicketType,
)
from apps.events.services import ticketing
from apps.events.tasks import expire_stale_ticket_orders
from apps.events.tests.test_owned_event_ticketing import EMAIL, TEST_MODE, TicketingTestBase
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.workspaces.models.workspace import Workspace

NOTIFY = "apps.notifications.emitters.emit_notification_event"


@override_settings(**TEST_MODE)
class TicketingExtrasTest(TicketingTestBase):
    def _paid_order(self, qty=2, price=10000):
        self._payouts()
        ticket = self._ticket(price=price)
        resp = self._order(ticket, qty=qty)
        with patch(NOTIFY):
            self._test_pay(resp)
        return EventTicketOrder.objects.get(number=resp.data["order"]["number"]), resp

    def _settings(self, **values):
        EventHostingSettings.objects.filter(event=self.event).update(**values)

    # ── 3. refunds made in the gateway dashboard ──────────────────────────

    def test_external_refund_sync_is_idempotent_and_never_lowers(self):
        order, _ = self._paid_order(qty=1)
        self.assertTrue(ticketing.sync_external_refund(order, 4000))
        self.assertFalse(ticketing.sync_external_refund(order, 4000))
        self.assertFalse(ticketing.sync_external_refund(order, 1000))
        order.refresh_from_db()
        self.assertEqual((order.status, order.refunded_cents), ("partially_refunded", 4000))

        ticketing.sync_external_refund(order, order.total_cents)
        order.refresh_from_db()
        self.assertEqual(order.status, "refunded")
        self.assertEqual(order.participants.get().status, "cancelled")

    # ── 4. refund requests ────────────────────────────────────────────────

    def test_attendee_requests_refund_and_organiser_approves_one_ticket(self):
        order, _ = self._paid_order(qty=2)
        first, second = order.participants.order_by("email")
        url = f"/api/public/attendee/{first.ticket_code}/"

        portal = self.public.get(url)
        self.assertTrue(portal.data["can_request_refund"])
        self.assertEqual(portal.data["refund_estimate"]["amount_cents"], 10000)
        with patch(NOTIFY) as notify, self.captureOnCommitCallbacks(execute=True):
            asked = self.public.post(f"{url}refund-request/", {"reason": "Can't travel"}, format="json")
        self.assertEqual(asked.status_code, 200, asked.data)
        self.assertEqual(asked.data["refund_request"]["status"], "pending")
        self.assertFalse(asked.data["can_request_refund"])
        self.assertEqual(notify.call_args[0][1], "event.refund_requested")
        self.assertEqual(self.public.post(f"{url}refund-request/", {}, format="json").status_code, 409)

        pending = self.api.get(f"{self.base}/refund-requests/?status=pending")
        self.assertEqual(len(pending.data), 1)
        req_id = pending.data[0]["id"]
        with patch(EMAIL) as send, self.captureOnCommitCallbacks(execute=True):
            done = self.api.post(f"{self.base}/refund-requests/{req_id}/approve/", {"note": "Sorry to miss you"}, format="json")
        self.assertEqual(done.status_code, 200, done.data)
        self.assertEqual(done.data["status"], "approved")
        self.assertEqual(done.data["amount_cents"], 10000)
        self.assertEqual(send.call_args[0][0], "refund_request_update")

        order.refresh_from_db()
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual((order.status, order.refunded_cents), ("partially_refunded", 10000))
        self.assertEqual(first.status, "cancelled")
        self.assertEqual(second.status, "registered")

    def test_declined_request_keeps_the_ticket_and_requests_can_be_turned_off(self):
        order, _ = self._paid_order(qty=1)
        holder = order.participants.get()
        request = ticketing.request_refund(holder, "")
        with patch(EMAIL), self.captureOnCommitCallbacks(execute=True):
            self.api.post(f"{self.base}/refund-requests/{request.id}/decline/", {"note": "No refunds"}, format="json")
        holder.refresh_from_db()
        self.assertEqual(holder.status, "registered")
        self.assertFalse(self.public.get(f"/api/public/attendee/{holder.ticket_code}/").data["can_request_refund"])

        self._settings(allow_refund_requests=False)
        self.assertFalse(ticketing.can_request_refund(holder))

    def test_free_tickets_have_no_refund_request(self):
        self._payouts()
        ticket = self._ticket(price=0)
        self._order(ticket, qty=1)
        holder = EventParticipant.objects.get()
        self.assertFalse(ticketing.can_request_refund(holder))

    def test_organiser_refunds_a_single_ticket_from_the_order(self):
        order, _ = self._paid_order(qty=2)
        holder = order.participants.order_by("email").first()
        resp = self.api.post(f"{self.base}/orders/{order.id}/tickets/{holder.id}/refund/")
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data["refunded_cents"], 10000)
        statuses = sorted(t["status"] for t in resp.data["tickets"])
        self.assertEqual(statuses, ["cancelled", "registered"])

    # ── 2. transfers ──────────────────────────────────────────────────────

    def test_transfer_moves_the_ticket_and_kills_the_old_link(self):
        self._settings(allow_transfers=True)
        order, resp = self._paid_order(qty=1)
        holder = order.participants.get()
        old_code = holder.ticket_code
        url = f"/api/public/attendee/{old_code}/"
        self.assertTrue(self.public.get(url).data["can_transfer"])

        with patch(EMAIL) as send, self.captureOnCommitCallbacks(execute=True):
            moved = self.public.post(f"{url}transfer/", {"first_name": "Ravi", "email": "ravi@example.com"}, format="json")
        self.assertEqual(moved.status_code, 200, moved.data)
        holder.refresh_from_db()
        self.assertEqual((holder.email, holder.first_name), ("ravi@example.com", "Ravi"))
        self.assertNotEqual(holder.ticket_code, old_code)
        self.assertEqual(holder.transfer_history[0]["email"], "guest0@example.com")
        self.assertEqual(self.public.get(url).status_code, 404)
        self.assertIn("ticket_transferred", [c[0][0] for c in send.call_args_list])

        # The buyer no longer sees the new holder's link.
        page = self.public.get(f"/api/public/orders/{order.number}/?token={order.access_token}")
        self.assertTrue(page.data["order"]["tickets"][0]["transferred"])
        self.assertEqual(page.data["order"]["tickets"][0]["portal_url"], "")

    def test_transfer_rules(self):
        order, _ = self._paid_order(qty=2)
        first, second = order.participants.order_by("email")
        url = f"/api/public/attendee/{first.ticket_code}/transfer/"
        off = self.public.post(url, {"first_name": "X", "email": "x@example.com"}, format="json")
        self.assertEqual(off.status_code, 400)
        self.assertEqual(off.data["code"], "transfer_not_allowed")

        self._settings(allow_transfers=True)
        taken = self.public.post(url, {"first_name": "X", "email": second.email}, format="json")
        bad = self.public.post(url, {"first_name": "X", "email": "not-an-email"}, format="json")
        self.assertEqual(taken.data["code"], "already_registered")
        self.assertEqual(bad.status_code, 400)

        first.status = "checked_in"
        first.save()
        self.assertFalse(ticketing.can_transfer(first))

    # ── 5. expiry job ─────────────────────────────────────────────────────

    def test_expiry_task_releases_holds_and_closes_stripe_pages(self):
        self._payouts()
        ticket = self._ticket()
        self._order(ticket, qty=1)
        order = EventTicketOrder.objects.get()
        EventTicketOrder.objects.filter(pk=order.pk).update(
            expires_at=timezone.now() - timedelta(minutes=1), provider="stripe", stripe_checkout_session_id="cs_old"
        )
        with patch("apps.events.services.payments.stripe_expire_session", return_value=True) as close:
            result = expire_stale_ticket_orders()
        self.assertEqual(result, {"expired": 1, "stripe_sessions_closed": 1})
        close.assert_called_once_with("cs_old")
        order.refresh_from_db()
        self.assertEqual(order.status, "expired")

    # ── 6. tax and receipts ───────────────────────────────────────────────

    def test_exclusive_tax_is_added_and_fee_is_on_the_price_only(self):
        self._settings(tax_enabled=True, tax_name="GST", tax_rate=Decimal("18"), tax_inclusive=False)
        self._payouts()
        ticket = self._ticket(price=10000)
        quote = ticketing.build_quote(self.event, [{"ticket_type_id": str(ticket.id), "quantity": 1}])
        self.assertEqual((quote.tax, quote.total, quote.fee, quote.organizer), (1800, 11800, 500, 11300))

    def test_inclusive_tax_is_carved_out_of_the_price(self):
        self._settings(tax_enabled=True, tax_name="VAT", tax_rate=Decimal("20"), tax_inclusive=True)
        self._payouts()
        ticket = self._ticket(price=12000)
        quote = ticketing.build_quote(self.event, [{"ticket_type_id": str(ticket.id), "quantity": 1}])
        self.assertEqual((quote.tax, quote.total, quote.fee), (2000, 12000, 500))

    def test_paid_order_gets_sequential_invoice_and_receipt(self):
        self._settings(tax_enabled=True, tax_name="GST", tax_rate=Decimal("18"), invoice_business_name="Host Events Pvt Ltd", invoice_tax_id="29ABCDE1234F1Z5")
        first, resp = self._paid_order(qty=1)
        year = timezone.now().year
        self.assertEqual(first.invoice_number, f"INV-{year}-00001")
        self.assertEqual(first.tax_cents, 1800)

        receipt = self.public.get(f"/api/public/orders/{first.number}/receipt/?token={first.access_token}")
        self.assertEqual(receipt.status_code, 200)
        self.assertEqual(receipt.data["seller"]["name"], "Host Events Pvt Ltd")
        self.assertEqual(receipt.data["seller"]["tax_id"], "29ABCDE1234F1Z5")
        self.assertEqual(receipt.data["tax_name"], "GST")
        self.assertEqual(receipt.data["total_cents"], 11800)
        self.assertEqual(self.public.get(f"/api/public/orders/{first.number}/receipt/?token=nope").status_code, 404)

        ticket = EventTicketType.objects.get()
        body = {
            "items": [{"ticket_type_id": str(ticket.id), "quantity": 1}],
            "buyer": {"first_name": "Mia", "email": "mia@example.com"},
            "billing": {"company": "Mia Corp", "tax_id": "GB123"},
        }
        with patch(EMAIL), patch(NOTIFY):
            second = self.public.post(f"/api/public/events/{self.event.id}/orders/", body, format="json")
            self._test_pay(second)
        order = EventTicketOrder.objects.get(number=second.data["order"]["number"])
        self.assertEqual(order.invoice_number, f"INV-{year}-00002")
        self.assertEqual(order.billing, {"company": "Mia Corp", "tax_id": "GB123"})

    def test_free_orders_get_no_invoice_number(self):
        self._payouts()
        self._order(self._ticket(price=0), qty=1)
        self.assertEqual(EventTicketOrder.objects.get().invoice_number, "")

    def test_tax_settings_validation(self):
        bad = self.api.patch(f"{self.base}/hosting/settings/", {"tax_enabled": True, "tax_rate": "0"}, format="json")
        ok = self.api.patch(f"{self.base}/hosting/settings/", {"tax_enabled": True, "tax_rate": "18", "tax_name": "GST"}, format="json")
        self.assertEqual(bad.status_code, 400, bad.data)
        self.assertEqual(ok.status_code, 200, ok.data)

    # ── 7. CRM leads ──────────────────────────────────────────────────────

    def test_ticket_holders_become_leads_and_existing_leads_are_reused(self):
        from apps.leads.models.person import Person

        existing = Lead.objects.create(
            workspace=self.workspace, event=self.event, source="manual", first_name="Guest1",
            person=Person.objects.create(full_name="Guest1"),
            display_name="Guest1", email="guest1@example.com",
        )
        order, _ = self._paid_order(qty=2)
        holders = {p.email: p for p in order.participants.all()}
        self.assertEqual(holders["guest1@example.com"].lead_id, existing.id)
        new_lead = holders["guest0@example.com"].lead
        self.assertIsNotNone(new_lead)
        self.assertEqual(new_lead.source, "ticket")
        self.assertEqual(new_lead.event_id, self.event.id)
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 2)

    # ── 8. organiser alerts ───────────────────────────────────────────────

    def test_paid_order_alerts_event_managers(self):
        self._payouts()
        resp = self._order(self._ticket(), qty=1)
        with patch(NOTIFY) as notify:
            self._test_pay(resp)
        workspace_id, event_type, payload = notify.call_args[0]
        self.assertEqual(event_type, "event.ticket_order_paid")
        self.assertEqual(payload["ticket_count"], 1)
        self.assertIn("?tab=tickets", payload["target_url"])

    def test_alert_handler_notifies_managers(self):
        from apps.notifications.handlers.event import handle_ticket_order_paid
        from apps.notifications.models import Notification, NotificationEvent

        source = NotificationEvent.objects.create(
            workspace=self.workspace,
            event_type="event.ticket_order_paid",
            payload={"event_id": str(self.event.id), "order_id": "o1", "order_number": "ORD-1", "kind": "tickets", "buyer_name": "Asha", "total": "USD 100.00", "ticket_count": 2},
        )
        with patch("apps.notifications.services._deliver_realtime"), patch("apps.notifications.services.queue_notification_email"), patch("apps.notifications.services._trigger_slack"), patch("apps.notifications.services._trigger_teams"):
            handle_ticket_order_paid(source)
        note = Notification.objects.get(recipient=self.user)
        self.assertIn("New ticket order", note.title)
        self.assertIn("2 tickets", note.description)

    # ── 9. booth packages ─────────────────────────────────────────────────

    def _package(self, **extra):
        body = {"name": "Gold booth", "tier": "gold", "price_cents": 50000, "quantity": 1, "includes": ["3x3m booth", " ", "2 passes"], **extra}
        resp = self.api.post(f"{self.base}/booth-packages/", body, format="json")
        self.assertEqual(resp.status_code, 201, resp.data)
        return EventBoothPackage.objects.get(id=resp.data["id"])

    def _book(self, package, expect=201, email="sales@kumo.example.com"):
        body = {
            "package_id": str(package.id),
            "buyer": {"first_name": "Ravi", "last_name": "K", "email": email},
            "company": {"company_name": "Kumo Labs", "website": "kumo.example.com"},
        }
        with patch(EMAIL), self.captureOnCommitCallbacks(execute=True):
            resp = self.public.post(f"/api/public/events/{self.event.id}/booth-orders/", body, format="json")
        self.assertEqual(resp.status_code, expect, resp.data)
        return resp

    def test_booth_purchase_creates_exhibitor_and_invites_buyer(self):
        self._payouts()
        package = self._package()
        self.assertEqual(package.includes, ["3x3m booth", "2 passes"])
        listing = self.public.get(f"/api/public/events/{self.event.id}/booths/")
        self.assertEqual(listing.data["packages"][0]["name"], "Gold booth")
        self.assertTrue(self.public.get(f"/api/public/events/{self.event.id}/").data["registration"]["booths"])

        resp = self._book(package)
        self.assertEqual(resp.data["order"]["kind"], "booth")
        with patch(NOTIFY) as notify:
            paid, send = self._test_pay(resp)
        self.assertEqual(paid.data["order"]["status"], "paid")
        exhibitor = EventExhibitor.objects.get(event=self.event)
        self.assertEqual((exhibitor.company_name, exhibitor.tier, exhibitor.website), ("Kumo Labs", "gold", "https://kumo.example.com"))
        membership = ExhibitorMembership.objects.get(exhibitor=exhibitor)
        self.assertEqual((membership.account.email, membership.role), ("sales@kumo.example.com", "admin"))
        sent = [c[0][0] for c in send.call_args_list]
        self.assertIn("exhibitor_invite", sent)
        self.assertIn("ticket_order_confirmation", sent)
        self.assertEqual(notify.call_args[0][2]["kind"], "booth")

        # Booths don't use attendee seats or count as ticket sales.
        self.assertEqual(EventParticipant.objects.count(), 0)
        summary = self.api.get(f"{self.base}/tickets/summary/").data
        self.assertEqual(summary["gross_cents"], 0)
        self.assertEqual(summary["booths"]["booths_sold"], 1)

    def test_booth_package_sells_out_and_holds_count(self):
        self._payouts()
        package = self._package(quantity=1)
        self._book(package)
        sold_out = self._book(package, expect=400, email="other@example.com")
        self.assertEqual(sold_out.data["code"], "package_sold_out")
        self.assertEqual(self.api.delete(f"{self.base}/booth-packages/{package.id}/").status_code, 409)

    def test_paid_booth_packages_need_payouts(self):
        resp = self.api.post(f"{self.base}/booth-packages/", {"name": "Booth", "price_cents": 1000}, format="json")
        self.assertEqual(resp.status_code, 409)

    def test_booth_holds_do_not_take_attendee_seats(self):
        self._settings(capacity=1)
        self._payouts()
        self._book(self._package(quantity=5))
        self.assertEqual(ticketing.event_seats_remaining(self.event), 1)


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
class GatewayExtrasTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="live2@example.com", password="password")
        self.workspace = Workspace.objects.create(name="Live WS 2", owner=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Live Summit",
            custom_fields_data={"event_participation": "owned"},
        )
        self.public = APIClient()

    def _paid(self, gateway, currency, **ids):
        EventHostingSettings.objects.create(event=self.event, currency=currency)
        EventPayoutAccount.objects.create(workspace=self.workspace, gateway=gateway, external_account_id="acc_1", status="active", charges_enabled=True)
        ticket = EventTicketType.objects.create(event=self.event, name="GA", price_cents=10000, currency=currency)
        order = EventTicketOrder.objects.create(
            event=self.event, workspace=self.workspace, number="ORD-LIVE0001", buyer_email="a@example.com",
            items=[{"ticket_type_id": str(ticket.id), "name": "GA", "unit_price_cents": 10000, "quantity": 1}],
            attendees=[{"ticket_type_id": str(ticket.id), "first_name": "A", "email": "a@example.com"}],
            currency=currency, subtotal_cents=10000, total_cents=10000, provider=gateway, **ids,
        )
        with patch(EMAIL), patch(NOTIFY):
            ticketing.mark_paid(order)
        return order

    def test_stripe_dashboard_refund_webhook_syncs(self):
        order = self._paid("stripe", "USD", stripe_payment_intent_id="pi_9")
        hook = {"type": "charge.refunded", "data": {"object": {"payment_intent": "pi_9", "amount_refunded": 10000}}}
        with patch("apps.events.services.payments.stripe_parse_webhook", return_value=hook):
            resp = self.public.post("/api/public/payments/stripe/webhook/", b"{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="t=1")
        order.refresh_from_db()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual((order.status, order.refunded_cents), ("refunded", 10000))
        self.assertEqual(order.participants.get().status, "cancelled")

    def test_razorpay_dashboard_refund_webhook_syncs(self):
        import hashlib
        import hmac

        order = self._paid("razorpay", "INR", razorpay_order_id="order_x", razorpay_payment_id="pay_x")
        payload = json.dumps({
            "event": "refund.processed",
            "payload": {"payment": {"entity": {"id": "pay_x", "order_id": "order_x", "amount_refunded": 2500}}},
        }).encode()
        sig = hmac.new(b"rzp_hook", payload, hashlib.sha256).hexdigest()
        resp = self.public.post("/api/public/payments/razorpay/webhook/", payload, content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE=sig)
        order.refresh_from_db()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual((order.status, order.refunded_cents), ("partially_refunded", 2500))

    def test_booth_stripe_checkout_is_named_for_the_booth(self):
        EventHostingSettings.objects.create(event=self.event, currency="USD")
        EventPayoutAccount.objects.create(workspace=self.workspace, gateway="stripe", external_account_id="acc_1", status="active", charges_enabled=True)
        package = EventBoothPackage.objects.create(event=self.event, name="Silver", price_cents=20000, currency="USD")
        body = {"package_id": str(package.id), "buyer": {"first_name": "R", "email": "r@example.com"}, "company": {"company_name": "Co"}}
        with patch("stripe.checkout.Session.create", return_value={"id": "cs_b", "url": "https://x"}) as create:
            resp = self.public.post(f"/api/public/events/{self.event.id}/booth-orders/", body, format="json")
        self.assertEqual(resp.status_code, 201, resp.data)
        name = create.call_args.kwargs["line_items"][0]["price_data"]["product_data"]["name"]
        self.assertEqual(name, "Exhibitor booth at Live Summit")

    def test_go_live_check_command(self):
        out = StringIO()
        with patch("stripe.Account.retrieve", return_value={"id": "acct_platform"}), patch(
            "apps.events.services.payments._razorpay", return_value={"items": []}
        ):
            call_command("check_ticket_payments", stdout=out)
        text = out.getvalue()
        self.assertIn("Stripe API reachable — platform account acct_platform", text)
        self.assertIn("Razorpay API reachable", text)
        self.assertIn("/api/public/payments/razorpay/webhook/", text)
