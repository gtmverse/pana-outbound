"""Helpers for workspace currency rows and base currency."""

from django.db import transaction

from apps.workspaces.iso4217 import is_valid_iso4217, normalize_currency_code
from apps.workspaces.models import WorkspaceCurrency

# Minimal English labels for default rows (user can edit in UI).
COMMON_NAMES = {
    "AED": "UAE Dirham",
    "AUD": "Australian Dollar",
    "BND": "Brunei Dollar",
    "CAD": "Canadian Dollar",
    "CNY": "Yuan Renminbi",
    "EUR": "Euro",
    "GBP": "Pound Sterling",
    "INR": "Indian Rupee",
    "JPY": "Japanese Yen",
    "SAR": "Saudi Riyal",
    "USD": "United States Dollar",
    "ZAR": "South African Rand",
}


def default_symbol(code: str) -> str:
    m = {
        "USD": "$",
        "EUR": "€",
        "GBP": "£",
        "INR": "₹",
        "JPY": "¥",
        "AUD": "$",
        "CAD": "$",
        "CNY": "CNY",
        "SAR": "SAR",
        "ZAR": "R",
        "BND": "$",
        "AED": "AED",
    }
    return m.get(code, code)


def default_name(code: str) -> str:
    return COMMON_NAMES.get(code, f"{code} currency")


def ensure_workspace_has_base_currency(workspace):
    """If a workspace has no currency rows, create one from Workspace.currency."""
    if WorkspaceCurrency.objects.filter(workspace=workspace).exists():
        return
    code = normalize_currency_code(workspace.currency) or "USD"
    if not is_valid_iso4217(code):
        code = "USD"
    WorkspaceCurrency.objects.create(
        workspace=workspace,
        code=code,
        symbol=default_symbol(code),
        name=default_name(code),
        decimal_places=None,
        format=WorkspaceCurrency.Format.AUTO,
        is_base=True,
    )


def sync_base_currency_flags(workspace):
    """
    After Workspace.currency changes, ensure exactly one base row exists and matches.
    Creates a row if missing.
    """
    code = normalize_currency_code(workspace.currency) or "USD"
    if not is_valid_iso4217(code):
        code = "USD"
    with transaction.atomic():
        WorkspaceCurrency.objects.filter(workspace=workspace).update(is_base=False)
        row = WorkspaceCurrency.objects.filter(workspace=workspace, code=code).first()
        if row:
            row.is_base = True
            row.save(update_fields=["is_base", "updated_at"])
        else:
            WorkspaceCurrency.objects.create(
                workspace=workspace,
                code=code,
                symbol=default_symbol(code),
                name=default_name(code),
                decimal_places=None,
                format=WorkspaceCurrency.Format.AUTO,
                is_base=True,
            )
        if workspace.currency != code:
            workspace.currency = code
            workspace.save(update_fields=["currency", "updated_at"])
