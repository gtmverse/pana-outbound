"""Organiser APIs for ticketing: ticket types, promo codes, orders, refunds and payouts."""

import re
import logging

from django.conf import settings
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, serializers, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.exhibitors import EventBoothPackage
from apps.events.models.hosting import (
    EventParticipant,
    EventPayoutAccount,
    EventPromoCode,
    EventRefundRequest,
    EventTicketOrder,
    EventTicketType,
)
from apps.events.services import hosting, payments, ticketing
from common.mixins import EventContentPermissionMixin, WorkspaceAdminWriteMixin

from .hosting_views import _owned_event

logger = logging.getLogger(__name__)


def _ticketing_error(exc):
    body = {"detail": exc.message, "code": exc.code}
    if getattr(exc, "field", None):
        body["field"] = exc.field
    return Response(body, status=status.HTTP_400_BAD_REQUEST)


# ── Ticket types ────────────────────────────────────────────────────────────


class TicketTypeSerializer(serializers.ModelSerializer):
    sold = serializers.SerializerMethodField()
    remaining = serializers.SerializerMethodField()
    on_sale = serializers.SerializerMethodField()

    class Meta:
        model = EventTicketType
        fields = (
            "id", "name", "description", "price_cents", "currency", "quantity",
            "min_per_order", "max_per_order", "sales_start", "sales_end",
            "is_active", "is_hidden", "sort_order", "sold", "remaining", "on_sale",
        )
        read_only_fields = ("id", "currency", "sold", "remaining", "on_sale")

    def get_sold(self, obj):
        return ticketing.tickets_sold(obj)

    def get_remaining(self, obj):
        return ticketing.tickets_remaining(obj)

    def get_on_sale(self, obj):
        return ticketing.on_sale_state(obj)

    def validate(self, attrs):
        lo = attrs.get("min_per_order", getattr(self.instance, "min_per_order", 1))
        hi = attrs.get("max_per_order", getattr(self.instance, "max_per_order", 10))
        if lo < 1 or hi < lo:
            raise serializers.ValidationError({"max_per_order": "The maximum must be at least the minimum (1 or more)."})
        start = attrs.get("sales_start", getattr(self.instance, "sales_start", None))
        end = attrs.get("sales_end", getattr(self.instance, "sales_end", None))
        if start and end and end <= start:
            raise serializers.ValidationError({"sales_end": "Sales must end after they start."})
        if self.instance is not None and "price_cents" in attrs and attrs["price_cents"] != self.instance.price_cents:
            if ticketing.tickets_sold(self.instance) or ticketing.tickets_held(self.instance):
                raise serializers.ValidationError({"price_cents": "The price can't change once tickets have been sold."})
        return attrs


def _require_payouts_for_paid(event, price_cents):
    if not price_cents:
        return None
    account = ticketing.payout_account_for(event)
    if account is None or not account.can_take_payments:
        return Response(
            {"detail": "Set up payouts before selling paid tickets.", "code": "payouts_inactive"},
            status=status.HTTP_409_CONFLICT,
        )
    return None


class TicketTypeListCreateView(EventContentPermissionMixin, generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = TicketTypeSerializer
    pagination_class = None

    def get_required_permission_action(self):
        return "edit" if self.request.method == "POST" else "read"

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        ticketing.expire_stale_orders(event)
        return EventTicketType.objects.filter(event=event)

    def create(self, request, *args, **kwargs):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        blocked = _require_payouts_for_paid(event, serializer.validated_data.get("price_cents", 0))
        if blocked:
            return blocked
        currency = hosting.get_hosting_settings(event).currency
        serializer.save(event=event, currency=currency)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class TicketTypeDetailView(EventContentPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = TicketTypeSerializer
    lookup_url_kwarg = "ticket_type_id"

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        return EventTicketType.objects.filter(event=event)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        if "price_cents" in request.data:
            blocked = _require_payouts_for_paid(instance.event, int(request.data.get("price_cents") or 0))
            if blocked:
                return blocked
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if ticketing.tickets_sold(instance) or ticketing.tickets_held(instance) or instance.participants.exists():
            return Response(
                {"detail": "This ticket type has orders. Turn it off instead of deleting it.", "code": "has_orders"},
                status=status.HTTP_409_CONFLICT,
            )
        return super().destroy(request, *args, **kwargs)


# ── Promo codes ─────────────────────────────────────────────────────────────


class PromoCodeSerializer(serializers.ModelSerializer):
    ticket_type_ids = serializers.PrimaryKeyRelatedField(
        source="ticket_types", many=True, queryset=EventTicketType.objects.all(), required=False
    )

    class Meta:
        model = EventPromoCode
        fields = (
            "id", "code", "percent_off", "amount_off_cents", "max_uses", "times_used",
            "valid_from", "valid_until", "ticket_type_ids", "is_active", "created_at",
        )
        read_only_fields = ("id", "times_used", "created_at")

    def validate_code(self, value):
        value = (value or "").strip().upper()
        if not value or len(value) > 40 or not value.replace("-", "").replace("_", "").isalnum():
            raise serializers.ValidationError("Use letters, numbers, - or _ (up to 40).")
        event = self.context["event"]
        clash = EventPromoCode.objects.filter(event=event, code__iexact=value)
        if self.instance is not None:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("This event already has that code.")
        return value

    def validate(self, attrs):
        percent = attrs.get("percent_off", getattr(self.instance, "percent_off", None))
        amount = attrs.get("amount_off_cents", getattr(self.instance, "amount_off_cents", None))
        if bool(percent) == bool(amount):
            raise serializers.ValidationError({"percent_off": "Set either a percentage or an amount off."})
        if percent and not 1 <= percent <= 100:
            raise serializers.ValidationError({"percent_off": "Use 1 to 100."})
        event = self.context["event"]
        for ticket_type in attrs.get("ticket_types", []):
            if ticket_type.event_id != event.id:
                raise serializers.ValidationError({"ticket_type_ids": "Choose tickets from this event."})
        return attrs


class PromoCodeListCreateView(EventContentPermissionMixin, generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = PromoCodeSerializer
    pagination_class = None

    def get_required_permission_action(self):
        return "edit" if self.request.method == "POST" else "read"

    def _event(self):
        return _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "event": self._event()}

    def get_queryset(self):
        return EventPromoCode.objects.filter(event=self._event()).prefetch_related("ticket_types")

    def perform_create(self, serializer):
        serializer.save(event=self._event())


class PromoCodeDetailView(EventContentPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = PromoCodeSerializer
    lookup_url_kwarg = "promo_code_id"

    def _event(self):
        return _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "event": self._event()}

    def get_queryset(self):
        return EventPromoCode.objects.filter(event=self._event())


# ── Orders ──────────────────────────────────────────────────────────────────


class OrderSerializer(serializers.ModelSerializer):
    tickets = serializers.SerializerMethodField()
    promo_code = serializers.CharField(source="promo_code.code", default="", read_only=True)
    booth_package_name = serializers.CharField(source="booth_package.name", default="", read_only=True)
    exhibitor_id = serializers.UUIDField(read_only=True)
    receipt_url = serializers.SerializerMethodField()

    class Meta:
        model = EventTicketOrder
        fields = (
            "id", "number", "kind", "status", "provider", "buyer_first_name", "buyer_last_name",
            "buyer_email", "buyer_phone", "items", "promo_code", "currency", "subtotal_cents",
            "discount_cents", "platform_fee_cents", "fee_mode", "tax_cents", "tax_name",
            "tax_rate", "tax_inclusive", "total_cents", "organizer_amount_cents", "refunded_cents",
            "invoice_number", "billing", "booth_details", "booth_package_name", "exhibitor_id",
            "receipt_url", "paid_at", "created_at", "tickets", "external_order_id", "external_payment",
        )

    def get_receipt_url(self, obj):
        if obj.status in ticketing.PAID_STATUSES and obj.total_cents:
            return ticketing.receipt_url(obj)
        return ""

    def get_tickets(self, obj):
        if not self.context.get("with_tickets"):
            return None
        return [
            {
                "id": str(p.id),
                "name": p.display_name,
                "email": p.email,
                "ticket_type": p.ticket_type.name if p.ticket_type_id else "",
                "status": p.status,
                "ticket_code": p.ticket_code,
                "transfer_history": p.transfer_history or [],
                "refund_amount_cents": ticketing.ticket_refund_amount(p) if p.status != "cancelled" else 0,
            }
            for p in obj.participants.select_related("ticket_type", "order")
        ]


class OrderPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


class OrderListView(EventContentPermissionMixin, generics.ListAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = OrderSerializer
    pagination_class = OrderPagination

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        ticketing.expire_stale_orders(event)
        qs = EventTicketOrder.objects.filter(event=event).select_related("promo_code")
        q = (self.request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(number__icontains=q)
                | Q(buyer_email__icontains=q)
                | Q(buyer_first_name__icontains=q)
                | Q(buyer_last_name__icontains=q)
            )
        state = (self.request.query_params.get("status") or "").strip()
        if state:
            qs = qs.filter(status__in=state.split(","))
        kind = (self.request.query_params.get("kind") or "").strip()
        if kind in EventTicketOrder.Kind.values:
            qs = qs.filter(kind=kind)
        return qs


class OrderDetailView(EventContentPermissionMixin, generics.RetrieveAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = OrderSerializer
    lookup_url_kwarg = "order_id"

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "with_tickets": True}

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        return EventTicketOrder.objects.filter(event=event).select_related("promo_code")


class OrderRefundView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id, order_id):
        event = _owned_event(workspace_id, event_id)
        order = get_object_or_404(EventTicketOrder, event=event, id=order_id)
        amount = request.data.get("amount_cents")
        refunded_before = order.refunded_cents
        try:
            order = ticketing.refund(order, None if amount in (None, "") else int(amount))
            ticketing.send_refund_notice(order, amount_cents=order.refunded_cents - refunded_before)
        except ticketing.TicketingError as exc:
            return _ticketing_error(exc)
        except (ValueError, TypeError):
            return Response({"detail": "Enter the refund amount in minor units."}, status=status.HTTP_400_BAD_REQUEST)
        except payments.PaymentError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=status.HTTP_502_BAD_GATEWAY)
        except Exception:
            logger.exception("Refund failed for order %s", order.number)
            return Response(
                {"detail": "The payment provider refused the refund. Nothing was changed.", "code": "gateway_error"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(OrderSerializer(order, context={"with_tickets": True}).data)


def _gateway_error_response(exc, order):
    if isinstance(exc, ticketing.TicketingError):
        return _ticketing_error(exc)
    if isinstance(exc, payments.PaymentError):
        return Response({"detail": exc.message, "code": exc.code}, status=status.HTTP_502_BAD_GATEWAY)
    logger.exception("Refund failed for order %s", order.number)
    return Response(
        {"detail": "The payment provider refused the refund. Nothing was changed.", "code": "gateway_error"},
        status=status.HTTP_502_BAD_GATEWAY,
    )


class OrderTicketRefundView(EventContentPermissionMixin, APIView):
    """POST .../orders/{order_id}/tickets/{participant_id}/refund/ — refund and cancel one ticket."""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id, order_id, participant_id):
        event = _owned_event(workspace_id, event_id)
        order = get_object_or_404(EventTicketOrder, event=event, id=order_id)
        participant = get_object_or_404(EventParticipant, order=order, id=participant_id)
        try:
            amount = ticketing.refund_ticket(participant)
        except Exception as exc:  # noqa: BLE001 - mapped to a response
            return _gateway_error_response(exc, order)
        order.refresh_from_db()
        ticketing.send_refund_notice(
            order, amount_cents=amount, reason=f"Refunded ticket: {participant.display_name}."
        )
        # A pending request for this ticket is answered by the refund.
        for pending in EventRefundRequest.objects.filter(participant=participant, status=EventRefundRequest.Status.PENDING):
            pending.status = EventRefundRequest.Status.APPROVED
            pending.amount_cents = 0
            pending.decided_by = request.user
            pending.save(update_fields=["status", "amount_cents", "decided_by", "updated_at"])
        order.refresh_from_db()
        return Response(OrderSerializer(order, context={"with_tickets": True}).data)


# ── Refund requests ─────────────────────────────────────────────────────────


class RefundRequestSerializer(serializers.ModelSerializer):
    order_id = serializers.UUIDField(read_only=True)
    order_number = serializers.CharField(source="order.number", read_only=True)
    currency = serializers.CharField(source="order.currency", read_only=True)
    holder_name = serializers.CharField(source="participant.display_name", read_only=True)
    holder_email = serializers.CharField(source="participant.email", read_only=True)
    ticket_type = serializers.CharField(source="participant.ticket_type.name", default="", read_only=True)
    estimated_amount_cents = serializers.SerializerMethodField()
    decided_by_name = serializers.SerializerMethodField()

    class Meta:
        model = EventRefundRequest
        fields = (
            "id", "status", "reason", "amount_cents", "decision_note", "decided_at", "created_at",
            "order_id", "order_number", "currency", "holder_name", "holder_email", "ticket_type",
            "estimated_amount_cents", "decided_by_name",
        )

    def get_estimated_amount_cents(self, obj):
        if obj.status != EventRefundRequest.Status.PENDING:
            return obj.amount_cents
        return ticketing.ticket_refund_amount(obj.participant)

    def get_decided_by_name(self, obj):
        user = obj.decided_by
        if user is None:
            return ""
        return (getattr(user, "get_full_name", lambda: "")() or user.email or "").strip()


class RefundRequestListView(EventContentPermissionMixin, generics.ListAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = RefundRequestSerializer
    pagination_class = None

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        qs = EventRefundRequest.objects.filter(event=event).select_related(
            "order", "participant", "participant__ticket_type", "participant__order", "decided_by"
        )
        state = (self.request.query_params.get("status") or "").strip()
        if state:
            qs = qs.filter(status__in=state.split(","))
        return qs[:200]


class RefundRequestDecisionView(EventContentPermissionMixin, APIView):
    """POST .../refund-requests/{id}/{approve|decline}/ {note}"""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id, request_id, decision):
        event = _owned_event(workspace_id, event_id)
        refund_request = get_object_or_404(EventRefundRequest, event=event, id=request_id)
        note = str(request.data.get("note") or "")
        try:
            if decision == "approve":
                refund_request = ticketing.approve_refund_request(refund_request, user=request.user, note=note)
            elif decision == "decline":
                refund_request = ticketing.decline_refund_request(refund_request, user=request.user, note=note)
            else:
                return Response({"detail": "Unknown decision."}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:  # noqa: BLE001 - mapped to a response
            return _gateway_error_response(exc, refund_request.order)
        return Response(RefundRequestSerializer(refund_request).data)


# ── Booth packages ──────────────────────────────────────────────────────────


class BoothPackageSerializer(serializers.ModelSerializer):
    sold = serializers.SerializerMethodField()
    remaining = serializers.SerializerMethodField()

    class Meta:
        model = EventBoothPackage
        fields = (
            "id", "name", "description", "tier", "price_cents", "currency", "quantity",
            "includes", "team_size", "is_active", "sort_order", "sold", "remaining",
        )
        read_only_fields = ("id", "currency", "sold", "remaining")

    def get_sold(self, obj):
        return ticketing.booths_sold(obj)

    def get_remaining(self, obj):
        return ticketing.booths_remaining(obj)

    def validate_includes(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("List what the package includes, one line each.")
        return [str(x).strip()[:200] for x in value if str(x).strip()][:20]

    def validate(self, attrs):
        if self.instance is not None and "price_cents" in attrs and attrs["price_cents"] != self.instance.price_cents:
            if ticketing.booths_sold(self.instance) or ticketing.booths_held(self.instance):
                raise serializers.ValidationError({"price_cents": "The price can't change once a booth has been sold."})
        return attrs


class BoothPackageListCreateView(EventContentPermissionMixin, generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = BoothPackageSerializer
    pagination_class = None

    def get_required_permission_action(self):
        return "edit" if self.request.method == "POST" else "read"

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        ticketing.expire_stale_orders(event)
        return EventBoothPackage.objects.filter(event=event)

    def create(self, request, *args, **kwargs):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        blocked = _require_payouts_for_paid(event, serializer.validated_data.get("price_cents", 0))
        if blocked:
            return blocked
        serializer.save(event=event, currency=hosting.get_hosting_settings(event).currency)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class BoothPackageDetailView(EventContentPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = BoothPackageSerializer
    lookup_url_kwarg = "package_id"

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        return EventBoothPackage.objects.filter(event=event)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        if "price_cents" in request.data:
            blocked = _require_payouts_for_paid(instance.event, int(request.data.get("price_cents") or 0))
            if blocked:
                return blocked
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.orders.exists():
            return Response(
                {"detail": "This package has orders. Turn it off instead of deleting it.", "code": "has_orders"},
                status=status.HTTP_409_CONFLICT,
            )
        return super().destroy(request, *args, **kwargs)


class TicketSalesSummaryView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        summary = ticketing.sales_summary(event)
        account = ticketing.payout_account_for(event)
        summary["payouts"] = _payout_payload(account)
        summary["fee_mode"] = hosting.get_hosting_settings(event).fee_mode
        summary["fee_percent"] = settings.EVENT_TICKET_FEE_PERCENT
        return Response(summary)


# ── Payout account (workspace) ──────────────────────────────────────────────


def _payout_payload(account):
    if account is None:
        return {"status": "not_started", "gateway": None}
    details = account.details or {}
    return {
        "status": account.status,
        "gateway": account.gateway,
        "is_test_mode": account.is_test_mode,
        "can_take_payments": account.can_take_payments,
        "business_name": account.business_name,
        "contact_email": account.contact_email,
        "country": account.country,
        "account_hint": details.get("account_number", ""),
        "currencies": sorted(payments.supported_currencies(account.gateway) or []) or None,
        "updated_at": account.updated_at,
    }


class PayoutStartSerializer(serializers.Serializer):
    gateway = serializers.ChoiceField(choices=EventPayoutAccount.Gateway.choices)
    business_name = serializers.CharField(max_length=200)
    contact_email = serializers.EmailField()
    country = serializers.CharField(max_length=2, required=False, allow_blank=True, default="")
    # Razorpay Route onboarding
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    business_type = serializers.ChoiceField(
        choices=["individual", "proprietorship", "partnership", "private_limited", "public_limited", "llp", "trust", "society", "ngo"],
        required=False,
    )
    contact_name = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    street = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    city = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    state = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    postal_code = serializers.CharField(max_length=10, required=False, allow_blank=True, default="")
    pan = serializers.CharField(max_length=10, required=False, allow_blank=True, default="")
    account_number = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    ifsc = serializers.CharField(max_length=11, required=False, allow_blank=True, default="")
    beneficiary_name = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if attrs["gateway"] == EventPayoutAccount.Gateway.RAZORPAY:
            required = ["phone", "business_type", "contact_name", "street", "city", "state", "postal_code", "pan", "account_number", "ifsc", "beneficiary_name"]
            missing = [f for f in required if not attrs.get(f)]
            if missing:
                raise serializers.ValidationError({f: "Required for Razorpay." for f in missing})
            # Catch format mistakes here: Razorpay rejects them with a vague error.
            for key in ("pan", "ifsc"):
                attrs[key] = attrs[key].strip().upper().replace(" ", "")
            attrs["account_number"] = attrs["account_number"].strip().replace(" ", "")
            attrs["postal_code"] = attrs["postal_code"].strip()
            attrs["phone"] = re.sub(r"[^0-9]", "", attrs["phone"])[-10:]
            errors = {}
            if not re.fullmatch(r"[A-Z]{5}[0-9]{4}[A-Z]", attrs["pan"]):
                errors["pan"] = "Enter a valid 10-character PAN, like ABCDE1234F."
            if not re.fullmatch(r"[A-Z]{4}0[A-Z0-9]{6}", attrs["ifsc"]):
                errors["ifsc"] = "Enter a valid 11-character IFSC, like HDFC0001234."
            if not re.fullmatch(r"[0-9]{9,18}", attrs["account_number"]):
                errors["account_number"] = "Bank account numbers are 9 to 18 digits."
            if not re.fullmatch(r"[1-9][0-9]{5}", attrs["postal_code"]):
                errors["postal_code"] = "Enter a 6-digit PIN code."
            if not re.fullmatch(r"[6-9][0-9]{9}", attrs["phone"]):
                errors["phone"] = "Enter a 10-digit Indian mobile number."
            if errors:
                raise serializers.ValidationError(errors)
        return attrs


class PayoutAccountView(WorkspaceAdminWriteMixin, APIView):
    """GET status; POST start onboarding; workspace admins only for changes."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        account = EventPayoutAccount.objects.filter(workspace_id=workspace_id).first()
        if account and account.status != EventPayoutAccount.Status.ACTIVE:
            payments.refresh_status(account)
        return Response(_payout_payload(account))

    def post(self, request, workspace_id):
        data = PayoutStartSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        account = EventPayoutAccount.objects.filter(workspace_id=workspace_id).first()
        if account and account.gateway != values["gateway"]:
            if EventTicketOrder.objects.filter(workspace_id=workspace_id, status=EventTicketOrder.Status.PENDING).exists():
                return Response(
                    {"detail": "Wait for pending orders to finish before switching gateway.", "code": "pending_orders"},
                    status=status.HTTP_409_CONFLICT,
                )
            account.delete()
            account = None
        if account is None:
            account = EventPayoutAccount(workspace_id=workspace_id, gateway=values["gateway"])
        elif account.is_test_mode and payments.gateway_is_live(account.gateway):
            # Connected before keys were configured: drop the placeholder so it onboards for real.
            account.is_test_mode = False
            account.external_account_id = ""
            account.status = EventPayoutAccount.Status.NOT_STARTED
            account.charges_enabled = False
            account.payouts_enabled = False
            account.details = {k: v for k, v in (account.details or {}).items() if k != "product_id"}
        account.business_name = values["business_name"]
        account.contact_email = values["contact_email"]
        account.country = (values.get("country") or "").upper()[:2]
        account.save()

        try:
            if account.gateway == EventPayoutAccount.Gateway.STRIPE:
                app_base = (request.data.get("return_url") or "").strip()
                link = payments.stripe_onboarding_link(account, return_url=app_base, refresh_url=app_base)
                return Response({**_payout_payload(account), "onboarding_url": link})
            payments.razorpay_onboard(account, {**values, "email": values["contact_email"], "legal_business_name": values["business_name"]})
        except payments.PaymentError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=status.HTTP_502_BAD_GATEWAY)
        except Exception:
            logger.exception("Payout onboarding failed for workspace %s", workspace_id)
            return Response(
                {"detail": "The payment provider couldn't start onboarding. Please try again.", "code": "gateway_error"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        account.refresh_from_db()
        return Response(_payout_payload(account))

    def delete(self, request, workspace_id):
        """Disconnect the payout account. Paid tickets stop selling until one is connected again."""
        account = EventPayoutAccount.objects.filter(workspace_id=workspace_id).first()
        if account is None:
            return Response(_payout_payload(None))
        if EventTicketOrder.objects.filter(workspace_id=workspace_id, status=EventTicketOrder.Status.PENDING).exists():
            return Response(
                {"detail": "Wait for pending orders to finish before disconnecting.", "code": "pending_orders"},
                status=status.HTTP_409_CONFLICT,
            )
        account.delete()
        return Response(_payout_payload(None))
