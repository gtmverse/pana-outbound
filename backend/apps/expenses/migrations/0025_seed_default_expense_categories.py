# Generated manually — seed defaults and remap legacy allocation name keys.

from django.db import migrations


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


def _is_uuid(value: str) -> bool:
    import uuid

    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, TypeError, AttributeError):
        return False


def seed_and_remap(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    ExpenseCategory = apps.get_model("expenses", "ExpenseCategory")
    Budget = apps.get_model("expenses", "Budget")

    for workspace in Workspace.objects.all().iterator():
        by_name = {}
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
            if not getattr(category, "is_default", False):
                category.is_default = True
                category.save(update_fields=["is_default", "updated_at"])
            by_name[category.name.lower()] = category

        for category in ExpenseCategory.objects.filter(workspace=workspace):
            by_name[category.name.lower()] = category

        for budget in Budget.objects.filter(workspace=workspace).iterator():
            allocations = budget.category_allocations or {}
            if not allocations:
                continue
            normalized = {}
            changed = False
            for raw_key, raw_amount in allocations.items():
                key = str(raw_key).strip()
                if not key:
                    continue
                try:
                    amount = float(raw_amount)
                except (TypeError, ValueError):
                    amount = 0.0

                category = None
                if _is_uuid(key):
                    category = ExpenseCategory.objects.filter(
                        workspace=workspace, id=key
                    ).first()
                else:
                    resolved = ALLOCATION_NAME_ALIASES.get(key.lower(), key)
                    category = by_name.get(resolved.lower()) or by_name.get(key.lower())
                    if category is None:
                        category = ExpenseCategory.objects.create(
                            workspace=workspace,
                            name=resolved,
                            description="",
                            color="#6B7280",
                            is_active=True,
                            is_default=False,
                        )
                        by_name[category.name.lower()] = category
                    changed = True

                if category is None:
                    continue
                cat_id = str(category.id)
                if cat_id != key:
                    changed = True
                normalized[cat_id] = round(normalized.get(cat_id, 0.0) + amount, 2)

            if changed or set(normalized.keys()) != set(str(k) for k in allocations.keys()):
                budget.category_allocations = normalized
                budget.save(update_fields=["category_allocations", "updated_at"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("expenses", "0024_expense_category_is_default_and_allocation_help"),
        ("workspaces", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_and_remap, noop_reverse),
    ]
