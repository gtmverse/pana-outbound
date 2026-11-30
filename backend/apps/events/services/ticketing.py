"""Ticket sales for owned events: pricing, holds, orders, payment and refunds."""

from __future__ import annotations

import logging
import secrets
from dataclasses import dataclass
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.db.models import F, Q, Sum
from django.utils import timezone

from apps.events.models.exhibitors import EventBoothPackage
from apps.events.models.hosting import (
    EventHostingSettings,
    EventInvoiceSequence,
    EventParticipant,
    EventPayoutAccount,
    EventPromoCode,
    EventRefundRequest,
    EventTicketOrder,
    EventTicketType,
)
from apps.events.services import hosting, payments

logger = logging.getLogger(__name__)

Status = EventTicketOrder.Status
Provider = EventTicketOrder.Provider
Kind = EventTicketOrder.Kind
PAID_STATUSES = (Status.PAID, Status.PARTIALLY_REFUNDED, Status.REFUNDED)

# Currencies without minor units.
ZERO_DECIMAL = {"JPY", "KRW"}


class TicketingError(Exception):
    def __init__(self, message: str, code: str = "invalid", field: str | None = None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.field = field


# ── Holds and availability ──────────────────────────────────────────────────


def expire_stale_orders(event=None) -> int:
    qs = EventTicketOrder.objects.filter(status=Status.PENDING, expires_at__lt=timezone.now())
    if event is not None:
        qs = qs.filter(event=event)
    return qs.update(status=Status.EXPIRED, updated_at=timezone.now())


def lock_event(event) -> None:
    """Serialise seat-taking for one event (call inside a transaction).

    Two buyers taking the last seat at the same moment both passed the
    availability check before either order existed; holding the settings row
    makes the second one wait and then see the first one's hold.
    """
    hosting.get_hosting_settings(event)
    EventHostingSettings.objects.select_for_update().filter(event=event).first()


def _held_orders(event, kind=Kind.TICKETS):
    return EventTicketOrder.objects.filter(
        event=event, kind=kind, status=Status.PENDING, expires_at__gte=timezone.now()
    )


def tickets_held(ticket_type: EventTicketType) -> int:
    total = 0
    for items in _held_orders(ticket_type.event).values_list("items", flat=True):
        for item in items or []:
            if item.get("ticket_type_id") == str(ticket_type.id):
                total += int(item.get("quantity") or 0)
    return total


def tickets_sold(ticket_type: EventTicketType) -> int:
    return EventParticipant.objects.filter(ticket_type=ticket_type).exclude(
        status__in=[EventParticipant.Status.CANCELLED]
    ).count()


def tickets_remaining(ticket_type: EventTicketType) -> int | None:
    if ticket_type.quantity is None:
        return None
    return max(ticket_type.quantity - tickets_sold(ticket_type) - tickets_held(ticket_type), 0)


def event_seats_remaining(event) -> int | None:
    left = hosting.seats_left(event)
    if left is None:
        return None
    held = sum(
        int(item.get("quantity") or 0)
        for items in _held_orders(event).values_list("items", flat=True)
        for item in items or []
    )
    return max(left - held, 0)


def active_ticket_types(event):
    return EventTicketType.objects.filter(event=event, is_active=True)


def event_sells_tickets(event) -> bool:
    return active_ticket_types(event).exists()


def on_sale_state(ticket_type: EventTicketType, now=None) -> str:
    now = now or timezone.now()
    if not ticket_type.is_active:
        return "inactive"
    if ticket_type.sales_start and now < ticket_type.sales_start:
        return "not_started"
    if ticket_type.sales_end and now > ticket_type.sales_end:
        return "ended"
    remaining = tickets_remaining(ticket_type)
    if remaining == 0:
        return "sold_out"
    return "on_sale"


# ── Money ───────────────────────────────────────────────────────────────────


def platform_fee(net_cents: int, paid_tickets: int, currency: str) -> int:
    if net_cents <= 0:
        return 0
    pct = Decimal(str(getattr(settings, "EVENT_TICKET_FEE_PERCENT", 2.5)))
    fixed = int(getattr(settings, "EVENT_TICKET_FEE_FIXED_MINOR", 0)) * paid_tickets
    fee = (Decimal(net_cents) * pct / Decimal(100)).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    return min(int(fee) + fixed, net_cents)


@dataclass
class Quote:
    items: list[dict]
    subtotal: int
    discount: int
    fee: int
    total: int
    organizer: int
    currency: str
    fee_mode: str
    promo: EventPromoCode | None
    ticket_count: int
    tax: int = 0
    tax_name: str = ""
    tax_rate: Decimal = Decimal(0)
    tax_inclusive: bool = False


def tax_for(net_cents: int, hosting_settings: EventHostingSettings) -> tuple[int, bool]:
    """(tax, inclusive). Inclusive tax is already inside the price; exclusive tax is added."""
    rate = Decimal(str(hosting_settings.tax_rate or 0))
    if not hosting_settings.tax_enabled or rate <= 0 or net_cents <= 0:
        return 0, bool(hosting_settings.tax_inclusive)
    if hosting_settings.tax_inclusive:
        tax = Decimal(net_cents) * rate / (Decimal(100) + rate)
    else:
        tax = Decimal(net_cents) * rate / Decimal(100)
    return int(tax.quantize(Decimal(1), rounding=ROUND_HALF_UP)), bool(hosting_settings.tax_inclusive)


def _finish_quote(hosting_settings, items, subtotal, discount, paid_count, promo, count) -> Quote:
    """Apply tax and the platform fee to a priced cart."""
    currency = hosting_settings.currency
    net = max(subtotal - discount, 0)
    tax, inclusive = tax_for(net, hosting_settings)
    base = net if inclusive else net + tax
    # The platform fee is charged on the ticket price, never on tax.
    fee = platform_fee(net - tax if inclusive else net, paid_count, currency)
    if hosting_settings.fee_mode == EventHostingSettings.FeeMode.PASS:
        total, organizer = base + fee, base
    else:
        total, organizer = base, base - fee
    return Quote(
        items,
        subtotal,
        discount,
        fee,
        total,
        organizer,
        currency,
        hosting_settings.fee_mode,
        promo,
        count,
        tax=tax,
        tax_name=(hosting_settings.tax_name or "Tax") if tax else "",
        tax_rate=Decimal(str(hosting_settings.tax_rate or 0)) if tax else Decimal(0),
        tax_inclusive=inclusive if tax else False,
    )


def _promo_for(event, code: str) -> EventPromoCode:
    promo = EventPromoCode.objects.filter(event=event, code__iexact=(code or "").strip(), is_active=True).first()
    now = timezone.now()
    if (
        promo is None
        or (promo.valid_from and now < promo.valid_from)
        or (promo.valid_until and now > promo.valid_until)
        or (promo.max_uses is not None and promo.times_used >= promo.max_uses)
    ):
        raise TicketingError("This promo code isn't valid.", code="invalid_promo", field="promo_code")
    return promo


def build_quote(event, selections: list[dict], promo_code: str = "") -> Quote:
    """Price a cart: [{ticket_type_id, quantity}]. Raises TicketingError on bad input."""
    hosting_settings = hosting.get_hosting_settings(event)
    types = {str(t.id): t for t in active_ticket_types(event)}
    items, subtotal, count, paid_count = [], 0, 0, 0
    for sel in selections:
        qty = int(sel.get("quantity") or 0)
        if qty <= 0:
            continue
        ticket_type = types.get(str(sel.get("ticket_type_id")))
        if ticket_type is None:
            raise TicketingError("One of these tickets is no longer available.", code="unknown_ticket")
        state = on_sale_state(ticket_type)
        if state != "on_sale":
            label = {"not_started": "isn't on sale yet", "ended": "is no longer on sale", "sold_out": "is sold out"}.get(state, "isn't available")
            raise TicketingError(f"{ticket_type.name} {label}.", code=f"ticket_{state}")
        if qty < ticket_type.min_per_order or qty > ticket_type.max_per_order:
            raise TicketingError(
                f"Choose between {ticket_type.min_per_order} and {ticket_type.max_per_order} {ticket_type.name} tickets.",
                code="quantity_out_of_range",
            )
        remaining = tickets_remaining(ticket_type)
        if remaining is not None and qty > remaining:
            raise TicketingError(f"Only {remaining} {ticket_type.name} tickets are left.", code="not_enough_tickets")
        items.append(
            {
                "ticket_type_id": str(ticket_type.id),
                "name": ticket_type.name,
                "unit_price_cents": ticket_type.price_cents,
                "quantity": qty,
            }
        )
        subtotal += ticket_type.price_cents * qty
        count += qty
        if ticket_type.price_cents > 0:
            paid_count += qty
    if not items:
        raise TicketingError("Choose at least one ticket.", code="empty_cart")

    seats = event_seats_remaining(event)
    if seats is not None and count > seats:
        raise TicketingError(
            "There aren't enough spots left." if seats else "This event is sold out.",
            code="event_full",
        )

    promo, discount = None, 0
    if (promo_code or "").strip():
        promo = _promo_for(event, promo_code)
        allowed = {str(pk) for pk in promo.ticket_types.values_list("id", flat=True)}
        eligible = sum(
            i["unit_price_cents"] * i["quantity"] for i in items if not allowed or i["ticket_type_id"] in allowed
        )
        if eligible <= 0:
            raise TicketingError("This promo code doesn't apply to these tickets.", code="promo_not_applicable", field="promo_code")
        if promo.percent_off:
            discount = int((Decimal(eligible) * Decimal(promo.percent_off) / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        elif promo.amount_off_cents:
            discount = min(promo.amount_off_cents, eligible)
    return _finish_quote(hosting_settings, items, subtotal, discount, paid_count, promo, count)


def quote_payload(quote: Quote) -> dict:
    return {
        "items": quote.items,
        "currency": quote.currency,
        "subtotal_cents": quote.subtotal,
        "discount_cents": quote.discount,
        "fee_cents": quote.fee if quote.fee_mode == EventHostingSettings.FeeMode.PASS else 0,
        "tax_cents": quote.tax,
        "tax_name": quote.tax_name,
        "tax_rate": float(quote.tax_rate),
        "tax_inclusive": quote.tax_inclusive,
        "total_cents": quote.total,
        "ticket_count": quote.ticket_count,
    }


# ── Orders ──────────────────────────────────────────────────────────────────


def _order_number() -> str:
    while True:
        number = f"ORD-{secrets.token_hex(4).upper()}"
        if not EventTicketOrder.objects.filter(number=number).exists():
            return number


def payout_account_for(event) -> EventPayoutAccount | None:
    return EventPayoutAccount.objects.filter(workspace_id=event.workspace_id).first()


def _validate_attendees(quote: Quote, attendees: list[dict], buyer: dict) -> list[dict]:
    """One attendee per ticket; missing details fall back to the buyer for the first ticket."""
    expected = []
    for item in quote.items:
        expected += [item["ticket_type_id"]] * item["quantity"]
    rows = list(attendees or [])
    if not rows:
        rows = [{}] * len(expected)
    if len(rows) != len(expected):
        raise TicketingError("Add details for each ticket.", code="attendee_count")
    out = []
    for index, (ticket_type_id, row) in enumerate(zip(expected, rows)):
        first = (row.get("first_name") or "").strip() or (buyer["first_name"] if index == 0 else "")
        email = (row.get("email") or "").strip().lower() or (buyer["email"] if index == 0 else "")
        if not first or not email:
            raise TicketingError(f"Add a name and email for ticket {index + 1}.", code="attendee_details")
        out.append(
            {
                "ticket_type_id": ticket_type_id,
                "first_name": first[:150],
                "last_name": ((row.get("last_name") or "").strip() or (buyer["last_name"] if index == 0 else ""))[:150],
                "email": email,
                "company": (row.get("company") or "").strip()[:150],
                "job_title": (row.get("job_title") or "").strip()[:150],
            }
        )
    emails = [a["email"] for a in out]
    if len(set(emails)) != len(emails):
        raise TicketingError("Each ticket needs a different email address.", code="duplicate_attendee")
    return out


def _clean_buyer(buyer: dict) -> dict:
    buyer = {
        "first_name": (buyer.get("first_name") or "").strip()[:150],
        "last_name": (buyer.get("last_name") or "").strip()[:150],
        "email": (buyer.get("email") or "").strip().lower(),
        "phone": (buyer.get("phone") or "").strip()[:50],
    }
    if not buyer["first_name"] or not buyer["email"]:
        raise TicketingError("Enter your name and email.", code="buyer_details")
    return buyer


def _clean_billing(billing: dict | None) -> dict:
    billing = billing or {}
    out = {
        "company": (billing.get("company") or "").strip()[:200],
        "tax_id": (billing.get("tax_id") or "").strip()[:50],
        "address": (billing.get("address") or "").strip()[:500],
    }
    return {k: v for k, v in out.items() if v}


def _payment_provider(event, quote: Quote):
    """(provider, payout account) for a quote; raises when paid sales aren't possible."""
    if quote.total <= 0:
        return Provider.FREE, None
    account = payout_account_for(event)
    if account is None or not account.can_take_payments:
        raise TicketingError("Paid tickets aren't available yet. Please contact the organiser.", code="payouts_inactive")
    allowed = payments.supported_currencies(account.gateway)
    if allowed and quote.currency not in allowed:
        raise TicketingError(f"{account.get_gateway_display()} only accepts {', '.join(sorted(allowed))}.", code="currency_unsupported")
    return (Provider.MOCK if account.is_test_mode else Provider(account.gateway)), account


def _new_order(event, quote: Quote, buyer: dict, *, kind=Kind.TICKETS, **extra) -> EventTicketOrder:
    provider, account = _payment_provider(event, quote)
    hold = timedelta(minutes=int(getattr(settings, "EVENT_TICKET_HOLD_MINUTES", 15)))
    order = EventTicketOrder.objects.create(
        kind=kind,
        event=event,
        workspace_id=event.workspace_id,
        number=_order_number(),
        buyer_first_name=buyer["first_name"],
        buyer_last_name=buyer["last_name"],
        buyer_email=buyer["email"],
        buyer_phone=buyer["phone"],
        items=quote.items,
        promo_code=quote.promo,
        currency=quote.currency,
        subtotal_cents=quote.subtotal,
        discount_cents=quote.discount,
        platform_fee_cents=quote.fee,
        fee_mode=quote.fee_mode,
        tax_cents=quote.tax,
        tax_name=quote.tax_name,
        tax_rate=quote.tax_rate,
        tax_inclusive=quote.tax_inclusive,
        total_cents=quote.total,
        organizer_amount_cents=quote.organizer,
        provider=provider,
        payout_account_id=account.external_account_id if account else "",
        expires_at=timezone.now() + hold,
        **extra,
    )
    if provider == Provider.FREE:
        mark_paid(order)
        order.refresh_from_db()
    return order


@transaction.atomic
def create_order(
    event,
    *,
    selections: list[dict],
    buyer: dict,
    attendees: list[dict] | None = None,
    promo_code: str = "",
    consents: dict | None = None,
    access_code: str = "",
    billing: dict | None = None,
) -> EventTicketOrder:
    expire_stale_orders(event)
    lock_event(event)
    if not hosting.event_is_owned(event) or not event_sells_tickets(event):
        raise TicketingError("Tickets aren't on sale for this event.", code="not_on_sale")
    hosting_settings = hosting.get_hosting_settings(event)
    if not hosting_settings.registration_open:
        raise TicketingError("Registration for this event is closed.", code="registration_closed")
    if hosting_settings.registration_mode == EventHostingSettings.RegistrationMode.INVITE_ONLY:
        raise TicketingError("This event is invite only.", code="invite_only")
    expected_code = (hosting_settings.access_code or "").strip()
    if expected_code and (access_code or "").strip().lower() != expected_code.lower():
        raise TicketingError("A valid access code is required.", code="access_code", field="access_code")
    consent = hosting_settings.consent or {}
    if consent.get("terms_required") and (consent.get("terms_text") or consent.get("terms_url")):
        if not (consents or {}).get("terms"):
            raise TicketingError("Please accept the event terms.", code="terms_required", field="terms")

    buyer = _clean_buyer(buyer)
    quote = build_quote(event, selections, promo_code)
    people = _validate_attendees(quote, attendees or [], buyer)
    taken = set(
        EventParticipant.objects.filter(event=event, email__in=[p["email"] for p in people])
        .exclude(status__in=[EventParticipant.Status.CANCELLED, EventParticipant.Status.DECLINED])
        .values_list("email", flat=True)
    )
    if taken:
        raise TicketingError(f"{sorted(taken)[0]} already has a ticket for this event.", code="already_registered")

    return _new_order(event, quote, buyer, attendees=people, consents=consents or {}, billing=_clean_billing(billing))


# ── Orders paid on the organiser's own site ────────────────────────────────

MAX_EXTERNAL_ATTENDEES = 100


def _minor_units(value, field: str) -> int:
    try:
        amount = int(value or 0)
    except (TypeError, ValueError):
        raise TicketingError("Send amounts as whole numbers in minor units (paise, cents).", code="amount", field=field)
    if amount < 0:
        raise TicketingError("Amounts can't be negative.", code="amount", field=field)
    return amount


def _resolve_ticket_type(value, types: list[EventTicketType]) -> EventTicketType | None:
    """Match the organiser's ticket label to one of ours by id or name (case-insensitive).

    Events with no ticket types set up here accept any label (kept on the order only).
    """
    key = str(value or "").strip()
    if not types:
        return None
    if not key:
        active = [t for t in types if t.is_active]
        return active[0] if len(active) == 1 else None
    for ticket_type in types:
        if str(ticket_type.id) == key or ticket_type.name.strip().casefold() == key.casefold():
            return ticket_type
    names = ", ".join(f'"{t.name}"' for t in types) or "none set up"
    raise TicketingError(f'Unknown ticket type "{key}". Ticket types for this event: {names}.', code="ticket_type", field="ticket_type")


def _external_attendees(payload: dict, buyer: dict, types: list[EventTicketType]) -> list[dict]:
    rows = payload.get("attendees")
    if rows in (None, ""):
        rows = [{}]
    if not isinstance(rows, list) or not rows:
        raise TicketingError("Send attendees as a list with one entry per ticket.", code="attendee_count", field="attendees")
    if len(rows) > MAX_EXTERNAL_ATTENDEES:
        raise TicketingError(f"Send at most {MAX_EXTERNAL_ATTENDEES} tickets per order.", code="attendee_count", field="attendees")
    default_type = payload.get("ticket_type")
    out = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise TicketingError(f"Attendee {index + 1} must be an object.", code="attendee_details", field="attendees")
        first = (row.get("first_name") or "").strip() or (buyer["first_name"] if index == 0 else "")
        email = (row.get("email") or "").strip().lower() or (buyer["email"] if index == 0 else "")
        if not first or not email:
            raise TicketingError(f"Add a first name and email for attendee {index + 1}.", code="attendee_details", field="attendees")
        try:
            validate_email(email)
        except ValidationError:
            raise TicketingError(f"Attendee {index + 1} has an invalid email address.", code="attendee_details", field="attendees")
        label = str(row.get("ticket_type") or row.get("ticket_type_id") or default_type or "").strip()[:150]
        ticket_type = _resolve_ticket_type(label, types)
        out.append(
            {
                "ticket_type_id": str(ticket_type.id) if ticket_type else None,
                "ticket_label": ticket_type.name if ticket_type else label,
                "first_name": first[:150],
                "last_name": ((row.get("last_name") or "").strip() or (buyer["last_name"] if index == 0 else ""))[:150],
                "email": email,
                "company": (row.get("company") or "").strip()[:150],
                "job_title": (row.get("job_title") or "").strip()[:150],
            }
        )
    emails = [a["email"] for a in out]
    if len(set(emails)) != len(emails):
        raise TicketingError("Each attendee needs a different email address.", code="duplicate_attendee", field="attendees")
    return out


@transaction.atomic
def record_external_order(event, payload: dict) -> tuple[EventTicketOrder, bool]:
    """Record tickets the organiser already sold and was paid for on their own site.

    Issues the tickets exactly like a paid checkout: attendees, confirmation email
    with QR codes, CRM leads and organiser alerts. No money moves through us.
    Idempotent on `external_order_id`: a repeat returns the existing order and False.
    """
    external_id = str(payload.get("external_order_id") or "").strip()[:120]
    if not external_id:
        raise TicketingError("external_order_id is required.", code="external_order_id", field="external_order_id")
    existing = EventTicketOrder.objects.filter(event=event, external_order_id=external_id).first()
    if existing:
        return existing, False

    buyer = _clean_buyer(payload.get("buyer") or {})
    try:
        validate_email(buyer["email"])
    except ValidationError:
        raise TicketingError("The buyer's email address is invalid.", code="buyer_details", field="buyer")
    payment = payload.get("payment") or {}
    if not isinstance(payment, dict):
        raise TicketingError("payment must be an object.", code="payment", field="payment")
    currency = str(payment.get("currency") or hosting.get_hosting_settings(event).currency or "").strip().upper()
    if len(currency) != 3 or not currency.isalpha():
        raise TicketingError("Send a 3-letter currency code, e.g. INR.", code="currency", field="payment.currency")
    amount = _minor_units(payment.get("amount_cents"), "payment.amount_cents")
    tax = _minor_units(payment.get("tax_cents"), "payment.tax_cents")
    if tax > amount:
        raise TicketingError("Tax can't be more than the amount paid.", code="amount", field="payment.tax_cents")

    types = list(EventTicketType.objects.filter(event=event).order_by("sort_order", "created_at"))
    attendees = _external_attendees(payload, buyer, types)
    by_id = {str(t.id): t for t in types}
    items: dict[str, dict] = {}
    for person in attendees:
        key = person["ticket_type_id"] or f"label:{person['ticket_label'].casefold()}"
        ticket_type = by_id.get(person["ticket_type_id"] or "")
        item = items.setdefault(
            key,
            {
                "ticket_type_id": person["ticket_type_id"],
                "name": person["ticket_label"] or "Ticket",
                "unit_price_cents": ticket_type.price_cents if ticket_type else 0,
                "quantity": 0,
            },
        )
        item["quantity"] += 1

    details = {
        "provider": str(payment.get("provider") or "").strip()[:40],
        "payment_id": str(payment.get("payment_id") or "").strip()[:200],
        "reference": str(payment.get("reference") or "").strip()[:200],
        "amount_cents": amount,
        "tax_cents": tax,
        "currency": currency,
        "paid_at": str(payment.get("paid_at") or "").strip()[:40],
    }
    try:
        with transaction.atomic():
            order = EventTicketOrder.objects.create(
                kind=Kind.TICKETS,
                event=event,
                workspace_id=event.workspace_id,
                number=_order_number(),
                buyer_first_name=buyer["first_name"],
                buyer_last_name=buyer["last_name"],
                buyer_email=buyer["email"],
                buyer_phone=buyer["phone"],
                items=list(items.values()),
                attendees=attendees,
                currency=currency,
                subtotal_cents=amount - tax,
                tax_cents=tax,
                total_cents=amount,
                platform_fee_cents=0,
                organizer_amount_cents=amount,
                provider=Provider.EXTERNAL,
                external_order_id=external_id,
                external_payment=details,
                billing=_clean_billing(payload.get("billing") if isinstance(payload.get("billing"), dict) else None),
                status=Status.PENDING,
            )
    except IntegrityError:
        # The same order arrived twice at once; the other request created it.
        return EventTicketOrder.objects.get(event=event, external_order_id=external_id), False
    mark_paid(order)
    order.refresh_from_db()
    return order, True


@transaction.atomic
def cancel_external_order(order: EventTicketOrder) -> EventTicketOrder:
    """The organiser refunded or cancelled the sale on their site: cancel its tickets here."""
    order = EventTicketOrder.objects.select_for_update().get(pk=order.pk)
    if order.provider != Provider.EXTERNAL:
        raise TicketingError("Only orders paid on your own site can be cancelled this way.", code="not_external")
    if order.status in (Status.REFUNDED, Status.CANCELLED):
        return order
    if order.total_cents > 0:
        _apply_refunded_total(order, order.total_cents)
        return order
    order.status = Status.CANCELLED
    order.save(update_fields=["status", "updated_at"])
    for participant in order.participants.exclude(status=EventParticipant.Status.CANCELLED):
        hosting.cancel(participant)
    return order


def start_payment(order: EventTicketOrder, *, share_base: str) -> dict:
    """What the buyer's browser does next."""
    if order.status != Status.PENDING:
        return {"type": "none"}
    if order.provider == Provider.MOCK:
        return {"type": "test"}
    if order.provider == Provider.STRIPE:
        base = f"{share_base}/orders/{order.number}?token={order.access_token}"
        url = order.checkout_url or payments.stripe_start_checkout(
            order,
            success_url=f"{base}&paid=1",
            cancel_url=f"{base}&cancelled=1",
            event_name=order.event.name,
        )
        return {"type": "redirect", "url": url}
    if order.provider == Provider.RAZORPAY:
        if not order.razorpay_order_id:
            payments.razorpay_start_order(order)
        # Close Razorpay Checkout when our seat hold runs out, so nobody pays for seats we released.
        seconds_left = int((order.expires_at - timezone.now()).total_seconds()) if order.expires_at else 0
        if order.expires_at and seconds_left <= 0:
            return {"type": "none"}
        return {
            "type": "razorpay",
            "timeout": max(seconds_left, 60) if order.expires_at else None,
            "key_id": settings.RAZORPAY_KEY_ID,
            "order_id": order.razorpay_order_id,
            "amount": order.total_cents,
            "currency": order.currency,
            "name": order.event.name,
            "prefill": {"name": f"{order.buyer_first_name} {order.buyer_last_name}".strip(), "email": order.buyer_email, "contact": order.buyer_phone},
        }
    return {"type": "none"}


@transaction.atomic
def mark_paid(order: EventTicketOrder, *, stripe_payment_intent: str = "", razorpay_payment_id: str = "") -> EventTicketOrder:
    """Confirm an order and issue its tickets. Safe to call more than once."""
    order = EventTicketOrder.objects.select_for_update().get(pk=order.pk)
    if order.status == Status.PAID or order.status in (Status.REFUNDED, Status.PARTIALLY_REFUNDED):
        return order
    if order.status not in (Status.PENDING, Status.EXPIRED, Status.FAILED):
        return order
    lock_event(order.event)
    hold_lapsed = order.status != Status.PENDING or (order.expires_at and order.expires_at < timezone.now())
    no_room = _no_room_for(order) if hold_lapsed else ""
    order.status = Status.PAID
    order.paid_at = timezone.now()
    if stripe_payment_intent:
        order.stripe_payment_intent_id = stripe_payment_intent
    if razorpay_payment_id:
        order.razorpay_payment_id = razorpay_payment_id
    if order.total_cents > 0 and not order.invoice_number and order.provider != Provider.EXTERNAL:
        order.invoice_number = next_invoice_number(order.workspace_id)
    order.save()
    if no_room and order.total_cents > 0 and _refund_unfulfillable(order, no_room):
        return order
    if order.promo_code_id:
        EventPromoCode.objects.filter(pk=order.promo_code_id).update(times_used=F("times_used") + 1)

    if order.kind == Kind.BOOTH:
        _issue_booth(order)
        transaction.on_commit(lambda: _after_paid(order.pk))
        return order

    hosting_settings = hosting.get_hosting_settings(order.event)
    approval = hosting_settings.registration_mode == EventHostingSettings.RegistrationMode.APPROVAL and order.total_cents == 0
    for person in order.attendees or []:
        existing = EventParticipant.objects.filter(event=order.event, email__iexact=person["email"]).first()
        status = EventParticipant.Status.PENDING if approval else EventParticipant.Status.REGISTERED
        if existing:
            existing.ticket_type_id = person["ticket_type_id"]
            existing.order = order
            existing.status = status
            existing.cancelled_at = None
            existing.save(update_fields=["ticket_type", "order", "status", "cancelled_at", "updated_at"])
            continue
        EventParticipant.objects.create(
            event=order.event,
            workspace_id=order.workspace_id,
            first_name=person["first_name"],
            last_name=person.get("last_name", ""),
            email=person["email"],
            company=person.get("company", ""),
            job_title=person.get("job_title", ""),
            role=EventParticipant.Role.ATTENDEE,
            status=status,
            source=EventParticipant.Source.TICKET,
            ticket_type_id=person["ticket_type_id"],
            order=order,
            consents=order.consents or {},
            registered_at=timezone.now(),
        )
    transaction.on_commit(lambda: _after_paid(order.pk))
    return order


def _no_room_for(order: EventTicketOrder) -> str:
    """Why a paid order whose hold ran out can no longer be filled, or ""."""
    if order.kind == Kind.BOOTH:
        package = order.booth_package
        if package is not None and booths_remaining(package) == 0:
            return f"{package.name} sold out while you were paying."
        return ""
    wanted: dict[str, int] = {}
    for item in order.items or []:
        key = str(item.get("ticket_type_id") or "")
        wanted[key] = wanted.get(key, 0) + int(item.get("quantity") or 0)
    for ticket_type in EventTicketType.objects.filter(id__in=[k for k in wanted if k]):
        left = tickets_remaining(ticket_type)
        if left is not None and wanted[str(ticket_type.id)] > left:
            return f"{ticket_type.name} sold out while you were paying."
    seats = event_seats_remaining(order.event)
    if seats is not None and sum(wanted.values()) > seats:
        return "The event filled up while you were paying."
    return ""


def _refund_unfulfillable(order: EventTicketOrder, reason: str) -> bool:
    """Refund a payment we can't honour (order is locked and just marked paid).

    Returns False when the gateway refund fails: the buyer has paid, so we issue
    the tickets (slightly over capacity) rather than keep their money.
    """
    try:
        if order.provider == Provider.STRIPE:
            payments.stripe_refund(order, order.total_cents)
        elif order.provider == Provider.RAZORPAY:
            payments.razorpay_refund(order, order.total_cents)
    except Exception:
        # The organiser still gets the usual "order paid" alert, and the event ends up over capacity.
        logger.exception("Automatic refund failed for oversold order %s; issuing tickets", order.number)
        return False
    order.refunded_cents = order.total_cents
    order.status = Status.REFUNDED
    order.save(update_fields=["refunded_cents", "status", "updated_at"])
    logger.warning("Order %s paid after its hold expired with no room left; refunded (%s)", order.number, reason)
    transaction.on_commit(lambda: send_refund_notice(order, reason=reason))
    return True


def _after_paid(order_id) -> None:
    """Side effects once a payment is committed; each step is independent."""
    order = EventTicketOrder.objects.select_related("event", "event__workspace").filter(pk=order_id).first()
    if order is None:
        return
    send_order_confirmation(order)
    if order.kind == Kind.TICKETS:
        from apps.events.services import ticket_leads

        for participant in order.participants.select_related("event", "ticket_type"):
            ticket_leads.ensure_lead(participant)
    notify_organisers(order, "event.ticket_order_paid")


def next_invoice_number(workspace_id) -> str:
    """Next receipt number for the workspace, e.g. INV-2026-00042 (no gaps, no reuse)."""
    year = timezone.now().year
    with transaction.atomic():
        seq, _ = EventInvoiceSequence.objects.select_for_update().get_or_create(workspace_id=workspace_id, year=year)
        seq.last_number += 1
        seq.save(update_fields=["last_number"])
    return f"INV-{year}-{seq.last_number:05d}"


def mark_failed(order: EventTicketOrder) -> None:
    EventTicketOrder.objects.filter(pk=order.pk, status=Status.PENDING).update(status=Status.FAILED, updated_at=timezone.now())


def mark_expired(order: EventTicketOrder) -> None:
    EventTicketOrder.objects.filter(pk=order.pk, status=Status.PENDING).update(status=Status.EXPIRED, updated_at=timezone.now())


# ── Refunds ─────────────────────────────────────────────────────────────────


@transaction.atomic
def refund(order: EventTicketOrder, amount_cents: int | None = None) -> EventTicketOrder:
    order = EventTicketOrder.objects.select_for_update().get(pk=order.pk)
    if order.status not in (Status.PAID, Status.PARTIALLY_REFUNDED):
        raise TicketingError("Only paid orders can be refunded.", code="not_refundable")
    refundable = order.total_cents - order.refunded_cents
    amount = refundable if amount_cents is None else int(amount_cents)
    if amount <= 0 or amount > refundable:
        raise TicketingError(f"You can refund up to {refundable} (minor units).", code="refund_amount", field="amount_cents")
    if order.total_cents > 0:
        if order.provider == Provider.STRIPE:
            payments.stripe_refund(order, amount)
        elif order.provider == Provider.RAZORPAY:
            payments.razorpay_refund(order, amount)
    _apply_refunded_total(order, order.refunded_cents + amount)
    return order


def _apply_refunded_total(order: EventTicketOrder, refunded_cents: int) -> None:
    """Record the total refunded so far (order must be locked); a full refund cancels its tickets."""
    order.refunded_cents = min(refunded_cents, order.total_cents)
    full = order.refunded_cents >= order.total_cents
    order.status = Status.REFUNDED if full else Status.PARTIALLY_REFUNDED
    order.save(update_fields=["refunded_cents", "status", "updated_at"])
    if full:
        for participant in order.participants.exclude(status=EventParticipant.Status.CANCELLED):
            hosting.cancel(participant)
        if order.kind == Kind.BOOTH and order.exhibitor_id:
            _close_refunded_booth(order)


def _close_refunded_booth(order: EventTicketOrder) -> None:
    """A fully refunded booth loses its team: no portal, no lead capture. Its leads stay."""
    from apps.events.models.exhibitors import ExhibitorAuthToken, ExhibitorMembership

    exhibitor = order.exhibitor
    removed = list(ExhibitorMembership.objects.filter(exhibitor=exhibitor).values_list("account_id", flat=True))
    ExhibitorMembership.objects.filter(exhibitor=exhibitor).delete()
    # Accounts left with no booth at all are signed out.
    orphaned = [a for a in removed if not ExhibitorMembership.objects.filter(account_id=a).exists()]
    if orphaned:
        ExhibitorAuthToken.objects.filter(account_id__in=orphaned).delete()
    note = f"Order {order.number} refunded {timezone.now():%Y-%m-%d}; booth team removed."
    exhibitor.internal_notes = f"{exhibitor.internal_notes}\n{note}".strip()
    exhibitor.save(update_fields=["internal_notes", "updated_at"])


@transaction.atomic
def sync_external_refund(order: EventTicketOrder, refunded_total_cents: int) -> bool:
    """A refund made in the Stripe or Razorpay dashboard: match our record to the gateway's total.

    Never lowers what we already recorded, so replays and our own refunds are harmless.
    Returns True when something changed.
    """
    order = EventTicketOrder.objects.select_for_update().get(pk=order.pk)
    if order.status not in (Status.PAID, Status.PARTIALLY_REFUNDED, Status.REFUNDED):
        return False
    target = min(int(refunded_total_cents or 0), order.total_cents)
    if target <= order.refunded_cents:
        return False
    _apply_refunded_total(order, target)
    logger.info("Synced external refund on %s: %s refunded", order.number, target)
    return True


def ticket_refund_amount(participant: EventParticipant) -> int:
    """This ticket's share of what the order actually charged (discount, tax and fee included)."""
    order = participant.order
    if order is None or order.total_cents <= 0 or order.subtotal_cents <= 0:
        return 0
    unit = 0
    for item in order.items or []:
        if item.get("ticket_type_id") == str(participant.ticket_type_id):
            unit = int(item.get("unit_price_cents") or 0)
            break
    share = (Decimal(order.total_cents) * Decimal(unit) / Decimal(order.subtotal_cents)).quantize(
        Decimal(1), rounding=ROUND_HALF_UP
    )
    return min(int(share), order.total_cents - order.refunded_cents)


@transaction.atomic
def refund_ticket(participant: EventParticipant) -> int:
    """Refund one ticket of an order and cancel it. Returns the amount refunded."""
    if participant.order_id is None:
        raise TicketingError("This ticket wasn't bought through checkout.", code="not_refundable")
    if participant.status == EventParticipant.Status.CANCELLED:
        raise TicketingError("This ticket is already cancelled.", code="already_cancelled")
    amount = ticket_refund_amount(participant)
    if amount > 0:
        refund(participant.order, amount)
    participant.refresh_from_db()
    if participant.status != EventParticipant.Status.CANCELLED:
        hosting.cancel(participant)
    return amount


# ── Refund requests (attendee asks, organiser decides) ──────────────────────


def can_request_refund(participant: EventParticipant) -> bool:
    order = participant.order
    if order is None or order.total_cents <= 0 or order.status not in (Status.PAID, Status.PARTIALLY_REFUNDED):
        return False
    if order.provider == Provider.EXTERNAL:
        return False
    if participant.status not in (EventParticipant.Status.REGISTERED, EventParticipant.Status.PENDING):
        return False
    return bool(hosting.get_hosting_settings(participant.event).allow_refund_requests)


def pending_refund_request(participant: EventParticipant) -> EventRefundRequest | None:
    return EventRefundRequest.objects.filter(participant=participant, status=EventRefundRequest.Status.PENDING).first()


@transaction.atomic
def request_refund(participant: EventParticipant, reason: str = "") -> EventRefundRequest:
    participant = EventParticipant.objects.select_for_update(of=("self",)).select_related("order", "event").get(pk=participant.pk)
    if not can_request_refund(participant):
        raise TicketingError("Refunds for this ticket can't be requested here. Please contact the organiser.", code="not_refundable")
    existing = pending_refund_request(participant)
    if existing:
        return existing
    request = EventRefundRequest.objects.create(
        event=participant.event,
        order=participant.order,
        participant=participant,
        reason=(reason or "").strip()[:2000],
    )
    transaction.on_commit(lambda: notify_organisers(request.order, "event.refund_requested", refund_request=request))
    return request


@transaction.atomic
def approve_refund_request(request: EventRefundRequest, *, user=None, note: str = "") -> EventRefundRequest:
    request = EventRefundRequest.objects.select_for_update(of=("self",)).select_related("participant", "order").get(pk=request.pk)
    if request.status != EventRefundRequest.Status.PENDING:
        raise TicketingError("This request was already handled.", code="already_decided")
    amount = refund_ticket(request.participant)
    request.status = EventRefundRequest.Status.APPROVED
    request.amount_cents = amount
    request.decided_by = user
    request.decided_at = timezone.now()
    request.decision_note = (note or "").strip()[:2000]
    request.save()
    transaction.on_commit(lambda: send_refund_request_update(request))
    return request


@transaction.atomic
def decline_refund_request(request: EventRefundRequest, *, user=None, note: str = "") -> EventRefundRequest:
    request = EventRefundRequest.objects.select_for_update().get(pk=request.pk)
    if request.status != EventRefundRequest.Status.PENDING:
        raise TicketingError("This request was already handled.", code="already_decided")
    request.status = EventRefundRequest.Status.DECLINED
    request.decided_by = user
    request.decided_at = timezone.now()
    request.decision_note = (note or "").strip()[:2000]
    request.save()
    transaction.on_commit(lambda: send_refund_request_update(request))
    return request


# ── Transfers ───────────────────────────────────────────────────────────────


def can_transfer(participant: EventParticipant) -> bool:
    if participant.status != EventParticipant.Status.REGISTERED:
        return False
    if participant.role not in EventParticipant.SEATED_ROLES:
        return False
    if pending_refund_request(participant):
        return False
    return bool(hosting.get_hosting_settings(participant.event).allow_transfers)


@transaction.atomic
def transfer_ticket(participant: EventParticipant, *, first_name: str, last_name: str = "", email: str, company: str = "", job_title: str = "") -> EventParticipant:
    """Hand a ticket to someone else. The old ticket link stops working; the new holder gets a new one."""
    participant = EventParticipant.objects.select_for_update(of=("self",)).select_related("event").get(pk=participant.pk)
    if not can_transfer(participant):
        raise TicketingError("This ticket can't be transferred.", code="transfer_not_allowed")
    first_name = (first_name or "").strip()[:150]
    email = (email or "").strip().lower()
    if not first_name or not email:
        raise TicketingError("Enter the new holder's name and email.", code="transfer_details")
    if email == (participant.email or "").lower():
        raise TicketingError("This ticket already belongs to that email.", code="same_holder", field="email")
    taken = (
        EventParticipant.objects.filter(event=participant.event, email__iexact=email)
        .exclude(pk=participant.pk)
        .exclude(status__in=[EventParticipant.Status.CANCELLED, EventParticipant.Status.DECLINED])
        .exists()
    )
    if taken:
        raise TicketingError(f"{email} already has a ticket for this event.", code="already_registered", field="email")

    from apps.events.models.hosting import generate_ticket_code

    history = list(participant.transfer_history or [])
    history.append({"name": participant.display_name, "email": participant.email, "at": timezone.now().isoformat()})
    participant.transfer_history = history
    participant.first_name = first_name
    participant.last_name = (last_name or "").strip()[:150]
    participant.email = email
    participant.phone = ""
    participant.company = (company or "").strip()[:150]
    participant.job_title = (job_title or "").strip()[:150]
    participant.lead = None
    participant.form_submission = None
    participant.answers = {}
    participant.ticket_code = generate_ticket_code()
    participant.save()
    transaction.on_commit(lambda: _after_transfer(participant.pk, history[-1]))
    return participant


def _after_transfer(participant_id, previous: dict) -> None:
    participant = EventParticipant.objects.select_related("event", "event__workspace", "ticket_type").filter(pk=participant_id).first()
    if participant is None:
        return
    from apps.events.services import ticket_leads

    ticket_leads.ensure_lead(participant)
    try:
        from common.platform_email import send_platform_email

        send_platform_email(
            "ticket_transferred",
            participant.email,
            {
                "holder_name": participant.first_name,
                "from_name": previous.get("name", ""),
                "event_name": participant.event.name,
                "ticket_type": participant.ticket_type.name if participant.ticket_type_id else "",
                "ticket_link": hosting.portal_url(participant),
            },
        )
    except Exception:
        logger.exception("Transfer email failed for participant %s", participant_id)


# ── Exhibitor booth packages ────────────────────────────────────────────────


def booths_sold(package: EventBoothPackage) -> int:
    return EventTicketOrder.objects.filter(
        booth_package=package, kind=Kind.BOOTH, status__in=[Status.PAID, Status.PARTIALLY_REFUNDED]
    ).count()


def booths_held(package: EventBoothPackage) -> int:
    return _held_orders(package.event, kind=Kind.BOOTH).filter(booth_package=package).count()


def booths_remaining(package: EventBoothPackage) -> int | None:
    if package.quantity is None:
        return None
    return max(package.quantity - booths_sold(package) - booths_held(package), 0)


def active_booth_packages(event):
    return EventBoothPackage.objects.filter(event=event, is_active=True)


def build_booth_quote(event, package: EventBoothPackage) -> Quote:
    hosting_settings = hosting.get_hosting_settings(event)
    if not package.is_active or package.event_id != event.id:
        raise TicketingError("This package isn't available.", code="unknown_package")
    if booths_remaining(package) == 0:
        raise TicketingError(f"{package.name} is sold out.", code="package_sold_out")
    items = [{"booth_package_id": str(package.id), "name": package.name, "unit_price_cents": package.price_cents, "quantity": 1}]
    paid = 1 if package.price_cents > 0 else 0
    return _finish_quote(hosting_settings, items, package.price_cents, 0, paid, None, 1)


@transaction.atomic
def create_booth_order(
    event,
    *,
    package_id: str,
    buyer: dict,
    company: dict,
    billing: dict | None = None,
    consents: dict | None = None,
) -> EventTicketOrder:
    expire_stale_orders(event)
    lock_event(event)
    if not hosting.event_is_owned(event):
        raise TicketingError("Booths aren't on sale for this event.", code="not_on_sale")
    package = EventBoothPackage.objects.select_for_update().filter(event=event, id=package_id).first()
    if package is None:
        raise TicketingError("This package isn't available.", code="unknown_package")
    buyer = _clean_buyer(buyer)
    company_name = (company.get("company_name") or "").strip()[:200]
    if not company_name:
        raise TicketingError("Enter your company name.", code="company_required", field="company_name")
    consent = hosting.get_hosting_settings(event).consent or {}
    if consent.get("terms_required") and (consent.get("terms_text") or consent.get("terms_url")):
        if not (consents or {}).get("terms"):
            raise TicketingError("Please accept the event terms.", code="terms_required", field="terms")
    quote = build_booth_quote(event, package)
    details = {
        "company_name": company_name,
        "website": (company.get("website") or "").strip()[:500],
        "description": (company.get("description") or "").strip()[:2000],
    }
    return _new_order(
        event,
        quote,
        buyer,
        kind=Kind.BOOTH,
        booth_package=package,
        booth_details=details,
        consents=consents or {},
        billing=_clean_billing(billing),
    )


def _issue_booth(order: EventTicketOrder) -> None:
    """Create the exhibitor and invite the buyer as booth admin (order is locked and paid)."""
    from apps.events.models.exhibitors import EventExhibitor, ExhibitorMembership
    from apps.events.services import exhibitors

    if order.exhibitor_id:
        return
    details = order.booth_details or {}
    package = order.booth_package
    website = details.get("website", "")
    if website and not website.startswith(("http://", "https://")):
        website = f"https://{website}"
    exhibitor = EventExhibitor.objects.create(
        event=order.event,
        workspace_id=order.workspace_id,
        company_name=details.get("company_name") or order.buyer_email,
        tier=package.tier if package else EventExhibitor.Tier.EXHIBITOR,
        description=details.get("description", ""),
        website=website[:1000],
        contact_email=order.buyer_email,
        internal_notes=f"Booked online, order {order.number}" + (f" ({package.name})" if package else ""),
    )
    order.exhibitor = exhibitor
    order.save(update_fields=["exhibitor", "updated_at"])
    try:
        exhibitors.invite_member(
            exhibitor,
            email=order.buyer_email,
            name=f"{order.buyer_first_name} {order.buyer_last_name}".strip(),
            role=ExhibitorMembership.Role.ADMIN,
        )
    except exhibitors.ExhibitorError:
        logger.warning("Booth admin invite skipped for order %s", order.number)


# ── Receipts ────────────────────────────────────────────────────────────────


def seller_details(event) -> dict:
    hosting_settings = hosting.get_hosting_settings(event)
    account = payout_account_for(event)
    name = (
        hosting_settings.invoice_business_name
        or (account.business_name if account else "")
        or getattr(event.workspace, "name", "")
        or ""
    )
    return {
        "name": name,
        "tax_id": hosting_settings.invoice_tax_id,
        "address": hosting_settings.invoice_address,
        "email": account.contact_email if account else "",
    }


def receipt_payload(order: EventTicketOrder) -> dict:
    lines = [
        {
            "description": item["name"],
            "quantity": item["quantity"],
            "unit_price_cents": item["unit_price_cents"],
            "amount_cents": item["unit_price_cents"] * item["quantity"],
        }
        for item in order.items or []
    ]
    return {
        "number": order.number,
        "invoice_number": order.invoice_number,
        "kind": order.kind,
        "status": order.status,
        "issued_at": order.paid_at,
        "currency": order.currency,
        "seller": seller_details(order.event),
        "buyer": {
            "name": f"{order.buyer_first_name} {order.buyer_last_name}".strip(),
            "email": order.buyer_email,
            "phone": order.buyer_phone,
            **(order.billing or {}),
        },
        "event": {
            "name": order.event.name,
            "start_date": order.event.start_date,
            "venue_name": order.event.venue_name or "",
            "city": order.event.city or "",
        },
        "lines": lines,
        "subtotal_cents": order.subtotal_cents,
        "discount_cents": order.discount_cents,
        "promo_code": order.promo_code.code if order.promo_code_id else "",
        "tax_cents": order.tax_cents,
        "tax_name": order.tax_name,
        "tax_rate": float(order.tax_rate or 0),
        "tax_inclusive": order.tax_inclusive,
        "fee_cents": order.platform_fee_cents if order.fee_mode == EventHostingSettings.FeeMode.PASS else 0,
        "total_cents": order.total_cents,
        "refunded_cents": order.refunded_cents,
        "payment_method": {
            EventTicketOrder.Provider.STRIPE: "Card (Stripe)",
            EventTicketOrder.Provider.RAZORPAY: "Razorpay",
            EventTicketOrder.Provider.MOCK: "Test payment",
            EventTicketOrder.Provider.FREE: "Free",
        }.get(order.provider, order.provider),
    }


def receipt_url(order: EventTicketOrder) -> str:
    return f"{_share_base(order.event)}/orders/{order.number}/receipt?token={order.access_token}"


# ── Organiser alerts ────────────────────────────────────────────────────────


def notify_organisers(order: EventTicketOrder, event_type: str, *, refund_request: EventRefundRequest | None = None) -> None:
    """In-app/email alert to the workspace's event managers (respects their notification settings)."""
    try:
        from apps.notifications.emitters import emit_notification_event

        payload = {
            "event_id": str(order.event_id),
            "order_id": str(order.id),
            "order_number": order.number,
            "kind": order.kind,
            "buyer_name": f"{order.buyer_first_name} {order.buyer_last_name}".strip() or order.buyer_email,
            "total": format_money(order.total_cents, order.currency) if order.total_cents else "Free",
            "ticket_count": sum(int(i.get("quantity") or 0) for i in order.items or []),
            "company_name": (order.booth_details or {}).get("company_name", ""),
            "package_name": order.booth_package.name if order.booth_package_id else "",
            "target_url": f"/events/{order.event_id}?tab={'exhibitors' if order.kind == Kind.BOOTH else 'tickets'}",
        }
        if refund_request is not None:
            payload["refund_request_id"] = str(refund_request.id)
            payload["holder_name"] = refund_request.participant.display_name
            payload["reason"] = refund_request.reason[:300]
        emit_notification_event(order.workspace_id, event_type, payload)
    except Exception:
        logger.exception("Organiser alert failed for %s (%s)", order.number, event_type)


# ── Stats & email ───────────────────────────────────────────────────────────


def sales_summary(event) -> dict:
    expire_stale_orders(event)
    paid = EventTicketOrder.objects.filter(event=event, kind=Kind.TICKETS, status__in=PAID_STATUSES)
    agg = paid.aggregate(
        gross=Sum("total_cents"),
        fees=Sum("platform_fee_cents"),
        refunds=Sum("refunded_cents"),
        organizer=Sum("organizer_amount_cents"),
    )
    gross = agg["gross"] or 0
    refunds = agg["refunds"] or 0
    organizer = agg["organizer"] or 0
    # Refunds come out of the organiser's share in proportion.
    net = int(organizer * (1 - (refunds / gross))) if gross else 0
    by_type = []
    for ticket_type in EventTicketType.objects.filter(event=event):
        sold = tickets_sold(ticket_type)
        by_type.append(
            {
                "id": str(ticket_type.id),
                "name": ticket_type.name,
                "sold": sold,
                "revenue_cents": sold * ticket_type.price_cents,
            }
        )
    return {
        "currency": hosting.get_hosting_settings(event).currency,
        "gross_cents": gross,
        "platform_fee_cents": agg["fees"] or 0,
        "refunded_cents": refunds,
        "net_cents": net,
        "paid_orders": paid.filter(Q(status=Status.PAID) | Q(status=Status.PARTIALLY_REFUNDED)).count(),
        "tickets_sold": EventParticipant.objects.filter(event=event, order__isnull=False)
        .exclude(status=EventParticipant.Status.CANCELLED)
        .count(),
        "pending_orders": _held_orders(event).count(),
        "by_type": by_type,
        "tax_cents": paid.aggregate(t=Sum("tax_cents"))["t"] or 0,
        "booths": booth_summary(event),
        "pending_refund_requests": EventRefundRequest.objects.filter(
            event=event, status=EventRefundRequest.Status.PENDING
        ).count(),
    }


def booth_summary(event) -> dict:
    paid = EventTicketOrder.objects.filter(event=event, kind=Kind.BOOTH, status__in=PAID_STATUSES)
    agg = paid.aggregate(gross=Sum("total_cents"), refunds=Sum("refunded_cents"))
    return {
        "booths_sold": paid.exclude(status=Status.REFUNDED).count(),
        "gross_cents": agg["gross"] or 0,
        "refunded_cents": agg["refunds"] or 0,
    }


def format_money(cents: int, currency: str) -> str:
    if currency in ZERO_DECIMAL:
        return f"{currency} {cents:,}"
    return f"{currency} {cents / 100:,.2f}"


def order_url(order: EventTicketOrder) -> str:
    return f"{_share_base(order.event)}/orders/{order.number}?token={order.access_token}"


def _share_base(event) -> str:
    from apps.qr.utils import get_public_share_base_url

    try:
        from apps.workspaces.services.public_host import get_workspace_share_base_url

        return get_workspace_share_base_url(event.workspace).rstrip("/")
    except Exception:
        return get_public_share_base_url().rstrip("/")


def send_order_confirmation(order: EventTicketOrder) -> None:
    try:
        from common.platform_email import send_platform_email

        tickets, attachments = _ticket_email_rows(order)
        send_platform_email(
            "ticket_order_confirmation",
            order.buyer_email,
            {
                "buyer_name": order.buyer_first_name,
                "event_name": order.event.name,
                "order_number": order.number,
                "total": format_money(order.total_cents, order.currency) if order.total_cents else "Free",
                "order_link": order_url(order),
                "receipt_link": receipt_url(order) if order.total_cents and order.provider != Provider.EXTERNAL else "",
                "tickets": tickets,
                "kind": order.kind,
                "booth_package": order.booth_package.name if order.booth_package_id else "",
                "company_name": (order.booth_details or {}).get("company_name", ""),
            },
            attachments=attachments or None,
        )
    except Exception:
        logger.exception("Order confirmation email failed for %s", order.number)


def send_refund_notice(order: EventTicketOrder, *, amount_cents: int | None = None, reason: str = "") -> None:
    """Tell the buyer money is on its way back (organiser refund, or an order we couldn't fill)."""
    amount = order.refunded_cents if amount_cents is None else amount_cents
    if not order.buyer_email or amount <= 0:
        return
    try:
        from common.platform_email import send_platform_email

        send_platform_email(
            "order_refunded",
            order.buyer_email,
            {
                "buyer_name": order.buyer_first_name,
                "event_name": order.event.name,
                "order_number": order.number,
                "amount": format_money(amount, order.currency),
                "full": order.status == Status.REFUNDED,
                "reason": reason,
                "order_link": order_url(order),
            },
        )
    except Exception:
        logger.exception("Refund email failed for %s", order.number)


# Inline QR images per email; beyond this the email links to each ticket page instead.
MAX_EMAIL_QR_CODES = 20


def _ticket_email_rows(order: EventTicketOrder) -> tuple[list[dict], list[dict]]:
    """Ticket rows for the confirmation email, each with an embedded QR (cid:) when possible."""
    from apps.leads.services.badge_qr import render_badge_qr_png

    tickets: list[dict] = []
    attachments: list[dict] = []
    participants = order.participants.select_related("ticket_type", "event__workspace").exclude(
        status=EventParticipant.Status.CANCELLED
    )
    labels = {(a.get("email") or "").lower(): a.get("ticket_label", "") for a in order.attendees or []}
    for index, participant in enumerate(participants):
        link = hosting.portal_url(participant)
        row = {
            "name": participant.display_name,
            "ticket_type": participant.ticket_type.name if participant.ticket_type_id else labels.get(participant.email.lower(), ""),
            "link": link,
            "qr_src": "",
        }
        if order.kind == Kind.TICKETS and link and index < MAX_EMAIL_QR_CODES:
            try:
                content_id = f"ticket-qr-{index + 1}"
                attachments.append(
                    {
                        "filename": f"ticket-{index + 1}-qr.png",
                        "content": list(render_badge_qr_png(link)),
                        "content_id": content_id,
                    }
                )
                row["qr_src"] = f"cid:{content_id}"
            except Exception:
                logger.exception("QR image failed for participant %s", participant.id)
        tickets.append(row)
    return tickets, attachments


def send_refund_request_update(request: EventRefundRequest) -> None:
    try:
        from common.platform_email import send_platform_email

        participant = request.participant
        order = request.order
        send_platform_email(
            "refund_request_update",
            participant.email or order.buyer_email,
            {
                "holder_name": participant.first_name,
                "event_name": participant.event.name,
                "approved": request.status == EventRefundRequest.Status.APPROVED,
                "amount": format_money(request.amount_cents, order.currency) if request.amount_cents else "",
                "note": request.decision_note,
                "ticket_link": hosting.portal_url(participant),
            },
        )
    except Exception:
        logger.exception("Refund request email failed for %s", request.id)
