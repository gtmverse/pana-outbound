"""Apply condition filters from `flt` query params.

Encoding (frontend `lib/filters/url.ts`):
  flt=field|operator|urlencoded_value

Operators: contains, not_contains, starts_with, ends_with, is, is_not,
empty, not_empty, eq, neq, gt, gte, lt, lte, before, after.

Lead ``notes`` supports empty, not_empty, contains and not_contains, over the
legacy notes text and the notes thread (see ``_lead_notes_q``).
"""

from __future__ import annotations

from django.db.models import Q
from django.utils.dateparse import parse_date


def _as_list(params, key: str) -> list[str]:
    if hasattr(params, "getlist"):
        values = params.getlist(key)
        if values:
            return [str(v) for v in values if v is not None and str(v) != ""]
    raw = params.get(key)
    if raw is None or raw == "":
        return []
    if isinstance(raw, (list, tuple)):
        return [str(v) for v in raw if v is not None and str(v) != ""]
    return [str(raw)]


def parse_flt_tokens(params) -> list[tuple[str, str, str]]:
    out: list[tuple[str, str, str]] = []
    for token in _as_list(params, "flt"):
        parts = str(token).split("|", 2)
        if len(parts) < 2:
            continue
        field = (parts[0] or "").strip()
        operator = (parts[1] or "").strip()
        value = parts[2] if len(parts) > 2 else ""
        if not field or not operator:
            continue
        # URL-decoding is usually already done by Django query parsing
        out.append((field, operator, value))
    return out


_BOOLEAN_VALUES = {"true": True, "1": True, "yes": True, "false": False, "0": False, "no": False}


def _empty_q(orm_field: str) -> Q:
    return Q(**{f"{orm_field}__isnull": True}) | Q(**{orm_field: ""})


def apply_field_condition(queryset, orm_field: str, operator: str, value: str, *, field_type: str = "text"):
    """Apply one condition onto queryset for a concrete ORM field path."""
    op = (operator or "").strip()
    val = value if value is not None else ""

    if field_type == "boolean":
        # Values arrive as "true"/"false" strings; a BooleanField rejects "true"
        # and can never be empty, so parse here and ignore anything else.
        flag = _BOOLEAN_VALUES.get(str(val).strip().lower())
        if flag is None:
            return queryset
        if op in ("is_not", "neq"):
            flag = not flag
        elif op not in ("is", "eq"):
            return queryset
        return queryset.filter(**{orm_field: flag})

    if op == "empty":
        return queryset.filter(_empty_q(orm_field))
    if op == "not_empty":
        return queryset.exclude(_empty_q(orm_field))

    if field_type == "date":
        # Compare on date portion of datetimes when possible
        date_field = f"{orm_field}__date" if not orm_field.endswith("__date") else orm_field
        parsed = parse_date(str(val).strip()) if str(val).strip() else None
        if op in ("is", "eq") and parsed is not None:
            return queryset.filter(**{date_field: parsed})
        if op == "before" and parsed is not None:
            return queryset.filter(**{f"{date_field}__lt": parsed})
        if op == "after" and parsed is not None:
            return queryset.filter(**{f"{date_field}__gt": parsed})
        if op == "is_not" and parsed is not None:
            return queryset.exclude(**{date_field: parsed})
        return queryset

    if field_type == "number":
        try:
            num = float(str(val).strip())
        except (TypeError, ValueError):
            return queryset
        if op in ("eq", "is"):
            return queryset.filter(**{orm_field: num})
        if op in ("neq", "is_not"):
            return queryset.exclude(**{orm_field: num})
        if op == "gt":
            return queryset.filter(**{f"{orm_field}__gt": num})
        if op == "gte":
            return queryset.filter(**{f"{orm_field}__gte": num})
        if op == "lt":
            return queryset.filter(**{f"{orm_field}__lt": num})
        if op == "lte":
            return queryset.filter(**{f"{orm_field}__lte": num})
        return queryset

    # text / select
    if op == "contains":
        return queryset.filter(**{f"{orm_field}__icontains": val})
    if op == "not_contains":
        return queryset.exclude(**{f"{orm_field}__icontains": val})
    if op == "starts_with":
        return queryset.filter(**{f"{orm_field}__istartswith": val})
    if op == "ends_with":
        return queryset.filter(**{f"{orm_field}__iendswith": val})
    if op in ("is", "eq"):
        return queryset.filter(**{orm_field: val})
    if op in ("is_not", "neq"):
        return queryset.exclude(**{orm_field: val})
    return queryset


# Lead list field key → (orm_field, field_type)
LEAD_CONDITION_FIELD_MAP = {
    "company": ("company", "text"),
    "email": ("email", "text"),
    "display_name": ("display_name", "text"),
    "first_name": ("first_name", "text"),
    "last_name": ("last_name", "text"),
    "job_title": ("job_title", "text"),
    "phone": ("phone", "text"),
    "city": ("city", "text"),
    "country": ("country", "text"),
    "industry": ("industry", "text"),
    "status": ("status", "select"),
    "source": ("source", "select"),
    "event_interest_level": ("event_interest_level", "select"),
    "lead_score": ("lead_score", "number"),
    "created_at": ("created_at", "date"),
    "consent_given": ("consent_given", "boolean"),
}


def _apply_lead_lifecycle_condition(queryset, operator, value, *, workspace_id=None):
    """Filter leads by Pana lifecycle stage (stored on the workspace contact)."""
    from apps.leads.lifecycle_choices import normalize_pana_lifecycle_stage
    from apps.leads.services.lead_list_queryset import lead_lifecycle_q

    stage = normalize_pana_lifecycle_stage(value)
    if not workspace_id or not stage:
        return queryset
    stage_q = lead_lifecycle_q(workspace_id, stage)
    if operator in ("is", "eq"):
        return queryset.filter(stage_q)
    if operator in ("is_not", "neq"):
        return queryset.exclude(stage_q)
    return queryset


# Blank = NULL, "" or whitespace only (spaces, tabs, newlines).
_BLANK_TEXT_RE = r"^\s*$"


def _lead_notes_q(term: str | None = None) -> Q:
    """
    Leads with notes text, or (with ``term``) notes containing it, ignoring case.

    A lead's notes are the legacy ``Lead.notes`` text plus every thread note
    (``LeadNote.body``); deleting a thread note leaves ``Lead.notes`` as it was,
    so both are checked.
    """
    from django.db.models import Exists, OuterRef

    from apps.leads.models.note import LeadNote

    if term is None:
        legacy = Q(notes__isnull=False) & ~Q(notes__regex=_BLANK_TEXT_RE)
        thread = LeadNote.objects.filter(lead_id=OuterRef("pk")).exclude(
            body__regex=_BLANK_TEXT_RE
        )
    else:
        legacy = Q(notes__icontains=term)
        thread = LeadNote.objects.filter(lead_id=OuterRef("pk"), body__icontains=term)
    return legacy | Q(Exists(thread))


def _apply_lead_notes_condition(queryset, operator, value):
    """Filter leads by notes: is empty, is not empty, contains, does not contain."""
    op = (operator or "").strip()
    if op == "empty":
        return queryset.exclude(_lead_notes_q())
    if op == "not_empty":
        return queryset.filter(_lead_notes_q())
    term = str(value or "").strip()
    if not term:
        return queryset
    if op == "contains":
        return queryset.filter(_lead_notes_q(term))
    if op == "not_contains":
        # Leads with no notes don't contain the text, so they match.
        return queryset.exclude(_lead_notes_q(term))
    return queryset


def _apply_lead_event_condition(queryset, operator, value, *, workspace_id=None):
    """Filter leads by event association (current event FK or attendance history)."""
    op = (operator or "").strip()
    val = (value or "").strip()

    if op == "empty":
        return queryset.filter(event_id__isnull=True)
    if op == "not_empty":
        return queryset.filter(event_id__isnull=False)
    if not val:
        return queryset

    from apps.leads.services.lead_event_scope import leads_associated_with_event_q

    event_q = (
        leads_associated_with_event_q(workspace_id, val)
        if workspace_id
        else Q(event_id=val)
    )
    if op in ("is", "eq"):
        return queryset.filter(event_q)
    if op in ("is_not", "neq"):
        return queryset.exclude(event_q)
    if op == "contains":
        return queryset.filter(
            Q(event_name__icontains=val) | Q(event__name__icontains=val)
        )
    if op == "not_contains":
        return queryset.exclude(
            Q(event_name__icontains=val) | Q(event__name__icontains=val)
        )
    return queryset


DEMO_BOOKING_CONDITION_FIELD_MAP = {
    "lead_name": ("lead_name", "text"),
    "lead_email": ("lead_email", "text"),
    "company": ("company", "text"),
    "status": ("status", "select"),
    "source": ("source", "select"),
    "mode": ("mode", "select"),
    "event_name": ("workspace_event__name", "text"),
    "start_time": ("start_time", "date"),
}

EXPENSE_CONDITION_FIELD_MAP = {
    "name": ("name", "text"),
    "status": ("status", "select"),
    "category": ("category__name", "text"),
    "event": ("event__name", "text"),
    "amount": ("amount", "number"),
    "currency": ("currency", "text"),
    "spent_from": ("spent_from", "date"),
    "created_at": ("created_at", "date"),
}

BUDGET_CONDITION_FIELD_MAP = {
    "title": ("title", "text"),
    "event": ("event__name", "text"),
    "total_budget": ("total_budget", "number"),
    "total_spent": ("total_spent", "number"),
    "currency": ("currency", "text"),
    "created_at": ("created_at", "date"),
}


def apply_condition_filters(queryset, request, field_map: dict):
    """Apply `flt` conditions using a field key → (orm_field, type) map."""
    params = getattr(request, "query_params", None) or {}
    for field, operator, value in parse_flt_tokens(params):
        mapped = field_map.get(field)
        if not mapped:
            continue
        orm_field, field_type = mapped
        if operator not in ("empty", "not_empty") and not str(value or "").strip():
            continue
        queryset = apply_field_condition(
            queryset, orm_field, operator, value, field_type=field_type
        )
    return queryset


def apply_lead_condition_filters(queryset, request, *, workspace_id=None):
    """Apply `flt` conditions for the leads list."""
    params = getattr(request, "query_params", None) or {}
    for field, operator, value in parse_flt_tokens(params):
        if field in ("event", "event_id"):
            if operator not in ("empty", "not_empty") and not str(value or "").strip():
                continue
            queryset = _apply_lead_event_condition(
                queryset, operator, value, workspace_id=workspace_id
            )
            continue
        if field == "has_linkedin":
            # "Has LinkedIn" / "No LinkedIn": value is true/false.
            flag = _BOOLEAN_VALUES.get(str(value or "").strip().lower())
            if flag is None or operator not in ("is", "eq", "is_not", "neq"):
                continue
            if operator in ("is_not", "neq"):
                flag = not flag
            linkedin_empty = _empty_q("linkedin_url")
            queryset = (
                queryset.exclude(linkedin_empty) if flag else queryset.filter(linkedin_empty)
            )
            continue
        if field == "pana_lifecycle_stage":
            queryset = _apply_lead_lifecycle_condition(
                queryset, operator, value, workspace_id=workspace_id
            )
            continue
        if field == "notes":
            queryset = _apply_lead_notes_condition(queryset, operator, value)
            continue
        mapped = LEAD_CONDITION_FIELD_MAP.get(field)
        if not mapped:
            continue
        orm_field, field_type = mapped
        if operator not in ("empty", "not_empty") and not str(value or "").strip():
            continue
        if field == "source" and operator in ("is", "eq") and value == "scanned":
            queryset = queryset.filter(source__in=["ocr", "qr", "business_card"])
            continue
        if field == "source" and operator in ("is_not", "neq") and value == "scanned":
            queryset = queryset.exclude(source__in=["ocr", "qr", "business_card"])
            continue
        queryset = apply_field_condition(
            queryset, orm_field, operator, value, field_type=field_type
        )
    return queryset


def apply_demo_booking_condition_filters(queryset, request):
    return apply_condition_filters(
        queryset, request, DEMO_BOOKING_CONDITION_FIELD_MAP
    )


def apply_expense_condition_filters(queryset, request):
    return apply_condition_filters(queryset, request, EXPENSE_CONDITION_FIELD_MAP)


def apply_budget_condition_filters(queryset, request):
    return apply_condition_filters(queryset, request, BUDGET_CONDITION_FIELD_MAP)
