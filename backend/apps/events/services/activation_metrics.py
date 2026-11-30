"""Rollups for event activations (spend, scans, leads)."""

from __future__ import annotations

from decimal import Decimal

from django.db.models import Count, Q, Sum

from apps.events.models.activation import EventActivation
from apps.expenses.models.expense import Expense, ExpenseStatus
from apps.qr.models import QRCode, QRScan


def activation_spend(activation: EventActivation) -> Decimal:
    """Sum approved expense amounts (prefer amount_base) for this activation."""
    qs = Expense.objects.filter(
        activation_id=activation.id,
        status=ExpenseStatus.APPROVED,
    )
    base_sum = qs.aggregate(total=Sum("amount_base"))["total"]
    if base_sum is not None:
        return Decimal(base_sum)
    raw = qs.aggregate(total=Sum("amount"))["total"]
    return Decimal(raw or 0)


def activation_scan_stats(activation: EventActivation) -> dict[str, int]:
    from apps.events.services.activation_attendance import activation_attendee_count

    qr_ids = QRCode.objects.filter(activation_id=activation.id).values_list(
        "id", flat=True
    )
    scans = QRScan.objects.filter(qr_code_id__in=qr_ids)
    return {
        "scan_count": scans.count(),
        "unique_scan_count": scans.filter(is_unique=True).count(),
        # Distinct identified people: scan-linked leads ∪ capture_activation
        "lead_scan_count": activation_attendee_count(activation.id),
    }


def serialize_activation_metrics(activation: EventActivation) -> dict:
    spend = activation_spend(activation)
    scans = activation_scan_stats(activation)
    allocated = activation.allocated_budget
    remaining = None
    if allocated is not None:
        remaining = Decimal(allocated) - spend

    qr_count = QRCode.objects.filter(activation_id=activation.id).count()
    expense_count = Expense.objects.filter(activation_id=activation.id).count()

    return {
        "allocated_budget": float(allocated) if allocated is not None else None,
        "total_spent": float(spend),
        "remaining_budget": float(remaining) if remaining is not None else None,
        "qr_count": qr_count,
        "expense_count": expense_count,
        **scans,
    }


def annotate_activation_list_queryset(qs):
    """Annotate common counts for list endpoints (lightweight)."""
    return qs.annotate(
        qr_count=Count("qr_codes", distinct=True),
        expense_count=Count("expenses", distinct=True),
        scan_count=Count("qr_codes__scans", distinct=True),
        lead_scan_count=Count(
            "qr_codes__scans__lead",
            filter=Q(qr_codes__scans__lead__isnull=False),
            distinct=True,
        ),
    )
