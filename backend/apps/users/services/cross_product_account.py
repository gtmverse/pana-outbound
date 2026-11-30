"""Signup and login messages when one email already belongs to the other product."""

from __future__ import annotations

from django.apps import apps

from apps.users.services.plan_segment import (
    PLAN_SEGMENT_INDIVIDUAL,
    PLAN_SEGMENT_TEAM,
    get_plan_segment_from_metadata,
    normalize_plan_segment,
)
from common.email_domain import extract_domain, is_business_email

PRODUCT_OLAI = "olai"
PRODUCT_EVENTS = "events"

ACCOUNT_ON_EVENTS = "ACCOUNT_ON_EVENTS"
ACCOUNT_ON_OLAI = "ACCOUNT_ON_OLAI"
REQUEST_ACCESS = "REQUEST_ACCESS"
EMAIL_ALREADY_EXISTS = "EMAIL_ALREADY_EXISTS"


def product_from_payload(data) -> str:
    """
    Which product this signup or login is for.

    `product` wins. Otherwise an explicit `plan_segment` or `plan` in the
    payload is used, so the marketing site can branch on `code` without
    sending `product`.
    """
    if not isinstance(data, dict):
        return ""
    explicit = normalize_product(data.get("product"))
    if explicit:
        return explicit
    raw = data.get("plan_segment")
    if raw in (None, ""):
        raw = data.get("plan")
    segment = normalize_plan_segment(raw)
    if segment == PLAN_SEGMENT_TEAM:
        return PRODUCT_EVENTS
    if segment == PLAN_SEGMENT_INDIVIDUAL:
        return PRODUCT_OLAI
    return ""


def email_already_exists(user) -> dict:
    message = "A user with this email already exists."
    return {
        "code": EMAIL_ALREADY_EXISTS,
        "error": message,
        "detail": message,
        "name": (getattr(user, "name", None) or "").strip(),
        "workspace_name": None,
    }


def normalize_product(value) -> str:
    raw = str(value or "").strip().lower()
    if raw in (PRODUCT_OLAI, PRODUCT_EVENTS):
        return raw
    return ""


def account_product(user) -> str:
    """Which product this completed account belongs to. Empty when unknown."""
    segment = get_plan_segment_from_metadata(getattr(user, "metadata", None))
    if segment == PLAN_SEGMENT_TEAM:
        return PRODUCT_EVENTS
    if segment == PLAN_SEGMENT_INDIVIDUAL:
        return PRODUCT_OLAI
    return ""


def events_workspace_for_email(email: str):
    """Team workspace that claimed this company domain, if any."""
    if not email or not is_business_email(email):
        return None
    domain = extract_domain(email)
    if not domain:
        return None
    Workspace = apps.get_model("workspaces", "Workspace")
    return (
        Workspace.objects.filter(domain__iexact=domain, plan_segment=PLAN_SEGMENT_TEAM)
        .exclude(domain="")
        .order_by("created_at")
        .first()
    )


def cross_product_conflict(user, product: str) -> dict | None:
    """
    Payload when `product` is the site being opened and this email belongs to the other.

    Same product, or an account with no segment, returns None.
    """
    site = normalize_product(product)
    home = account_product(user)
    if not site or not home or site == home:
        return None

    name = (getattr(user, "name", None) or "").strip()
    base = {
        "error": "",
        "detail": "",
        "name": name,
        "workspace_name": None,
    }
    if home == PRODUCT_EVENTS and site == PRODUCT_OLAI:
        message = "This email is a Pana Outbound account."
        return {
            **base,
            "code": ACCOUNT_ON_EVENTS,
            "error": message,
            "detail": message,
        }

    if home == PRODUCT_OLAI and site == PRODUCT_EVENTS:
        workspace = events_workspace_for_email(getattr(user, "email", "") or "")
        message = "This email is a Pana Olai account."
        if workspace is not None:
            return {
                **base,
                "code": REQUEST_ACCESS,
                "error": message,
                "detail": message,
                "workspace_name": workspace.name,
            }
        return {
            **base,
            "code": ACCOUNT_ON_OLAI,
            "error": message,
            "detail": message,
        }
    return None
