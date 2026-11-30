"""Shared lead qualification option slugs and labels."""

from __future__ import annotations

INTERESTED_IN_CHOICES: tuple[tuple[str, str], ...] = (
    ("product_demo", "Product Demo"),
    ("pricing", "Pricing"),
    ("partnership", "Partnership"),
    ("hiring", "Hiring"),
    ("integration", "Integration"),
    ("more_product_details", "More Product Details"),
    ("investment", "Investment"),
    ("other", "Other"),
)

DECISION_ROLE_CHOICES: tuple[tuple[str, str], ...] = (
    ("decision_maker", "Decision Maker"),
    ("influencer", "Influencer"),
    ("evaluator", "Evaluator"),
    ("end_user", "End User"),
)

PURCHASE_TIMELINE_CHOICES: tuple[tuple[str, str], ...] = (
    ("immediate", "Immediately"),
    ("0_30_days", "30 Days"),
    ("1_3_months", "3 Months"),
    ("3_6_months", "6 Months"),
    ("future", "Future"),
    ("unknown", "Unknown"),
)

DEAL_BUDGET_CHOICES: tuple[tuple[str, str], ...] = (
    ("under_5k", "<$5k"),
    ("5k_20k", "5–20k"),
    ("20k_50k", "20–50k"),
    ("50k_100k", "50–100k"),
    ("100k_plus", "100k+"),
    ("unknown", "Unknown"),
)

INTERESTED_IN_VALUES = frozenset(v for v, _ in INTERESTED_IN_CHOICES)
DECISION_ROLE_VALUES = frozenset(v for v, _ in DECISION_ROLE_CHOICES)
