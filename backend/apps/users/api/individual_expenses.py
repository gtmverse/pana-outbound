from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.users.models import IndividualExpense, IndividualExpenseLineItem
from apps.workspaces.models import WorkspaceMembership

MONEY = Decimal("0.01")


def _member_workspace(request, workspace_id):
    membership = (
        WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        )
        .select_related("workspace")
        .first()
    )
    return membership.workspace if membership else None


def _owned(request, workspace):
    return IndividualExpense.objects.filter(workspace=workspace, owner=request.user).select_related(
        "owner"
    )


def _money(value):
    return f"{value.quantize(MONEY):.2f}"


def _text(value, limit):
    return str(value or "").strip()[:limit]


def _currency(value):
    code = _text(value, 3).upper() or "USD"
    if len(code) != 3 or not code.isalpha():
        return None
    return code


def _http_url(value):
    url = _text(value, 2000)
    if not url:
        return ""
    if not (url.startswith("https://") or url.startswith("http://")):
        return None
    return url


def _parse_amount(value):
    try:
        amount = Decimal(str(value)).quantize(MONEY)
    except (InvalidOperation, TypeError, ValueError):
        return None
    if amount < 0 or amount >= Decimal("10000000000"):
        return None
    return amount


def _parse_quantity(value):
    if value in (None, ""):
        return Decimal("1.00")
    amount = _parse_amount(value)
    if amount is None or amount <= 0:
        return None
    return amount


def _parse_line_items(raw):
    if not isinstance(raw, list) or not raw:
        return None, "Add at least one line item"
    items = []
    for index, item in enumerate(raw[:30]):
        if not isinstance(item, dict):
            return None, "Each line item must include a unit price"
        quantity = _parse_quantity(item.get("quantity"))
        if quantity is None:
            return None, "Each line item needs a quantity greater than zero"
        unit_price = _parse_amount(item.get("unit_price"))
        if unit_price is None:
            unit_price = _parse_amount(item.get("amount"))
        if unit_price is None:
            return None, "Each line item needs a unit price of zero or more"
        amount = (quantity * unit_price).quantize(MONEY)
        items.append(
            {
                "description": _text(item.get("description"), 255),
                "quantity": quantity,
                "unit_price": unit_price,
                "amount": amount,
                "position": index,
            }
        )
    return items, None


def _bill_fields(data, *, partial):
    if partial and "bill_file_url" not in data and "bill_file_name" not in data and "bill_content_type" not in data:
        return {}, None
    url = _http_url(data.get("bill_file_url"))
    if url is None:
        return None, "Bill file must be an http or https URL"
    if not url:
        return {"bill_file_url": "", "bill_file_name": "", "bill_content_type": ""}, None
    return {
        "bill_file_url": url,
        "bill_file_name": _text(data.get("bill_file_name"), 255),
        "bill_content_type": _text(data.get("bill_content_type"), 120),
    }, None


def _serialize(expense):
    items = [
        {
            "id": str(item.id),
            "description": item.description,
            "quantity": _money(item.quantity),
            "unit_price": _money(item.unit_price),
            "amount": _money(item.amount),
        }
        for item in expense.line_items.all()
    ]
    return {
        "id": str(expense.id),
        "title": expense.title,
        "spent_on": expense.spent_on.isoformat(),
        "currency": expense.currency,
        "category": expense.category,
        "notes": expense.notes,
        "amount": _money(expense.amount),
        "bill_file_url": expense.bill_file_url,
        "bill_file_name": expense.bill_file_name,
        "bill_content_type": expense.bill_content_type,
        "line_items": items,
        "created_by": expense.owner.name or expense.owner.email,
        "created_by_email": expense.owner.email,
        "created_at": expense.created_at.isoformat(),
        "updated_at": expense.updated_at.isoformat(),
    }


def _replace_items(expense, items):
    expense.line_items.all().delete()
    IndividualExpenseLineItem.objects.bulk_create(
        [
            IndividualExpenseLineItem(
                expense=expense,
                description=item["description"],
                quantity=item["quantity"],
                unit_price=item["unit_price"],
                amount=item["amount"],
                position=item["position"],
            )
            for item in items
        ]
    )
    total = sum((item["amount"] for item in items), Decimal("0.00"))
    expense.amount = total.quantize(MONEY)
    expense.save(update_fields=["amount", "updated_at"])


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def individual_expenses(request, workspace_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)

    if request.method == "GET":
        rows = _owned(request, workspace).prefetch_related("line_items")
        return Response(
            {
                "results": [_serialize(row) for row in rows],
                "count": rows.count(),
            }
        )

    title = _text(request.data.get("title"), 200)
    if not title:
        return Response({"error": "Title is required"}, status=400)
    spent_on = parse_date(str(request.data.get("spent_on") or ""))
    if spent_on is None:
        return Response({"error": "spent_on must be a date"}, status=400)
    currency = _currency(request.data.get("currency"))
    if currency is None:
        return Response({"error": "currency must be a 3-letter code"}, status=400)
    items, item_error = _parse_line_items(request.data.get("line_items"))
    if item_error:
        return Response({"error": item_error}, status=400)
    bill, bill_error = _bill_fields(request.data, partial=False)
    if bill_error:
        return Response({"error": bill_error}, status=400)

    with transaction.atomic():
        expense = IndividualExpense.objects.create(
            workspace=workspace,
            owner=request.user,
            title=title,
            spent_on=spent_on,
            currency=currency,
            category=_text(request.data.get("category"), 80),
            notes=_text(request.data.get("notes"), 4000),
            **bill,
        )
        _replace_items(expense, items)
    expense = _owned(request, workspace).prefetch_related("line_items").get(pk=expense.pk)
    return Response(_serialize(expense), status=201)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def individual_expenses_summary(request, workspace_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)

    rows = list(_owned(request, workspace))
    today = timezone.localdate()
    month_rows = [row for row in rows if row.spent_on.year == today.year and row.spent_on.month == today.month]
    by_category = {}
    month_total = Decimal("0.00")
    for row in month_rows:
        month_total += row.amount
        label = row.category or "Uncategorized"
        by_category[label] = by_category.get(label, Decimal("0.00")) + row.amount
    currencies = sorted({row.currency for row in month_rows})
    return Response(
        {
            "count": len(rows),
            "month_count": len(month_rows),
            "month_total": _money(month_total),
            "currency": currencies[0] if len(currencies) == 1 else "",
            "mixed_currency": len(currencies) > 1,
            "by_category": [
                {"category": name, "total": _money(total)}
                for name, total in sorted(by_category.items(), key=lambda item: item[1], reverse=True)
            ],
        }
    )


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def individual_expense_detail(request, workspace_id, expense_id):
    workspace = _member_workspace(request, workspace_id)
    if workspace is None:
        return Response({"error": "Workspace not found"}, status=404)
    expense = _owned(request, workspace).prefetch_related("line_items").filter(pk=expense_id).first()
    if expense is None:
        return Response({"error": "Expense not found"}, status=404)

    if request.method == "GET":
        return Response(_serialize(expense))

    if request.method == "DELETE":
        expense.delete()
        return Response(status=204)

    data = request.data
    if "title" in data:
        title = _text(data.get("title"), 200)
        if not title:
            return Response({"error": "Title is required"}, status=400)
        expense.title = title
    if "spent_on" in data:
        spent_on = parse_date(str(data.get("spent_on") or ""))
        if spent_on is None:
            return Response({"error": "spent_on must be a date"}, status=400)
        expense.spent_on = spent_on
    if "currency" in data:
        currency = _currency(data.get("currency"))
        if currency is None:
            return Response({"error": "currency must be a 3-letter code"}, status=400)
        expense.currency = currency
    if "category" in data:
        expense.category = _text(data.get("category"), 80)
    if "notes" in data:
        expense.notes = _text(data.get("notes"), 4000)
    bill, bill_error = _bill_fields(data, partial=True)
    if bill_error:
        return Response({"error": bill_error}, status=400)
    for key, value in bill.items():
        setattr(expense, key, value)

    items = None
    if "line_items" in data:
        items, item_error = _parse_line_items(data.get("line_items"))
        if item_error:
            return Response({"error": item_error}, status=400)

    with transaction.atomic():
        expense.save()
        if items is not None:
            _replace_items(expense, items)
    expense = _owned(request, workspace).prefetch_related("line_items").get(pk=expense.pk)
    return Response(_serialize(expense))
