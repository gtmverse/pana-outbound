"""Tickets sold and paid on the organiser's own site, pushed to us over the API."""

from unittest.mock import patch

from django.test import override_settings
from rest_framework.test import APIClient

from apps.developers.services.tokens import create_workspace_access_token
from apps.events.models.hosting import EventParticipant, EventTicketOrder, EventTicketType
from apps.events.services import ticketing
from apps.leads.models import Lead

from .test_owned_event_ticketing import EMAIL, TEST_MODE, TicketingTestBase


@override_settings(**TEST_MODE)
class ExternalTicketOrderTests(TicketingTestBase):
    def setUp(self):
        super().setUp()
        _, raw = create_workspace_access_token(workspace=self.workspace, created_by=self.user, name="Website")
        self.site = APIClient()
        self.site.credentials(HTTP_AUTHORIZATION=f"Bearer {raw}")
        self.url = f"{self.base}/external-orders/"

    def _ticket(self, name="General", price=10000, **extra):
        # Sold on the organiser's site, so no payout account here.
        return EventTicketType.objects.create(event=self.event, name=name, price_cents=price, currency="INR", **extra)

    def _body(self, **extra):
        body = {
            "external_order_id": "WEB-1001",
            "payment": {"provider": "razorpay", "payment_id": "pay_ABC", "amount_cents": 500000, "tax_cents": 76271, "currency": "INR", "paid_at": "2026-11-21T10:00:00+05:30"},
            "buyer": {"first_name": "Asha", "last_name": "Rao", "email": "asha@example.com", "phone": "+91 90000 00000"},
            "attendees": [
                {"first_name": "Asha", "last_name": "Rao", "email": "asha@example.com", "ticket_type": "VIP"},
                {"first_name": "Ravi", "email": "ravi@example.com", "company": "Kumo", "ticket_type": "vip"},
            ],
        }
        body.update(extra)
        return body

    def _post(self, body, client=None):
        with patch(EMAIL) as send, self.captureOnCommitCallbacks(execute=True):
            resp = (client or self.site).post(self.url, body, format="json")
        return resp, send

    def test_records_paid_order_issues_tickets_and_emails_qr_codes(self):
        vip = self._ticket(name="VIP", price=250000)
        resp, send = self._post(self._body())
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertTrue(resp.data["created"])
        self.assertEqual(resp.data["status"], "paid")
        self.assertEqual(resp.data["external_order_id"], "WEB-1001")
        self.assertEqual(len(resp.data["tickets"]), 2)
        self.assertTrue(all(t["ticket_code"] and t["ticket_url"] for t in resp.data["tickets"]))

        order = EventTicketOrder.objects.get(external_order_id="WEB-1001")
        self.assertEqual(order.provider, EventTicketOrder.Provider.EXTERNAL)
        self.assertEqual((order.total_cents, order.tax_cents, order.platform_fee_cents), (500000, 76271, 0))
        self.assertEqual(order.organizer_amount_cents, 500000)
        self.assertEqual(order.invoice_number, "")  # the organiser's site issues the receipt
        self.assertEqual(order.external_payment["payment_id"], "pay_ABC")
        people = EventParticipant.objects.filter(order=order)
        self.assertEqual(people.count(), 2)
        self.assertTrue(all(p.ticket_type_id == vip.id and p.status == "registered" for p in people))
        self.assertEqual(ticketing.tickets_sold(vip), 2)

        # Confirmation email to the buyer with one inline QR per ticket.
        confirmations = [c for c in send.call_args_list if c.args[0] == "ticket_order_confirmation"]
        self.assertEqual(len(confirmations), 1)
        call = confirmations[0]
        self.assertEqual(call.args[1], "asha@example.com")
        self.assertEqual(call.args[2]["receipt_link"], "")
        qr_srcs = [t["qr_src"] for t in call.args[2]["tickets"]]
        self.assertEqual(qr_srcs, ["cid:ticket-qr-1", "cid:ticket-qr-2"])
        attachments = call.kwargs["attachments"]
        self.assertEqual([a["content_id"] for a in attachments], ["ticket-qr-1", "ticket-qr-2"])
        self.assertEqual(bytes(attachments[0]["content"][:4]), b"\x89PNG")

        # CRM leads for ticket holders, as with any paid order.
        self.assertEqual(Lead.objects.filter(event=self.event, email__in=["asha@example.com", "ravi@example.com"]).count(), 2)

    def test_retry_with_same_external_id_returns_existing_order(self):
        self._ticket(name="VIP", price=250000)
        first, _ = self._post(self._body())
        again, send = self._post(self._body())
        self.assertEqual(again.status_code, 200, again.data)
        self.assertFalse(again.data["created"])
        self.assertEqual(again.data["number"], first.data["number"])
        self.assertEqual(EventTicketOrder.objects.filter(external_order_id="WEB-1001").count(), 1)
        self.assertFalse([c for c in send.call_args_list if c.args[0] == "ticket_order_confirmation"])

    def test_single_ticket_type_is_used_when_none_given_and_buyer_is_default_attendee(self):
        only = self._ticket(name="General", price=0)
        resp, _ = self._post(self._body(attendees=None, payment={"amount_cents": 0, "currency": "INR"}))
        self.assertEqual(resp.status_code, 201, resp.data)
        person = EventParticipant.objects.get(order__external_order_id="WEB-1001")
        self.assertEqual((person.email, person.ticket_type_id), ("asha@example.com", only.id))

    def test_validation_errors(self):
        self._ticket(name="VIP", price=250000)
        cases = [
            (self._body(external_order_id=""), "external_order_id"),
            (self._body(attendees=[{"first_name": "X", "email": "x@example.com", "ticket_type": "Gold"}]), "ticket_type"),
            (self._body(attendees=[{"first_name": "X", "email": "not-an-email"}]), "attendee_details"),
            (self._body(attendees=[{"first_name": "A", "email": "a@example.com"}, {"first_name": "B", "email": "A@example.com"}]), "duplicate_attendee"),
            (self._body(payment={"amount_cents": -1, "currency": "INR"}), "amount"),
            (self._body(payment={"amount_cents": 100, "tax_cents": 200, "currency": "INR"}), "amount"),
            (self._body(payment={"amount_cents": 100, "currency": "RUPEES"}), "currency"),
            (self._body(buyer={"first_name": "", "email": "a@example.com"}), "buyer_details"),
        ]
        for body, code in cases:
            resp, _ = self._post(body)
            self.assertEqual(resp.status_code, 400, (code, resp.data))
            self.assertEqual(resp.data["code"], code)
        self.assertFalse(EventTicketOrder.objects.exists())

    def test_get_and_cancel_by_external_id(self):
        self._ticket(name="VIP", price=250000)
        self._post(self._body())
        got = self.site.get(f"{self.url}WEB-1001/")
        self.assertEqual(got.status_code, 200)
        self.assertEqual(got.data["status"], "paid")

        with patch(EMAIL), self.captureOnCommitCallbacks(execute=True):
            cancelled = self.site.post(f"{self.url}WEB-1001/cancel/")
        self.assertEqual(cancelled.status_code, 200, cancelled.data)
        self.assertEqual(cancelled.data["status"], "refunded")
        self.assertEqual(cancelled.data["refunded_cents"], 500000)
        self.assertTrue(all(t["status"] == "cancelled" for t in cancelled.data["tickets"]))
        # Cancelling twice is harmless.
        self.assertEqual(self.site.post(f"{self.url}WEB-1001/cancel/").status_code, 200)
        self.assertEqual(self.site.get(f"{self.url}NOPE/").status_code, 404)

    def test_holders_cannot_request_refunds_from_us(self):
        self._ticket(name="VIP", price=250000)
        self.event.hosting_settings.allow_refund_requests = True
        self.event.hosting_settings.save()
        self._post(self._body())
        person = EventParticipant.objects.filter(order__external_order_id="WEB-1001").first()
        self.assertFalse(ticketing.can_request_refund(person))

    def test_without_ticket_types_any_label_is_kept_on_the_order(self):
        resp, send = self._post(self._body())
        self.assertEqual(resp.status_code, 201, resp.data)
        mail = next(c for c in send.call_args_list if c.args[0] == "ticket_order_confirmation")
        self.assertEqual([t["ticket_type"] for t in mail.args[2]["tickets"]], ["VIP", "vip"])
        order = EventTicketOrder.objects.get(external_order_id="WEB-1001")
        self.assertEqual(order.items, [{"ticket_type_id": None, "name": "VIP", "unit_price_cents": 0, "quantity": 2}])
        self.assertEqual(EventParticipant.objects.filter(order=order, ticket_type__isnull=True).count(), 2)

    def test_needs_a_valid_token_for_this_workspace(self):
        anonymous = APIClient()
        resp, _ = self._post(self._body(), client=anonymous)
        self.assertIn(resp.status_code, (401, 403))
        bad = APIClient()
        bad.credentials(HTTP_AUTHORIZATION="Bearer pat_" + "0" * 48)
        resp, _ = self._post(self._body(), client=bad)
        self.assertEqual(resp.status_code, 401)
        self.assertFalse(EventTicketOrder.objects.exists())

    def test_only_owned_events(self):
        self.event.custom_fields_data = {}
        self.event.save()
        resp, _ = self._post(self._body())
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data["code"], "not_owned_event")
