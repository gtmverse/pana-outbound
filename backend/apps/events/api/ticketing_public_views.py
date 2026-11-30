"""Public checkout for owned-event tickets, plus Stripe and Razorpay webhooks."""

import json
import logging

from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models import Event
from apps.events.models.hosting import EventPayoutAccount, EventTicketOrder
from apps.events.services import hosting, payments, ticketing
from apps.workspaces.services.tenant_public import assert_public_resource_tenant
from common.decorators import safe_ratelimit

from .hosting_views import parse_uuid

logger = logging.getLogger(__name__)


class _Public(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []


def _error(exc: ticketing.TicketingError, http=status.HTTP_400_BAD_REQUEST):
    body = {"detail": exc.message, "code": exc.code}
    if exc.field:
        body["field"] = exc.field
    return Response(body, status=http)


def _event(request, event_id) -> Event:
    event = get_object_or_404(Event.objects.select_related("workspace"), id=event_id)
    assert_public_resource_tenant(request, event.workspace)
    if not hosting.event_is_owned(event):
        from django.http import Http404

        raise Http404
    return event


class PublicTicketsView(_Public):
    """GET /api/public/events/{id}/tickets/ — what's on sale."""

    @method_decorator(safe_ratelimit(key="ip", rate="300/h", method="GET"))
    def get(self, request, event_id):
        event = _event(request, event_id)
        ticketing.expire_stale_orders(event)
        settings_row = hosting.get_hosting_settings(event)
        types = []
        for t in ticketing.active_ticket_types(event).filter(is_hidden=False):
            remaining = ticketing.tickets_remaining(t)
            types.append(
                {
                    "id": str(t.id),
                    "name": t.name,
                    "description": t.description,
                    "price_cents": t.price_cents,
                    "min_per_order": t.min_per_order,
                    "max_per_order": t.max_per_order if remaining is None else min(t.max_per_order, remaining),
                    "remaining": remaining if remaining is not None and remaining <= 20 else None,
                    "state": ticketing.on_sale_state(t),
                    "sales_end": t.sales_end,
                }
            )
        account = ticketing.payout_account_for(event)
        return Response(
            {
                "event": {
                    "id": str(event.id),
                    "name": event.name,
                    "start_date": event.start_date,
                    "start_time": event.start_time,
                    "end_date": event.end_date,
                    "venue_name": event.venue_name,
                    "city": event.city,
                    "cover_image": event.cover_image or "",
                    "workspace_name": getattr(event.workspace, "name", "") or "",
                },
                "currency": settings_row.currency,
                "fee_mode": settings_row.fee_mode,
                "fee_percent": float(settings.EVENT_TICKET_FEE_PERCENT),
                "registration_open": settings_row.registration_open,
                "invite_only": settings_row.registration_mode == "invite_only",
                "requires_access_code": bool((settings_row.access_code or "").strip()),
                "spots_left": ticketing.event_seats_remaining(event),
                "gateway": account.gateway if account and account.can_take_payments else None,
                "test_mode": bool(account and account.is_test_mode),
                "consent": _public_consent(settings_row),
                "tax": _public_tax(settings_row),
                "ticket_types": types,
            }
        )


def _public_consent(settings_row) -> dict:
    return {
        k: v
        for k, v in (settings_row.consent or {}).items()
        if k in ("terms_text", "terms_url", "terms_required", "marketing_text")
    }


def _public_tax(settings_row) -> dict | None:
    if not settings_row.tax_enabled or not settings_row.tax_rate:
        return None
    return {
        "name": settings_row.tax_name or "Tax",
        "rate": float(settings_row.tax_rate),
        "inclusive": settings_row.tax_inclusive,
    }


class SelectionSerializer(serializers.Serializer):
    ticket_type_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=0, max_value=100)


class QuoteSerializer(serializers.Serializer):
    items = SelectionSerializer(many=True)
    promo_code = serializers.CharField(required=False, allow_blank=True, default="", max_length=40)


class PublicQuoteView(_Public):
    """POST /api/public/events/{id}/tickets/quote/ — price a cart (validates promo codes)."""

    @method_decorator(safe_ratelimit(key="ip", rate="300/h", method="POST"))
    def post(self, request, event_id):
        event = _event(request, event_id)
        data = QuoteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            quote = ticketing.build_quote(
                event,
                [{**i, "ticket_type_id": str(i["ticket_type_id"])} for i in data.validated_data["items"]],
                data.validated_data["promo_code"],
            )
        except ticketing.TicketingError as exc:
            return _error(exc)
        return Response(ticketing.quote_payload(quote))


class AttendeeSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    company = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    job_title = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")


class BillingSerializer(serializers.Serializer):
    company = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    tax_id = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    address = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class OrderCreateSerializer(QuoteSerializer):
    billing = BillingSerializer(required=False, default=dict)
    buyer = AttendeeSerializer()
    phone = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    attendees = AttendeeSerializer(many=True, required=False, default=list)
    consents = serializers.DictField(child=serializers.BooleanField(), required=False, default=dict)
    access_code = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")


def _share_base(event) -> str:
    return ticketing._share_base(event)


def order_payload(order: EventTicketOrder) -> dict:
    tickets = []
    if order.status in (EventTicketOrder.Status.PAID, EventTicketOrder.Status.PARTIALLY_REFUNDED, EventTicketOrder.Status.REFUNDED):
        tickets = [
            {
                "name": p.display_name,
                "email": p.email,
                "ticket_type": p.ticket_type.name if p.ticket_type_id else "",
                "status": p.status,
                # A transferred ticket belongs to someone else now: the buyer no longer gets its link.
                "transferred": bool(p.transfer_history),
                "portal_url": "" if p.transfer_history else hosting.portal_url(p),
            }
            for p in order.participants.select_related("ticket_type", "event__workspace")
        ]
    paid = order.status in ticketing.PAID_STATUSES
    return {
        "number": order.number,
        "kind": order.kind,
        "status": order.status,
        "provider": order.provider,
        "currency": order.currency,
        "items": order.items,
        "subtotal_cents": order.subtotal_cents,
        "discount_cents": order.discount_cents,
        "fee_cents": order.platform_fee_cents if order.fee_mode == "pass" else 0,
        "tax_cents": order.tax_cents,
        "tax_name": order.tax_name,
        "tax_rate": float(order.tax_rate or 0),
        "tax_inclusive": order.tax_inclusive,
        "total_cents": order.total_cents,
        "refunded_cents": order.refunded_cents,
        "invoice_number": order.invoice_number,
        "receipt_url": ticketing.receipt_url(order) if paid and order.total_cents else "",
        "booth": (
            {
                "package": order.booth_package.name if order.booth_package_id else "",
                "company_name": (order.booth_details or {}).get("company_name", ""),
            }
            if order.kind == EventTicketOrder.Kind.BOOTH
            else None
        ),
        "buyer_email": order.buyer_email,
        "buyer_name": f"{order.buyer_first_name} {order.buyer_last_name}".strip(),
        "expires_at": order.expires_at,
        "paid_at": order.paid_at,
        "event": {"id": str(order.event_id), "name": order.event.name, "start_date": order.event.start_date},
        "tickets": tickets,
        "order_url": ticketing.order_url(order),
    }


class PublicOrderCreateView(_Public):
    """POST /api/public/events/{id}/orders/ — start checkout."""

    @method_decorator(safe_ratelimit(key="ip", rate="30/h", method="POST"))
    def post(self, request, event_id):
        event = _event(request, event_id)
        data = OrderCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        buyer = {**values["buyer"], "phone": values["phone"]}
        try:
            order = ticketing.create_order(
                event,
                selections=[{**i, "ticket_type_id": str(i["ticket_type_id"])} for i in values["items"]],
                buyer=buyer,
                attendees=values["attendees"],
                promo_code=values["promo_code"],
                consents=values["consents"],
                access_code=values["access_code"],
                billing=values.get("billing") or {},
            )
            next_step = ticketing.start_payment(order, share_base=_share_base(event))
        except ticketing.TicketingError as exc:
            return _error(exc)
        except payments.PaymentError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=status.HTTP_502_BAD_GATEWAY)
        except Exception:
            logger.exception("Checkout failed for event %s", event_id)
            return Response(
                {"detail": "Payment couldn't be started. Please try again.", "code": "gateway_error"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(
            {"order": order_payload(order), "access_token": order.access_token, "next": next_step},
            status=status.HTTP_201_CREATED,
        )


def _order(request, number) -> EventTicketOrder:
    token = request.query_params.get("token") or request.data.get("token") or ""
    order = get_object_or_404(
        EventTicketOrder.objects.select_related("event", "event__workspace"),
        number=(number or "").upper(),
        access_token=token,
    )
    assert_public_resource_tenant(request, order.event.workspace)
    return order


class PublicOrderView(_Public):
    """GET /api/public/orders/{number}/?token= — order status and tickets.

    For Stripe, also checks the session when the buyer comes back before the webhook.
    """

    @method_decorator(safe_ratelimit(key="ip", rate="600/h", method="GET"))
    def get(self, request, number):
        order = _order(request, number)
        if order.status == EventTicketOrder.Status.PENDING and order.provider == EventTicketOrder.Provider.STRIPE:
            try:
                paid, intent = payments.stripe_session_paid(order)
                if paid:
                    ticketing.mark_paid(order, stripe_payment_intent=intent)
                    order.refresh_from_db()
            except Exception:
                logger.exception("Stripe status check failed for %s", order.number)
        next_step = {"type": "none"}
        if order.status == EventTicketOrder.Status.PENDING:
            try:
                next_step = ticketing.start_payment(order, share_base=_share_base(order.event))
            except Exception:
                logger.exception("Could not resume payment for %s", order.number)
        return Response({"order": order_payload(order), "next": next_step})


class PublicOrderTestPayView(_Public):
    """POST /api/public/orders/{number}/test-pay/ — test mode only."""

    @method_decorator(safe_ratelimit(key="ip", rate="60/h", method="POST"))
    def post(self, request, number):
        order = _order(request, number)
        if order.provider != EventTicketOrder.Provider.MOCK:
            return Response({"detail": "Not a test order."}, status=status.HTTP_400_BAD_REQUEST)
        if request.data.get("outcome") == "fail":
            ticketing.mark_failed(order)
        else:
            ticketing.mark_paid(order)
        order.refresh_from_db()
        return Response({"order": order_payload(order)})


class PublicOrderRazorpayVerifyView(_Public):
    """POST /api/public/orders/{number}/razorpay/ — checkout.js success handler."""

    @method_decorator(safe_ratelimit(key="ip", rate="60/h", method="POST"))
    def post(self, request, number):
        order = _order(request, number)
        payment_id = str(request.data.get("razorpay_payment_id") or "")
        valid = payments.razorpay_signature_valid(
            order.razorpay_order_id,
            payment_id,
            str(request.data.get("razorpay_signature") or ""),
        )
        if not valid or str(request.data.get("razorpay_order_id") or "") != order.razorpay_order_id:
            return Response({"detail": "We couldn't verify this payment.", "code": "bad_signature"}, status=status.HTTP_400_BAD_REQUEST)
        ticketing.mark_paid(order, razorpay_payment_id=payment_id)
        order.refresh_from_db()
        return Response({"order": order_payload(order)})


class PublicOrderReceiptView(_Public):
    """GET /api/public/orders/{number}/receipt/?token= — printable receipt for a paid order."""

    @method_decorator(safe_ratelimit(key="ip", rate="300/h", method="GET"))
    def get(self, request, number):
        order = _order(request, number)
        if order.status not in ticketing.PAID_STATUSES or order.total_cents <= 0:
            return Response({"detail": "A receipt is available once a paid order is complete."}, status=status.HTTP_404_NOT_FOUND)
        return Response(ticketing.receipt_payload(order))


# ── Exhibitor booths ────────────────────────────────────────────────────────


class PublicBoothsView(_Public):
    """GET /api/public/events/{id}/booths/ — booth packages on sale."""

    @method_decorator(safe_ratelimit(key="ip", rate="300/h", method="GET"))
    def get(self, request, event_id):
        event = _event(request, event_id)
        ticketing.expire_stale_orders(event)
        settings_row = hosting.get_hosting_settings(event)
        account = ticketing.payout_account_for(event)
        packages = []
        for package in ticketing.active_booth_packages(event):
            remaining = ticketing.booths_remaining(package)
            packages.append(
                {
                    "id": str(package.id),
                    "name": package.name,
                    "description": package.description,
                    "tier": package.tier,
                    "price_cents": package.price_cents,
                    "includes": [str(x) for x in package.includes or []][:20],
                    "team_size": package.team_size,
                    "remaining": remaining if remaining is not None and remaining <= 5 else None,
                    "sold_out": remaining == 0,
                }
            )
        return Response(
            {
                "event": {
                    "id": str(event.id),
                    "name": event.name,
                    "start_date": event.start_date,
                    "end_date": event.end_date,
                    "venue_name": event.venue_name,
                    "city": event.city,
                    "cover_image": event.cover_image or "",
                    "workspace_name": getattr(event.workspace, "name", "") or "",
                },
                "currency": settings_row.currency,
                "fee_mode": settings_row.fee_mode,
                "gateway": account.gateway if account and account.can_take_payments else None,
                "test_mode": bool(account and account.is_test_mode),
                "consent": _public_consent(settings_row),
                "tax": _public_tax(settings_row),
                "packages": packages,
            }
        )


class BoothCompanySerializer(serializers.Serializer):
    company_name = serializers.CharField(max_length=200)
    website = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    description = serializers.CharField(max_length=2000, required=False, allow_blank=True, default="")


class BoothOrderCreateSerializer(serializers.Serializer):
    package_id = serializers.UUIDField()
    buyer = AttendeeSerializer()
    phone = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    company = BoothCompanySerializer()
    billing = BillingSerializer(required=False, default=dict)
    consents = serializers.DictField(child=serializers.BooleanField(), required=False, default=dict)


class PublicBoothQuoteView(_Public):
    """POST /api/public/events/{id}/booths/quote/ {package_id} — price with tax and fee."""

    @method_decorator(safe_ratelimit(key="ip", rate="300/h", method="POST"))
    def post(self, request, event_id):
        event = _event(request, event_id)
        package = ticketing.active_booth_packages(event).filter(id=parse_uuid(request.data.get("package_id"))).first()
        if package is None:
            return Response({"detail": "This package isn't available.", "code": "unknown_package"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            quote = ticketing.build_booth_quote(event, package)
        except ticketing.TicketingError as exc:
            return _error(exc)
        return Response(ticketing.quote_payload(quote))


class PublicBoothOrderCreateView(_Public):
    """POST /api/public/events/{id}/booth-orders/ — book a booth package."""

    @method_decorator(safe_ratelimit(key="ip", rate="20/h", method="POST"))
    def post(self, request, event_id):
        event = _event(request, event_id)
        data = BoothOrderCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        try:
            order = ticketing.create_booth_order(
                event,
                package_id=str(values["package_id"]),
                buyer={**values["buyer"], "phone": values["phone"]},
                company=values["company"],
                billing=values.get("billing") or {},
                consents=values["consents"],
            )
            next_step = ticketing.start_payment(order, share_base=_share_base(event))
        except ticketing.TicketingError as exc:
            return _error(exc)
        except payments.PaymentError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=status.HTTP_502_BAD_GATEWAY)
        except Exception:
            logger.exception("Booth checkout failed for event %s", event_id)
            return Response(
                {"detail": "Payment couldn't be started. Please try again.", "code": "gateway_error"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(
            {"order": order_payload(order), "access_token": order.access_token, "next": next_step},
            status=status.HTTP_201_CREATED,
        )


# ── Webhooks ────────────────────────────────────────────────────────────────


@method_decorator(csrf_exempt, name="dispatch")
class StripeTicketsWebhookView(_Public):
    def post(self, request):
        try:
            event = payments.stripe_parse_webhook(request.body, request.META.get("HTTP_STRIPE_SIGNATURE", ""))
        except Exception:
            return Response(status=status.HTTP_400_BAD_REQUEST)
        kind = event["type"]
        obj = event["data"]["object"]
        if kind in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
            order = EventTicketOrder.objects.filter(stripe_checkout_session_id=obj.get("id")).first()
            if order and obj.get("payment_status") == "paid":
                ticketing.mark_paid(order, stripe_payment_intent=str(obj.get("payment_intent") or ""))
        elif kind in ("checkout.session.expired", "checkout.session.async_payment_failed"):
            order = EventTicketOrder.objects.filter(stripe_checkout_session_id=obj.get("id")).first()
            if order:
                (ticketing.mark_expired if kind.endswith("expired") else ticketing.mark_failed)(order)
        elif kind == "charge.refunded":
            # Covers refunds made in the Stripe dashboard as well as ours (idempotent).
            intent = str(obj.get("payment_intent") or "")
            order = EventTicketOrder.objects.filter(stripe_payment_intent_id=intent).first() if intent else None
            if order:
                ticketing.sync_external_refund(order, int(obj.get("amount_refunded") or 0))
        elif kind == "account.updated":
            account = EventPayoutAccount.objects.filter(external_account_id=obj.get("id")).first()
            if account:
                payments.apply_stripe_account_state(account, obj)
        return Response({"received": True})


@method_decorator(csrf_exempt, name="dispatch")
class RazorpayTicketsWebhookView(_Public):
    def post(self, request):
        if not payments.razorpay_webhook_valid(request.body, request.META.get("HTTP_X_RAZORPAY_SIGNATURE", "")):
            return Response(status=status.HTTP_400_BAD_REQUEST)
        try:
            body = json.loads(request.body or b"{}")
        except ValueError:
            return Response(status=status.HTTP_400_BAD_REQUEST)
        kind = body.get("event", "")
        payment = ((body.get("payload") or {}).get("payment") or {}).get("entity") or {}
        order_id = payment.get("order_id") or (((body.get("payload") or {}).get("order") or {}).get("entity") or {}).get("id")
        order = EventTicketOrder.objects.filter(razorpay_order_id=order_id).first() if order_id else None
        if order is None and payment.get("id"):
            order = EventTicketOrder.objects.filter(razorpay_payment_id=payment["id"]).first()
        if order:
            if kind in ("order.paid", "payment.captured"):
                ticketing.mark_paid(order, razorpay_payment_id=str(payment.get("id") or ""))
            elif kind == "payment.failed":
                # Razorpay lets the buyer retry in the same checkout window, and the
                # order page can reopen it, so one failed attempt doesn't end the order.
                # The hold expires it as usual if they never succeed.
                logger.info("Razorpay payment attempt failed for %s; order stays open", order.number)
            elif kind == "refund.processed":
                # Refunds made in the Razorpay dashboard as well as ours (idempotent).
                ticketing.sync_external_refund(order, int(payment.get("amount_refunded") or 0))
        return Response({"received": True})
