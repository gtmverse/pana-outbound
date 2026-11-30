"""Payment gateways for event tickets: Stripe Connect Express and Razorpay Route.

Organisers are paid directly into their own account; the platform keeps its fee
(Stripe application fee / the part of a Razorpay payment not transferred).

Without live keys (or with EVENT_TICKETS_PAYMENTS_MODE=test) everything runs in
test mode: payout accounts activate immediately and checkout uses an in-app
test payment page, so no money moves.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
from datetime import timedelta
from typing import Any

import requests
from django.conf import settings
from django.utils import timezone

from apps.events.models.hosting import EventPayoutAccount, EventTicketOrder

logger = logging.getLogger(__name__)

RAZORPAY_API = "https://api.razorpay.com"
STRIPE_CHECKOUT_MIN_LIFETIME = timedelta(minutes=30)


class PaymentError(Exception):
    def __init__(self, message: str, code: str = "payment_error"):
        super().__init__(message)
        self.message = message
        self.code = code


# ── Mode ────────────────────────────────────────────────────────────────────


def _mode() -> str:
    return (getattr(settings, "EVENT_TICKETS_PAYMENTS_MODE", "auto") or "auto").lower()


def gateway_is_live(gateway: str) -> bool:
    mode = _mode()
    if mode == "test":
        return False
    if gateway == EventPayoutAccount.Gateway.STRIPE:
        configured = bool((getattr(settings, "STRIPE_SECRET_KEY", "") or "").strip())
    else:
        configured = bool(
            (getattr(settings, "RAZORPAY_KEY_ID", "") or "").strip()
            and (getattr(settings, "RAZORPAY_KEY_SECRET", "") or "").strip()
        )
    if mode == "live" and not configured:
        raise PaymentError(f"{gateway.title()} keys are not configured.", code="gateway_not_configured")
    return configured


def supported_currencies(gateway: str) -> set[str] | None:
    """None means any currency the gateway accepts."""
    if gateway == EventPayoutAccount.Gateway.RAZORPAY:
        return {"INR"}
    return None


# ── Stripe ──────────────────────────────────────────────────────────────────


def _stripe():
    import stripe

    stripe.api_key = settings.STRIPE_SECRET_KEY
    return stripe


def stripe_onboarding_link(account: EventPayoutAccount, *, return_url: str, refresh_url: str) -> str | None:
    """Create the Express account if needed and return a Stripe onboarding link.

    Returns None in test mode (the account is simply activated).
    """
    if not gateway_is_live(EventPayoutAccount.Gateway.STRIPE):
        _activate_test_account(account)
        return None
    stripe = _stripe()
    if not account.external_account_id:
        created = stripe.Account.create(
            type="express",
            email=account.contact_email or None,
            country=(account.country or None),
            business_profile={"name": account.business_name or None},
            capabilities={"card_payments": {"requested": True}, "transfers": {"requested": True}},
            metadata={"workspace_id": str(account.workspace_id)},
        )
        account.external_account_id = created["id"]
        account.status = EventPayoutAccount.Status.PENDING
        account.save(update_fields=["external_account_id", "status", "updated_at"])
    link = stripe.AccountLink.create(
        account=account.external_account_id,
        refresh_url=refresh_url,
        return_url=return_url,
        type="account_onboarding",
    )
    return link["url"]


def apply_stripe_account_state(account: EventPayoutAccount, data: dict[str, Any]) -> None:
    account.charges_enabled = bool(data.get("charges_enabled"))
    account.payouts_enabled = bool(data.get("payouts_enabled"))
    requirements = data.get("requirements") or {}
    if account.charges_enabled:
        account.status = EventPayoutAccount.Status.ACTIVE
    elif requirements.get("disabled_reason") or requirements.get("past_due"):
        account.status = EventPayoutAccount.Status.RESTRICTED
    else:
        account.status = EventPayoutAccount.Status.PENDING
    if data.get("default_currency"):
        account.details = {**(account.details or {}), "default_currency": str(data["default_currency"]).upper()}
    account.save(update_fields=["charges_enabled", "payouts_enabled", "status", "details", "updated_at"])


def stripe_refresh_status(account: EventPayoutAccount) -> None:
    if account.is_test_mode or not account.external_account_id:
        return
    data = _stripe().Account.retrieve(account.external_account_id)
    apply_stripe_account_state(account, data)


def stripe_start_checkout(order: EventTicketOrder, *, success_url: str, cancel_url: str, event_name: str) -> str:
    stripe = _stripe()
    summary = ", ".join(f"{i['quantity']} × {i['name']}" for i in order.items)
    title = f"Exhibitor booth at {event_name}" if order.kind == EventTicketOrder.Kind.BOOTH else f"Tickets for {event_name}"
    session = stripe.checkout.Session.create(
        mode="payment",
        customer_email=order.buyer_email,
        line_items=[
            {
                "quantity": 1,
                "price_data": {
                    "currency": order.currency.lower(),
                    "unit_amount": order.total_cents,
                    "product_data": {"name": title[:250], "description": summary[:500] or None},
                },
            }
        ],
        payment_intent_data={
            "application_fee_amount": order.platform_fee_cents,
            "transfer_data": {"destination": order.payout_account_id},
            "metadata": {"order_id": str(order.id), "order_number": order.number},
        },
        metadata={"order_id": str(order.id), "order_number": order.number},
        success_url=success_url,
        cancel_url=cancel_url,
        expires_at=int((timezone.now() + STRIPE_CHECKOUT_MIN_LIFETIME).timestamp()),
    )
    order.stripe_checkout_session_id = session["id"]
    order.checkout_url = session["url"]
    order.save(update_fields=["stripe_checkout_session_id", "checkout_url", "updated_at"])
    return session["url"]


def stripe_session_paid(order: EventTicketOrder) -> tuple[bool, str]:
    """Ask Stripe whether the checkout session was paid. Returns (paid, payment_intent)."""
    if not order.stripe_checkout_session_id:
        return False, ""
    session = _stripe().checkout.Session.retrieve(order.stripe_checkout_session_id)
    return session.get("payment_status") == "paid", str(session.get("payment_intent") or "")


def stripe_expire_session(session_id: str) -> bool:
    """Close an open Checkout page. False when it was already paid, closed or Stripe refused."""
    try:
        _stripe().checkout.Session.expire(session_id)
        return True
    except Exception:
        logger.info("Stripe session %s not expired (already complete or closed)", session_id)
        return False


def stripe_refund(order: EventTicketOrder, amount_cents: int) -> None:
    _stripe().Refund.create(
        payment_intent=order.stripe_payment_intent_id,
        amount=amount_cents,
        reverse_transfer=True,
        refund_application_fee=True,
        metadata={"order_number": order.number},
    )


def _stripe_webhook_secrets() -> list[str]:
    """Signing secrets for the ticket webhook URL.

    Stripe signs each webhook endpoint with its own secret. Ticket checkout and
    refunds arrive on the platform endpoint ("Your account"), payout onboarding
    (account.updated) on the Connect endpoint ("Connected accounts"), so the
    same URL needs both.
    """
    names = ("STRIPE_TICKETS_WEBHOOK_SECRET", "STRIPE_CONNECT_WEBHOOK_SECRET")
    return [v for v in ((getattr(settings, n, "") or "").strip() for n in names) if v]


def stripe_parse_webhook(payload: bytes, signature: str):
    secrets_ = _stripe_webhook_secrets()
    if not secrets_:
        raise PaymentError("Stripe webhook secret is not configured.", code="webhook_not_configured")
    stripe = _stripe()
    last_error: Exception | None = None
    for secret in secrets_:
        try:
            return stripe.Webhook.construct_event(payload, signature, secret)
        except stripe.error.SignatureVerificationError as exc:
            last_error = exc
    raise last_error  # type: ignore[misc]


# ── Razorpay ────────────────────────────────────────────────────────────────


def _razorpay(method: str, path: str, payload: dict | None = None) -> dict:
    response = requests.request(
        method,
        f"{RAZORPAY_API}{path}",
        json=payload,
        auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET),
        timeout=20,
    )
    try:
        data = response.json()
    except ValueError:
        data = {}
    if response.status_code >= 400:
        message = ((data.get("error") or {}).get("description")) or f"Razorpay error {response.status_code}"
        if "route feature not enabled" in message.lower():
            # The platform's own Razorpay account lacks Route; the organiser can't fix this.
            logger.error("Razorpay Route is not enabled on the platform account (keys %s…)", settings.RAZORPAY_KEY_ID[:12])
            raise PaymentError(
                "Razorpay payouts aren't available yet: Route isn't enabled on the platform's Razorpay account. "
                "Please contact support, or use Stripe for now.",
                code="razorpay_route_disabled",
            )
        raise PaymentError(message, code="razorpay_error")
    return data


def _mask(value: str) -> str:
    value = (value or "").strip()
    return f"••••{value[-4:]}" if len(value) > 4 else "••••"


def razorpay_onboard(account: EventPayoutAccount, details: dict[str, str]) -> None:
    """Create a Route linked account with settlement bank details.

    `details`: legal_business_name, business_type, contact_name, phone, email,
    street, city, state, postal_code, pan, account_number, ifsc, beneficiary_name.
    """
    safe = {
        "legal_business_name": details.get("legal_business_name", ""),
        "business_type": details.get("business_type", ""),
        "contact_name": details.get("contact_name", ""),
        "city": details.get("city", ""),
        "state": details.get("state", ""),
        "pan": _mask(details.get("pan", "")),
        "account_number": _mask(details.get("account_number", "")),
        "ifsc": details.get("ifsc", ""),
    }
    account.business_name = details.get("legal_business_name", "")[:200]
    account.contact_email = details.get("email", "")
    account.country = "IN"
    account.details = {**(account.details or {}), **safe}
    if not gateway_is_live(EventPayoutAccount.Gateway.RAZORPAY):
        account.save()
        _activate_test_account(account)
        return

    created = _razorpay(
        "POST",
        "/v2/accounts",
        {
            "email": details["email"],
            "phone": details["phone"],
            "type": "route",
            "reference_id": str(account.workspace_id)[:20],
            "legal_business_name": details["legal_business_name"],
            "business_type": details["business_type"],
            "contact_name": details["contact_name"],
            "profile": {
                "category": "others",
                "subcategory": "others",
                "addresses": {
                    "registered": {
                        "street1": details["street"],
                        "street2": details.get("street2") or details["street"],
                        "city": details["city"],
                        "state": details["state"],
                        "postal_code": details["postal_code"],
                        "country": "IN",
                    }
                },
            },
            "legal_info": {"pan": details["pan"]},
        },
    )
    account_id = created["id"]
    _razorpay("POST", f"/v2/accounts/{account_id}/stakeholders", {"name": details["contact_name"], "email": details["email"]})
    product = _razorpay("POST", f"/v2/accounts/{account_id}/products", {"product_name": "route", "tnc_accepted": True})
    _razorpay(
        "PATCH",
        f"/v2/accounts/{account_id}/products/{product['id']}",
        {
            "settlements": {
                "account_number": details["account_number"],
                "ifsc_code": details["ifsc"],
                "beneficiary_name": details["beneficiary_name"],
            },
            "tnc_accepted": True,
        },
    )
    account.external_account_id = account_id
    account.details = {**account.details, "product_id": product["id"]}
    account.status = EventPayoutAccount.Status.PENDING
    account.save()
    razorpay_refresh_status(account)


def razorpay_refresh_status(account: EventPayoutAccount) -> None:
    product_id = (account.details or {}).get("product_id")
    if account.is_test_mode or not account.external_account_id or not product_id:
        return
    product = _razorpay("GET", f"/v2/accounts/{account.external_account_id}/products/{product_id}")
    state = product.get("activation_status")
    active = state == "activated"
    account.charges_enabled = active
    account.payouts_enabled = active
    account.status = (
        EventPayoutAccount.Status.ACTIVE
        if active
        else EventPayoutAccount.Status.RESTRICTED
        if state in ("needs_clarification", "suspended")
        else EventPayoutAccount.Status.PENDING
    )
    account.save(update_fields=["charges_enabled", "payouts_enabled", "status", "updated_at"])


def razorpay_start_order(order: EventTicketOrder) -> dict:
    created = _razorpay(
        "POST",
        "/v1/orders",
        {
            "amount": order.total_cents,
            "currency": order.currency,
            "receipt": order.number,
            "notes": {"order_id": str(order.id)},
            "transfers": [
                {
                    "account": order.payout_account_id,
                    "amount": order.organizer_amount_cents,
                    "currency": order.currency,
                    "on_hold": 0,
                }
            ],
        },
    )
    order.razorpay_order_id = created["id"]
    order.save(update_fields=["razorpay_order_id", "updated_at"])
    return created


def razorpay_signature_valid(order_id: str, payment_id: str, signature: str) -> bool:
    secret = (getattr(settings, "RAZORPAY_KEY_SECRET", "") or "").encode()
    expected = hmac.new(secret, f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
    return bool(signature) and hmac.compare_digest(expected, signature)


def razorpay_webhook_valid(payload: bytes, signature: str) -> bool:
    secret = (getattr(settings, "RAZORPAY_WEBHOOK_SECRET", "") or "").encode()
    if not secret:
        return False
    expected = hmac.new(secret, payload, hashlib.sha256).hexdigest()
    return bool(signature) and hmac.compare_digest(expected, signature)


def razorpay_refund(order: EventTicketOrder, amount_cents: int) -> None:
    _razorpay(
        "POST",
        f"/v1/payments/{order.razorpay_payment_id}/refund",
        {"amount": amount_cents, "reverse_all": 1, "notes": {"order_number": order.number}},
    )


# ── Shared ──────────────────────────────────────────────────────────────────


def _activate_test_account(account: EventPayoutAccount) -> None:
    account.is_test_mode = True
    account.status = EventPayoutAccount.Status.ACTIVE
    account.charges_enabled = True
    account.payouts_enabled = True
    if not account.external_account_id:
        prefix = "acct_test_" if account.gateway == EventPayoutAccount.Gateway.STRIPE else "acc_test_"
        account.external_account_id = f"{prefix}{str(account.workspace_id).replace('-', '')[:14]}"
    account.save()


def check_configuration(*, call_gateways: bool = True) -> list[dict]:
    """Readiness checks for live ticket payments: [{name, ok, detail}].

    With call_gateways, makes one harmless read call to each configured gateway
    to prove the keys work (no money moves).
    """
    checks: list[dict] = []

    def add(name: str, ok: bool, detail: str = "") -> None:
        checks.append({"name": name, "ok": ok, "detail": detail})

    mode = _mode()
    add("Payments mode", mode in ("auto", "live", "test"), f"EVENT_TICKETS_PAYMENTS_MODE={mode}")

    stripe_key = (getattr(settings, "STRIPE_SECRET_KEY", "") or "").strip()
    add("Stripe secret key", bool(stripe_key), "sandbox key" if stripe_key.startswith(("sk_test_", "rk_test_")) else ("live key" if stripe_key else "not set"))
    add("Stripe Connect webhook secret", bool((getattr(settings, "STRIPE_CONNECT_WEBHOOK_SECRET", "") or "").strip()), "STRIPE_CONNECT_WEBHOOK_SECRET")
    add("Stripe tickets webhook secret", bool((getattr(settings, "STRIPE_TICKETS_WEBHOOK_SECRET", "") or "").strip()), "STRIPE_TICKETS_WEBHOOK_SECRET")
    if stripe_key and call_gateways:
        try:
            platform = _stripe().Account.retrieve()
            add("Stripe API reachable", True, f"platform account {platform.get('id', '')}")
        except Exception as exc:  # noqa: BLE001 - reported to the operator
            add("Stripe API reachable", False, str(exc)[:200])

    rzp_id = (getattr(settings, "RAZORPAY_KEY_ID", "") or "").strip()
    rzp_secret = (getattr(settings, "RAZORPAY_KEY_SECRET", "") or "").strip()
    add("Razorpay keys", bool(rzp_id and rzp_secret), "sandbox key" if rzp_id.startswith("rzp_test_") else ("live key" if rzp_id else "not set"))
    add("Razorpay webhook secret", bool((getattr(settings, "RAZORPAY_WEBHOOK_SECRET", "") or "").strip()), "RAZORPAY_WEBHOOK_SECRET")
    if rzp_id and rzp_secret and call_gateways:
        try:
            _razorpay("GET", "/v1/orders?count=1")
            add("Razorpay API reachable", True, "")
        except Exception as exc:  # noqa: BLE001
            add("Razorpay API reachable", False, str(exc)[:200])
    return checks


def refresh_status(account: EventPayoutAccount) -> None:
    try:
        if account.gateway == EventPayoutAccount.Gateway.STRIPE:
            stripe_refresh_status(account)
        else:
            razorpay_refresh_status(account)
    except Exception:
        logger.exception("Could not refresh payout account %s", account.id)
