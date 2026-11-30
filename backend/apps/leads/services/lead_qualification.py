"""Normalize and sync lead qualification fields."""

from __future__ import annotations

from typing import Any

from apps.leads.qualification_choices import (
    DECISION_ROLE_VALUES,
    INTERESTED_IN_VALUES,
)


def normalize_interested_in(value: Any) -> list[str]:
    """Accept list, legacy single string, or empty."""
    if value is None:
        return []
    if isinstance(value, str):
        slug = value.strip()
        if not slug:
            return []
        return [slug] if slug in INTERESTED_IN_VALUES else []
    if isinstance(value, list):
        seen: list[str] = []
        for item in value:
            slug = str(item or "").strip()
            if slug and slug in INTERESTED_IN_VALUES and slug not in seen:
                seen.append(slug)
        return seen
    return []


def normalize_decision_role(value: Any) -> str:
    slug = str(value or "").strip()
    return slug if slug in DECISION_ROLE_VALUES else ""


def sync_decision_maker_from_role(decision_role: str) -> bool:
    return decision_role == "decision_maker"


NULLABLE_CHOICE_FIELDS = (
    "company_size",
    "annual_revenue",
    "event_interest_level",
    "purchase_timeline",
    "deal_budget_range",
    "meeting_intent",
    "customer_type",
)

LEGACY_EVENT_INTEREST_LEVEL = {
    "low": "cold",
    "medium": "warm",
    "high": "hot",
    "very_high": "hot",
}

LEGACY_PURCHASE_TIMELINE = {
    "6_plus_months": "future",
}


def coerce_incoming_choice_fields(data: Any) -> Any:
    """
    Normalize mobile payloads before ChoiceField validation.

    Empty strings on nullable choice fields become None; legacy slugs are mapped.
    """
    if not hasattr(data, "get"):
        return data
    mutable = data.copy()
    for field in NULLABLE_CHOICE_FIELDS:
        if field not in mutable:
            continue
        raw = mutable.get(field)
        if raw is None:
            continue
        slug = str(raw).strip()
        if not slug:
            mutable[field] = None
            continue
        if field == "event_interest_level":
            slug = LEGACY_EVENT_INTEREST_LEVEL.get(slug, slug)
        elif field == "purchase_timeline":
            slug = LEGACY_PURCHASE_TIMELINE.get(slug, slug)
        mutable[field] = slug
    if mutable.get("preferred_contact_method") == "":
        mutable["preferred_contact_method"] = "email"
    return mutable


def apply_decision_role_attrs(attrs: dict[str, Any]) -> None:
    """Keep decision_maker boolean aligned with decision_role on write."""
    if "decision_role" in attrs:
        attrs["decision_maker"] = sync_decision_maker_from_role(
            normalize_decision_role(attrs.get("decision_role"))
        )
    elif attrs.get("decision_maker") and not attrs.get("decision_role"):
        attrs["decision_role"] = "decision_maker"
