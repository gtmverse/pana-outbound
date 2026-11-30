"""Predefined expense categories seeded per workspace."""

from __future__ import annotations

from apps.expenses.models import ExpenseCategory

DEFAULT_EXPENSE_CATEGORIES = (
    {
        "name": "Food & Beverage",
        "description": "Catering, meals, and drinks",
        "color": "#22C55E",
    },
    {
        "name": "Travel",
        "description": "Flights, ground transport, and mileage",
        "color": "#0EA5E9",
    },
    {
        "name": "Venue",
        "description": "Venue rental and related fees",
        "color": "#8B5CF6",
    },
    {
        "name": "Lodging",
        "description": "Hotels and accommodation",
        "color": "#06B6D4",
    },
    {
        "name": "AV / Production",
        "description": "Stage, sound, lights, and recording",
        "color": "#F97316",
    },
    {
        "name": "Marketing",
        "description": "Ads, sponsorships, and promo materials",
        "color": "#EC4899",
    },
    {
        "name": "Staffing",
        "description": "Contractors, temps, and speakers",
        "color": "#6366F1",
    },
    {
        "name": "Miscellaneous",
        "description": "Other event expenses",
        "color": "#6B7280",
    },
)

# Legacy free-text allocation keys → canonical default names
ALLOCATION_NAME_ALIASES = {
    "food": "Food & Beverage",
    "food & beverage": "Food & Beverage",
    "food and beverage": "Food & Beverage",
    "catering": "Food & Beverage",
    "travel": "Travel",
    "venue": "Venue",
    "lodging": "Lodging",
    "hotel": "Lodging",
    "hotels": "Lodging",
    "av": "AV / Production",
    "av / production": "AV / Production",
    "production": "AV / Production",
    "marketing": "Marketing",
    "staffing": "Staffing",
    "misc": "Miscellaneous",
    "miscellaneous": "Miscellaneous",
    "other": "Miscellaneous",
}


def ensure_default_expense_categories(workspace) -> list[ExpenseCategory]:
    """
    Create missing predefined expense categories for a workspace.

    Existing categories with the same name are left unchanged (idempotent).
    """
    created_or_existing: list[ExpenseCategory] = []
    for spec in DEFAULT_EXPENSE_CATEGORIES:
        category, _ = ExpenseCategory.objects.get_or_create(
            workspace=workspace,
            name=spec["name"],
            defaults={
                "description": spec["description"],
                "color": spec["color"],
                "is_active": True,
                "is_default": True,
            },
        )
        if category.is_default is False:
            category.is_default = True
            category.save(update_fields=["is_default", "updated_at"])
        created_or_existing.append(category)
    return created_or_existing


def ensure_default_expense_categories_for_all_workspaces() -> int:
    """Backfill defaults for every workspace. Returns workspace count processed."""
    from apps.workspaces.models import Workspace

    count = 0
    for workspace in Workspace.objects.all().iterator():
        ensure_default_expense_categories(workspace)
        count += 1
    return count


def resolve_category_name_alias(name: str) -> str:
    """Map a free-text category label to a canonical default name when possible."""
    cleaned = (name or "").strip()
    if not cleaned:
        return cleaned
    return ALLOCATION_NAME_ALIASES.get(cleaned.lower(), cleaned)
