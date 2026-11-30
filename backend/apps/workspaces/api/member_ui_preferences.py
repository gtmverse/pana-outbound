"""GET/PATCH current member's ui_preferences for a workspace (WorkspaceMembership)."""

from copy import deepcopy

from django.core.exceptions import ValidationError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import WorkspaceMembership
from apps.workspaces.listing_view_defaults import listing_view_defaults_payload

MAX_LEADS_VIEWS = 50
MAX_DEMO_BOOKINGS_VIEWS = 50
MAX_EXPENSES_VIEWS = 50
MAX_BUDGETS_VIEWS = 50
MAX_REPORT_VIEWS = 20


def _deep_merge_dict(base, patch):
    if not isinstance(base, dict):
        base = {}
    if not isinstance(patch, dict):
        return deepcopy(base) if base else {}
    out = deepcopy(base)
    for key, val in patch.items():
        if (
            key in out
            and isinstance(out[key], dict)
            and isinstance(val, dict)
        ):
            out[key] = _deep_merge_dict(out[key], val)
        else:
            out[key] = deepcopy(val) if isinstance(val, (dict, list)) else val
    return out


def _validate_simple_listing(module_key, listing_patch, *, max_views, require_order=False):
    """Validate listings.<module> subtree (demo/expenses/budgets-style views)."""
    if not isinstance(listing_patch, dict):
        raise ValidationError(f"listings.{module_key} must be an object")

    active_view_id = listing_patch.get("activeViewId")
    if active_view_id is not None and not isinstance(active_view_id, str):
        raise ValidationError(f"listings.{module_key}.activeViewId must be a string")

    if "views" in listing_patch and listing_patch["views"] is not None:
        views = listing_patch["views"]
        if not isinstance(views, list):
            raise ValidationError(f"listings.{module_key}.views must be a list")
        if len(views) > max_views:
            raise ValidationError(
                f"At most {max_views} saved views allowed for {module_key.replace('_', ' ')}"
            )
        for i, v in enumerate(views):
            prefix = f"listings.{module_key}.views[{i}]"
            if not isinstance(v, dict):
                raise ValidationError(f"{prefix} must be an object")
            if not v.get("id") or not isinstance(v["id"], str):
                raise ValidationError(f"{prefix}.id is required and must be a string")
            if "title" not in v or not isinstance(v.get("title"), str):
                raise ValidationError(f"{prefix}.title must be a string")
            desc = v.get("description")
            if desc is not None and not isinstance(desc, str):
                raise ValidationError(f"{prefix}.description must be a string")
            cat = v.get("createdAt")
            if cat is not None and not isinstance(cat, str):
                raise ValidationError(f"{prefix}.createdAt must be a string")
            filters = v.get("filters")
            if filters is not None and not isinstance(filters, dict):
                raise ValidationError(f"{prefix}.filters must be an object")
            search = v.get("search")
            if search is not None and not isinstance(search, str):
                raise ValidationError(f"{prefix}.search must be a string")
            ordering = v.get("ordering")
            if ordering is not None and not isinstance(ordering, str):
                raise ValidationError(f"{prefix}.ordering must be a string")
            order = v.get("order")
            if require_order or order is not None:
                if order is None or not isinstance(order, list):
                    raise ValidationError(f"{prefix}.order must be a list")
                if not all(isinstance(x, str) for x in order):
                    raise ValidationError(f"{prefix}.order must be a list of strings")
            column_labels = v.get("columnLabels")
            if column_labels is not None:
                if not isinstance(column_labels, dict):
                    raise ValidationError(f"{prefix}.columnLabels must be an object")
                for label_key, label_val in column_labels.items():
                    if not isinstance(label_key, str) or not isinstance(label_val, str):
                        raise ValidationError(
                            f"{prefix}.columnLabels must map strings to strings"
                        )


# Saved lead-list views per product. Pana Outbound keeps the original
# `listings.leads`; Pana Olai keeps its own `listings.olai_leads` so views saved
# in one product don't show up (or get renamed/deleted) in the other.
LEADS_LISTING_KEYS = ("leads", "olai_leads")


def _validate_leads_listing(leads_patch, key="leads"):
    """Validate listings.<key> (a leads listing) subtree if present. Mutates nothing."""
    if not isinstance(leads_patch, dict):
        raise ValidationError(f"listings.{key} must be an object")

    if "views" in leads_patch and leads_patch["views"] is not None:
        views = leads_patch["views"]
        if not isinstance(views, list):
            raise ValidationError(f"listings.{key}.views must be a list")
        if len(views) > MAX_LEADS_VIEWS:
            raise ValidationError(
                f"At most {MAX_LEADS_VIEWS} saved views allowed for leads"
            )
        for i, v in enumerate(views):
            if not isinstance(v, dict):
                raise ValidationError(f"listings.{key}.views[{i}] must be an object")
            if not v.get("id") or not isinstance(v["id"], str):
                raise ValidationError(
                    f"listings.{key}.views[{i}].id is required and must be a string"
                )
            if "title" not in v or not isinstance(v.get("title"), str):
                raise ValidationError(
                    f"listings.{key}.views[{i}].title must be a string"
                )
            order = v.get("order")
            if order is None or not isinstance(order, list):
                raise ValidationError(
                    f"listings.{key}.views[{i}].order must be a list"
                )
            if not all(isinstance(x, str) for x in order):
                raise ValidationError(
                    f"listings.{key}.views[{i}].order must be a list of strings"
                )
            desc = v.get("description")
            if desc is not None and not isinstance(desc, str):
                raise ValidationError(
                    f"listings.{key}.views[{i}].description must be a string"
                )
            cat = v.get("createdAt")
            if cat is not None and not isinstance(cat, str):
                raise ValidationError(
                    f"listings.{key}.views[{i}].createdAt must be a string"
                )
            filters = v.get("filters")
            if filters is not None and not isinstance(filters, dict):
                raise ValidationError(
                    f"listings.{key}.views[{i}].filters must be an object"
                )
            search = v.get("search")
            if search is not None and not isinstance(search, str):
                raise ValidationError(
                    f"listings.{key}.views[{i}].search must be a string"
                )
            ordering = v.get("ordering")
            if ordering is not None and not isinstance(ordering, str):
                raise ValidationError(
                    f"listings.{key}.views[{i}].ordering must be a string"
                )
            column_labels = v.get("columnLabels")
            if column_labels is not None:
                if not isinstance(column_labels, dict):
                    raise ValidationError(
                        f"listings.{key}.views[{i}].columnLabels must be an object"
                    )
                for label_key, label_val in column_labels.items():
                    if not isinstance(label_key, str) or not isinstance(
                        label_val, str
                    ):
                        raise ValidationError(
                            f"listings.{key}.views[{i}].columnLabels must map strings to strings"
                        )


def _validate_demo_bookings_listing(db_patch):
    _validate_simple_listing(
        "demo_bookings",
        db_patch,
        max_views=MAX_DEMO_BOOKINGS_VIEWS,
        require_order=False,
    )


def _validate_expenses_listing(expenses_patch):
    _validate_simple_listing(
        "expenses",
        expenses_patch,
        max_views=MAX_EXPENSES_VIEWS,
        require_order=True,
    )


def _validate_budgets_listing(budgets_patch):
    _validate_simple_listing(
        "budgets",
        budgets_patch,
        max_views=MAX_BUDGETS_VIEWS,
        require_order=True,
    )


def _validate_reports_module(module_key, module_patch):
    if not isinstance(module_patch, dict):
        raise ValidationError(f"reports.{module_key} must be an object")

    active_view_id = module_patch.get("activeViewId")
    if active_view_id is not None and not isinstance(active_view_id, str):
        raise ValidationError(f"reports.{module_key}.activeViewId must be a string")

    if "views" in module_patch and module_patch["views"] is not None:
        views = module_patch["views"]
        if not isinstance(views, list):
            raise ValidationError(f"reports.{module_key}.views must be a list")
        if len(views) > MAX_REPORT_VIEWS:
            raise ValidationError(
                f"At most {MAX_REPORT_VIEWS} saved report views allowed for {module_key}"
            )
        for i, v in enumerate(views):
            if not isinstance(v, dict):
                raise ValidationError(f"reports.{module_key}.views[{i}] must be an object")
            if not v.get("id") or not isinstance(v["id"], str):
                raise ValidationError(
                    f"reports.{module_key}.views[{i}].id is required and must be a string"
                )
            if "title" not in v or not isinstance(v.get("title"), str):
                raise ValidationError(
                    f"reports.{module_key}.views[{i}].title must be a string"
                )
            filters = v.get("filters")
            if filters is not None and not isinstance(filters, dict):
                raise ValidationError(
                    f"reports.{module_key}.views[{i}].filters must be an object"
                )
            cat = v.get("createdAt")
            if cat is not None and not isinstance(cat, str):
                raise ValidationError(
                    f"reports.{module_key}.views[{i}].createdAt must be a string"
                )


def _validate_ui_preferences_patch(patch):
    if not isinstance(patch, dict):
        raise ValidationError("ui_preferences must be an object")
    listings = patch.get("listings")
    if listings is not None:
        if not isinstance(listings, dict):
            raise ValidationError("ui_preferences.listings must be an object")
        for leads_key in LEADS_LISTING_KEYS:
            leads = listings.get(leads_key)
            if leads is not None:
                _validate_leads_listing(leads, leads_key)

        demo_bookings = listings.get("demo_bookings")
        if demo_bookings is not None:
            _validate_demo_bookings_listing(demo_bookings)

        expenses = listings.get("expenses")
        if expenses is not None:
            _validate_expenses_listing(expenses)

        budgets = listings.get("budgets")
        if budgets is not None:
            _validate_budgets_listing(budgets)

    reports = patch.get("reports")
    if reports is not None:
        if not isinstance(reports, dict):
            raise ValidationError("ui_preferences.reports must be an object")
        for module_key, module_patch in reports.items():
            if not isinstance(module_key, str):
                raise ValidationError("reports keys must be strings")
            _validate_reports_module(module_key, module_patch)


def _get_membership_or_error(request, workspace_id):
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
        user__isnull=False,
    ).first()
    if not membership:
        return None, Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )
    return membership, None


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def workspace_member_ui_preferences_view(request, workspace_id):
    membership, err = _get_membership_or_error(request, workspace_id)
    if err:
        return err

    if request.method == "GET":
        prefs = membership.ui_preferences if isinstance(membership.ui_preferences, dict) else {}
        return Response(
            {
                "workspace_id": str(workspace_id),
                "ui_preferences": prefs,
                "listing_view_defaults": listing_view_defaults_payload(),
            },
            status=status.HTTP_200_OK,
        )

    # PATCH
    body = request.data if isinstance(request.data, dict) else {}
    patch_prefs = body.get("ui_preferences")
    if patch_prefs is None:
        return Response(
            {"error": "Request body must include ui_preferences"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        _validate_ui_preferences_patch(patch_prefs)
    except ValidationError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)

    base = (
        membership.ui_preferences
        if isinstance(membership.ui_preferences, dict)
        else {}
    )
    merged = _deep_merge_dict(base, patch_prefs)
    membership.ui_preferences = merged
    membership.save(update_fields=["ui_preferences", "updated_at"])

    return Response(
        {
            "workspace_id": str(workspace_id),
            "ui_preferences": merged,
            "listing_view_defaults": listing_view_defaults_payload(),
        },
        status=status.HTTP_200_OK,
    )
